import type { AccountKind } from "./account-kind.js";

/** Endpoints and token-grant details for one account kind. */
export interface KindProfile {
    /** OWA origin, without a trailing slash. */
    origin: string;
    /** Page the browser opens to start the sign-in. */
    captureUrl: string;
    /** Scope used when a refresh does not have a captured one. */
    scope: string;
    /** Sign-in host origin; its token endpoint serves the refresh grant. */
    loginHost: string;
    /** Fixed tenant path segment; undefined means the account's own tenant id. */
    tenant: string | undefined;
    /** Extra form fields sent with every token grant. */
    tokenExtras: Record<string, string>;
}

const PERSONAL_REDIRECT_URI = "https://outlook.live.com/mail/oauthRedirect.html";

export const PROFILES: Record<AccountKind, KindProfile> = {
    work: {
        origin: "https://outlook.cloud.microsoft",
        captureUrl: "https://outlook.cloud.microsoft/mail/",
        scope: "https://outlook.office.com/.default offline_access",
        loginHost: "https://login.microsoftonline.com",
        tenant: undefined,
        tokenExtras: {},
    },
    personal: {
        origin: "https://outlook.live.com",
        captureUrl: "https://outlook.live.com/mail/",
        scope: "service::outlook.office.com::MBI_SSL openid profile offline_access",
        loginHost: "https://login.microsoftonline.com",
        tenant: "consumers",
        tokenExtras: { client_info: "1", redirect_uri: PERSONAL_REDIRECT_URI },
    },
};

/** Hosts whose `/oauth2/v2.0/token` responses are recorded during sign-in. */
export const LOGIN_HOSTS = ["login.microsoftonline.com", "login.live.com"];

export const LOGIN_TIMEOUT_MS = 5 * 60_000;
export const CAPTURE_REFRESH_GRACE_MS = 3000;
export const CAPTURE_BROWSER_CHANNEL = "chrome";
/** Refresh the access token when it expires within this window. */
export const RENEW_MARGIN_MS = 5 * 60_000;
export const AUTH_REQUEST_TIMEOUT_MS = 15_000;
export const OWA_REQUEST_TIMEOUT_MS = 30_000;
