import { chromium } from "patchright";

import type { AccountKind } from "./account-kind.js";
import {
    CAPTURE_BROWSER_CHANNEL,
    CAPTURE_REFRESH_GRACE_MS,
    LOGIN_HOSTS,
    LOGIN_TIMEOUT_MS,
    PROFILES,
} from "./constants.js";
import { AuthFailedError } from "./errors.js";
import { extractAccessToken, kindOfAuthorization } from "./header.js";
import { decodeIdentity, decodeJwt, expiryOf } from "./jwt.js";
import type { StoredSession } from "./session.js";

const POLL_MS = 25;
const SERVICE_PATH = "/owa/service.svc";
const TOKEN_PATH_SUFFIX = "/oauth2/v2.0/token";
const MISSING_BROWSER = /Executable doesn't exist|distribution '[^']*' is not found/;
const KEPT_HEADERS = [
    "authorization",
    "x-anchormailbox",
    "x-tenantid",
    "x-client-version",
    "x-owa-actionsource",
    "x-req-source",
    "prefer",
    "user-agent",
];

/** Options for {@link captureSession}. */
export interface CaptureOptions {
    /** Which sign-in page to open first; defaults to work or school. */
    accountKind?: AccountKind;
    /** Browser channel such as "chrome" or "msedge"; defaults to Chrome. */
    browserChannel?: string;
    timeoutMs?: number;
}

interface TokenResponse {
    accessToken: string | undefined;
    refreshToken: string | undefined;
    idToken: string | undefined;
    expiresIn: number | undefined;
    clientId: string | undefined;
    scope: string | undefined;
}

function pickCaptureHeaders(headers: Record<string, string>): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const name of KEPT_HEADERS) {
        const value = headers[name];
        if (value !== undefined) {
            kept[name] = value;
        }
    }
    return kept;
}

function stringField(body: Record<string, unknown>, key: string): string | undefined {
    const value = body[key];
    return typeof value === "string" && value !== "" ? value : undefined;
}

function toTokenResponse(body: unknown, postData: string | null): TokenResponse | undefined {
    if (typeof body !== "object" || body === null) {
        return undefined;
    }
    const fields = body as Record<string, unknown>;
    const form = new URLSearchParams(postData ?? "");
    return {
        accessToken: stringField(fields, "access_token"),
        refreshToken: stringField(fields, "refresh_token"),
        idToken: stringField(fields, "id_token"),
        expiresIn: typeof fields.expires_in === "number" ? fields.expires_in : undefined,
        clientId: form.get("client_id") ?? undefined,
        scope: form.get("scope") ?? undefined,
    };
}

async function waitFor(done: () => boolean, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (!done()) {
        if (Date.now() >= deadline) {
            return false;
        }
        await new Promise<void>((resolve) => {
            setTimeout(resolve, POLL_MS);
        });
    }
    return true;
}

/**
 * Opens a visible browser (fresh context, nothing written to disk) on OWA and waits while a person
 * signs in however their account requires. Captures the OWA request headers, the token grant that
 * issued the access token (refresh token, client id, scope) then closes the browser.
 * @throws AuthFailedError when no authenticated OWA request is seen before the timeout.
 */
export async function captureSession(options: CaptureOptions = {}): Promise<StoredSession> {
    const channel = options.browserChannel ?? CAPTURE_BROWSER_CHANNEL;
    let browser: Awaited<ReturnType<typeof chromium.launch>>;
    try {
        browser = await chromium.launch({ headless: false, channel });
    } catch (error) {
        if (error instanceof Error && MISSING_BROWSER.test(error.message)) {
            throw new AuthFailedError(`Browser "${channel}" is not installed; install it`, {
                cause: error,
            });
        }
        throw error;
    }
    try {
        const context = await browser.newContext();
        const page = await context.newPage();
        let headers: Record<string, string> | undefined;
        let requestUrl = "";
        const state = { closed: false };
        const tokenResponses: TokenResponse[] = [];

        page.on("close", () => {
            state.closed = true;
        });
        page.on("request", (request) => {
            if (headers !== undefined || !request.url().includes(SERVICE_PATH)) {
                return;
            }
            void request
                .allHeaders()
                .then((all) => {
                    if (headers === undefined && all.authorization !== undefined) {
                        requestUrl = request.url();
                        headers = pickCaptureHeaders(all);
                    }
                })
                .catch(() => undefined);
        });
        page.on("response", (response) => {
            const url = response.url();
            const path = url.split("?")[0] ?? url;
            if (!LOGIN_HOSTS.includes(new URL(url).hostname) || !path.endsWith(TOKEN_PATH_SUFFIX)) {
                return;
            }
            void response
                .json()
                .then((body: unknown) => {
                    const recorded = toTokenResponse(body, response.request().postData());
                    if (recorded !== undefined) {
                        tokenResponses.push(recorded);
                    }
                })
                .catch(() => undefined);
        });

        const startKind = options.accountKind ?? "work";
        await page.goto(PROFILES[startKind].captureUrl, { waitUntil: "domcontentloaded" });
        await waitFor(
            () => headers !== undefined || state.closed,
            options.timeoutMs ?? LOGIN_TIMEOUT_MS,
        );
        if (headers === undefined) {
            throw new AuthFailedError(
                state.closed
                    ? "The browser window was closed before sign-in finished"
                    : "Sign-in timed out before OWA made an authenticated request",
            );
        }
        const captured = headers;
        const authorization = captured.authorization ?? "";
        const kind: AccountKind =
            kindOfAuthorization(authorization) === "personal" ||
            new URL(requestUrl).origin === new URL(PROFILES.personal.origin).origin
                ? "personal"
                : "work";
        const profile = PROFILES[kind];
        const accessToken = extractAccessToken(authorization);
        const pairedResponse = (): TokenResponse | undefined =>
            accessToken === undefined
                ? undefined
                : tokenResponses.find((recorded) => recorded.accessToken === accessToken);
        // The grant that issued the OWA token carries the refresh token and identity matching it.
        await waitFor(
            () =>
                kind === "personal"
                    ? pairedResponse() !== undefined
                    : tokenResponses.some((recorded) => recorded.refreshToken !== undefined),
            CAPTURE_REFRESH_GRACE_MS,
        );

        const paired = pairedResponse();
        const refreshToken =
            paired?.refreshToken ??
            tokenResponses.findLast((recorded) => recorded.refreshToken !== undefined)
                ?.refreshToken;
        const identity = describeIdentity(kind, authorization, paired);
        const now = new Date();
        return {
            kind,
            origin: profile.origin,
            authorization,
            headers: captured,
            expiresAt: identity.expiresAt.toISOString(),
            upn: identity.upn,
            tenantId: identity.tenantId,
            clientId: identity.clientId,
            scope: paired?.scope ?? profile.scope,
            ...(refreshToken === undefined ? {} : { refreshToken }),
            savedAt: now.toISOString(),
        };
    } finally {
        await browser.close();
    }
}

function describeIdentity(
    kind: AccountKind,
    authorization: string,
    paired: TokenResponse | undefined,
): { upn: string; tenantId: string; clientId: string; expiresAt: Date } {
    if (kind === "work") {
        const claims = decodeJwt(authorization);
        return {
            upn: claims.upn,
            tenantId: claims.tid,
            clientId: claims.appid,
            expiresAt: expiryOf(claims),
        };
    }
    if (paired?.idToken === undefined || paired.expiresIn === undefined) {
        throw new AuthFailedError(
            "Could not match the OWA access token to a token response; sign in again",
        );
    }
    const identity = decodeIdentity(paired.idToken);
    const clientId = paired.clientId ?? identity.audience;
    if (clientId === undefined) {
        throw new AuthFailedError("Token response did not identify the client");
    }
    return {
        upn: identity.upn,
        tenantId: identity.tenantId,
        clientId,
        expiresAt: new Date(Date.now() + paired.expiresIn * 1000),
    };
}
