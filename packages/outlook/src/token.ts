import { z } from "zod";

import { AUTH_REQUEST_TIMEOUT_MS, type KindProfile } from "./constants.js";
import { AuthFailedError, AuthRequiredError, AuthUnavailableError } from "./errors.js";

const REAUTH_ERRORS = new Set([
    "interaction_required",
    "login_required",
    "consent_required",
    "invalid_grant",
]);
const TRANSIENT_ERRORS = new Set(["temporarily_unavailable", "server_error"]);

const tokenResponseSchema = z.object({
    access_token: z.string().min(1),
    refresh_token: z.string().min(1).optional(),
    expires_in: z.number().positive().optional(),
});

const errorResponseSchema = z.object({
    error: z.string(),
    error_description: z.string().optional(),
});

/** Result of a refresh grant. */
export interface TokenGrant {
    accessToken: string;
    refreshToken?: string;
    /** Lifetime of the access token in seconds, when the endpoint reports it. */
    expiresIn?: number;
}

/** Inputs for a refresh_token grant. */
export interface RefreshParams {
    profile: KindProfile;
    tenantId: string;
    clientId: string;
    refreshToken: string;
    scope: string;
}

function authErrorFor(code: string, description: string | undefined): Error {
    const summary = description?.split(/\r?\n/)[0] ?? code;
    if (TRANSIENT_ERRORS.has(code)) {
        return new AuthUnavailableError(`Token endpoint temporarily unavailable: ${summary}`);
    }
    return REAUTH_ERRORS.has(code)
        ? new AuthRequiredError(`Interactive sign-in required: ${summary}`)
        : new AuthFailedError(`Token endpoint error: ${summary}`);
}

/** Exchanges a refresh token for a new access token (and the rotated refresh token). */
export async function refreshAccessToken(params: RefreshParams): Promise<TokenGrant> {
    const { profile } = params;
    const tenant = profile.tenant ?? params.tenantId;
    let response: Response;
    try {
        response = await fetch(`${profile.loginHost}/${tenant}/oauth2/v2.0/token`, {
            method: "POST",
            headers: {
                "content-type": "application/x-www-form-urlencoded",
                origin: profile.origin,
            },
            body: new URLSearchParams({
                ...profile.tokenExtras,
                grant_type: "refresh_token",
                client_id: params.clientId,
                refresh_token: params.refreshToken,
                scope: params.scope,
            }).toString(),
            signal: AbortSignal.timeout(AUTH_REQUEST_TIMEOUT_MS),
        });
    } catch (error) {
        throw new AuthUnavailableError("Token request failed (network or timeout)", {
            cause: error,
        });
    }
    if (response.status >= 500 || response.status === 429 || response.status === 408) {
        throw new AuthUnavailableError(`Token endpoint returned ${String(response.status)}`);
    }
    let body: unknown;
    try {
        body = await response.json();
    } catch (error) {
        throw new AuthUnavailableError(
            `Token endpoint returned an unreadable body (${String(response.status)})`,
            { cause: error },
        );
    }
    const ok = tokenResponseSchema.safeParse(body);
    if (response.ok && ok.success) {
        return {
            accessToken: ok.data.access_token,
            ...(ok.data.refresh_token === undefined ? {} : { refreshToken: ok.data.refresh_token }),
            ...(ok.data.expires_in === undefined ? {} : { expiresIn: ok.data.expires_in }),
        };
    }
    const failure = errorResponseSchema.safeParse(body);
    if (failure.success) {
        throw authErrorFor(failure.data.error, failure.data.error_description);
    }
    throw new AuthFailedError(`Unexpected token response (${String(response.status)})`);
}
