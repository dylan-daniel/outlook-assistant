import type { AccountKind } from "./account-kind.js";

const BEARER = /^Bearer\s+(\S+)\s*$/i;
const USER_TOKEN = /usertoken="([^"]+)"/;
const PERSONAL_SCHEME = /^MSAuth1\.0\s/i;

/** Extracts the access token from a `Bearer <t>` or `MSAuth1.0 usertoken="<t>", ...` header. */
export function extractAccessToken(authorization: string): string | undefined {
    return BEARER.exec(authorization)?.[1] ?? USER_TOKEN.exec(authorization)?.[1];
}

/** Replaces the access token inside an authorization header, keeping the rest of its shape. */
export function substituteAccessToken(
    authorization: string,
    accessToken: string,
): string | undefined {
    const current = extractAccessToken(authorization);
    return current === undefined ? undefined : authorization.replace(current, () => accessToken);
}

/** Personal accounts authenticate with the `MSAuth1.0` scheme; everything else is work. */
export function kindOfAuthorization(authorization: string): AccountKind {
    return PERSONAL_SCHEME.test(authorization) ? "personal" : "work";
}
