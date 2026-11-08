import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { z } from "zod";

import { type AccountKind, accountKindSchema } from "./account-kind.js";
import { PROFILES, RENEW_MARGIN_MS } from "./constants.js";
import { AuthFailedError, AuthRequiredError } from "./errors.js";
import { substituteAccessToken } from "./header.js";
import { decodeJwt, expiryOf } from "./jwt.js";
import { refreshAccessToken } from "./token.js";

/** Zod schema of the session file: tokens, client id, scope, origin and account. */
export const storedSessionSchema = z.object({
    kind: accountKindSchema,
    origin: z.url({ protocol: /^https$/ }),
    authorization: z.string().min(1),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.iso.datetime(),
    upn: z.string().min(1),
    tenantId: z.string().min(1),
    clientId: z.string().min(1),
    scope: z.string().min(1),
    refreshToken: z.string().min(1).optional(),
    savedAt: z.iso.datetime(),
});

/** A captured OWA session as stored on disk. */
export type StoredSession = z.infer<typeof storedSessionSchema>;

/** Who is signed in. */
export interface AccountInfo {
    upn: string;
    tenantId: string;
    kind: AccountKind;
    origin: string;
}

/** Sign-in state reported by {@link getStatus}. */
export interface SessionStatus {
    signedIn: boolean;
    account?: AccountInfo;
    /** ISO instant the current access token expires (it is refreshed on demand). */
    expiresAt?: string;
    /** Whether a refresh token is stored, so the session can outlive the access token. */
    canRefresh?: boolean;
}

/** Account details of a stored session. */
export function accountOf(session: StoredSession): AccountInfo {
    return {
        upn: session.upn,
        tenantId: session.tenantId,
        kind: session.kind,
        origin: session.origin,
    };
}

/** Reads and validates the session file; undefined when it is absent or malformed. */
export async function loadSession(sessionPath: string): Promise<StoredSession | undefined> {
    let text: string;
    try {
        text = await readFile(sessionPath, "utf8");
    } catch {
        return undefined;
    }
    try {
        const parsed = storedSessionSchema.safeParse(JSON.parse(text));
        return parsed.success ? parsed.data : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Writes the session file atomically (unique temp file plus rename, owner-only permissions),
 * creating its directory.
 */
export async function saveSession(sessionPath: string, session: StoredSession): Promise<void> {
    await mkdir(dirname(sessionPath), { recursive: true });
    const temporary = `${sessionPath}.${randomUUID()}.tmp`;
    try {
        await writeFile(temporary, JSON.stringify(session, null, 2), {
            encoding: "utf8",
            mode: 0o600,
        });
        await rename(temporary, sessionPath);
    } catch (error) {
        await rm(temporary, { force: true });
        throw error;
    }
}

/** Deletes the session file; true when there was one. */
export async function signOut(sessionPath: string): Promise<boolean> {
    const existed = (await loadSession(sessionPath)) !== undefined;
    await rm(sessionPath, { force: true });
    return existed;
}

/** Reports whether a usable session file exists, without touching the network. */
export async function getStatus(sessionPath: string): Promise<SessionStatus> {
    const session = await loadSession(sessionPath);
    if (session === undefined) {
        return { signedIn: false };
    }
    const canRefresh = session.refreshToken !== undefined;
    return {
        // An expired access token without a refresh token can never be used again.
        signedIn: canRefresh || !isNearExpiry(session, Date.now()),
        account: accountOf(session),
        expiresAt: session.expiresAt,
        canRefresh,
    };
}

function isNearExpiry(session: StoredSession, now: number): boolean {
    return new Date(session.expiresAt).getTime() - now <= RENEW_MARGIN_MS;
}

async function renew(sessionPath: string, stored: StoredSession): Promise<StoredSession> {
    if (stored.refreshToken === undefined) {
        throw new AuthRequiredError("Session expired and has no refresh token; sign in again");
    }
    const grant = await refreshAccessToken({
        profile: PROFILES[stored.kind],
        tenantId: stored.tenantId,
        clientId: stored.clientId,
        refreshToken: stored.refreshToken,
        scope: stored.scope,
    });
    let expiresAt: Date;
    let authorization: string;
    if (stored.kind === "work") {
        const claims = decodeJwt(grant.accessToken);
        if (claims.tid !== stored.tenantId) {
            throw new AuthFailedError("Renewed token belongs to a different tenant");
        }
        expiresAt = expiryOf(claims);
        authorization = `Bearer ${grant.accessToken}`;
    } else {
        if (grant.expiresIn === undefined) {
            throw new AuthFailedError("Token response did not report expires_in");
        }
        const swapped = substituteAccessToken(stored.authorization, grant.accessToken);
        if (swapped === undefined) {
            throw new AuthFailedError("Stored authorization header has no access token to replace");
        }
        expiresAt = new Date(Date.now() + grant.expiresIn * 1000);
        authorization = swapped;
    }
    const next: StoredSession = {
        ...stored,
        authorization,
        headers: { ...stored.headers, authorization },
        expiresAt: expiresAt.toISOString(),
        refreshToken: grant.refreshToken ?? stored.refreshToken,
        savedAt: new Date().toISOString(),
    };
    await saveSession(sessionPath, next);
    return next;
}

/** Hands out a session whose access token is valid, refreshing and rewriting the file lazily. */
export class SessionProvider {
    private pending: Promise<StoredSession> | undefined;

    constructor(private readonly sessionPath: string) {}

    /**
     * The current session, refreshed first when its access token is expired or near expiry (or
     * when `force` is set, after the server rejected the token).
     * @throws AuthRequiredError when nobody is signed in or the refresh needs an interactive login.
     */
    async get(force = false): Promise<StoredSession> {
        if (this.pending !== undefined) {
            if (!force) {
                return this.pending;
            }
            await this.pending.catch(() => undefined);
        }
        const run = this.resolve(force).finally(() => {
            if (this.pending === run) {
                this.pending = undefined;
            }
        });
        this.pending = run;
        return run;
    }

    private async resolve(force: boolean): Promise<StoredSession> {
        const stored = await loadSession(this.sessionPath);
        if (stored === undefined) {
            throw new AuthRequiredError("Not signed in to Outlook");
        }
        return force || isNearExpiry(stored, Date.now()) ? renew(this.sessionPath, stored) : stored;
    }
}
