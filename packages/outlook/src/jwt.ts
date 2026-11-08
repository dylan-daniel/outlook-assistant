import { z } from "zod";

import { AuthFailedError } from "./errors.js";

const claimsSchema = z.object({
    tid: z.string().min(1),
    appid: z.string().min(1),
    upn: z.string().min(1),
    exp: z.number(),
});

const identitySchema = z.object({
    tid: z.string().min(1),
    aud: z.string().min(1).optional(),
    preferred_username: z.string().min(1).optional(),
    email: z.string().min(1).optional(),
});

/** The subset of OWA access-token claims the session relies on. */
export type OwaJwtClaims = z.infer<typeof claimsSchema>;

/** Identity read from an ID token. */
export interface IdentityClaims {
    upn: string;
    tenantId: string;
    audience?: string;
}

function decodePayload(raw: string, what: string): unknown {
    const payload = raw.split(".")[1];
    if (payload === undefined) {
        throw new AuthFailedError(`${what} is not a JWT`);
    }
    try {
        return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch (error) {
        throw new AuthFailedError(`${what} payload is not valid JSON`, { cause: error });
    }
}

/** Decodes (without verifying) an ID token and returns the account identity it carries. */
export function decodeIdentity(idToken: string): IdentityClaims {
    const parsed = identitySchema.safeParse(decodePayload(idToken, "ID token"));
    const upn = parsed.success ? (parsed.data.preferred_username ?? parsed.data.email) : undefined;
    if (!parsed.success || upn === undefined) {
        throw new AuthFailedError("ID token is missing expected claims");
    }
    return {
        upn,
        tenantId: parsed.data.tid,
        ...(parsed.data.aud === undefined ? {} : { audience: parsed.data.aud }),
    };
}

/** Decodes (without verifying) an access token, with or without a "Bearer " prefix. */
export function decodeJwt(token: string): OwaJwtClaims {
    const json = decodePayload(token.replace(/^Bearer\s+/i, ""), "Access token");
    const parsed = claimsSchema.safeParse(json);
    if (!parsed.success) {
        throw new AuthFailedError("Access token is missing expected claims");
    }
    return parsed.data;
}

/** Expiry instant of the token described by `claims`. */
export function expiryOf(claims: OwaJwtClaims): Date {
    return new Date(claims.exp * 1000);
}
