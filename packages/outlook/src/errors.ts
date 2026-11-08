/** Sign-in is missing, expired beyond refresh, or was rejected by the server. */
export class AuthRequiredError extends Error {
    override readonly name = "AuthRequiredError";
}

/** Sign-in or token handling failed for a reason other than a missing session. */
export class AuthFailedError extends Error {
    override readonly name = "AuthFailedError";
}

/** The token endpoint or OWA was unreachable or answered with a transient failure. */
export class AuthUnavailableError extends Error {
    override readonly name = "AuthUnavailableError";
}

/** OWA answered with an error response or an unexpected shape. */
export class OwaError extends Error {
    override readonly name = "OwaError";

    constructor(
        message: string,
        readonly code?: string,
        options?: ErrorOptions,
    ) {
        super(message, options);
    }
}
