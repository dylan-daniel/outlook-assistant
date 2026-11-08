import { randomUUID } from "node:crypto";

import { OWA_REQUEST_TIMEOUT_MS } from "./constants.js";
import { AuthRequiredError, OwaError } from "./errors.js";
import type { JsonObject } from "./owa-protocol.js";
import type { SessionProvider } from "./session.js";

const PREFER = 'IdType="ImmutableId", exchange.behavior="IncludeThirdPartyOnlineMeetingProviders"';
const MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 500;
const MAX_BACKOFF_MS = 8000;

function isTransientStatus(status: number): boolean {
    return status === 429 || status >= 500;
}

async function sleep(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });
}

function retryDelay(response: Response | undefined, attempt: number): number {
    const seconds = Number(response?.headers.get("retry-after"));
    return Number.isFinite(seconds) && seconds > 0
        ? Math.min(seconds * 1000, MAX_BACKOFF_MS)
        : Math.min(BACKOFF_BASE_MS * 2 ** attempt, MAX_BACKOFF_MS);
}

/** POSTs read-only actions to {origin}/owa/service.svc with lazy token refresh and retry. */
export class OwaTransport {
    private readonly owaSessionId = randomUUID();
    private seq = 0;

    constructor(private readonly sessions: SessionProvider) {}

    /**
     * POST an action to owa/service.svc. A 401/403 triggers one forced token refresh; 429 and
     * 5xx are retried with backoff.
     * @throws OwaError on an ErrorResponse or unusable response; AuthRequiredError when rejected.
     */
    async call(action: string, body: JsonObject): Promise<JsonObject> {
        this.seq += 1;
        const seq = this.seq;
        let session = await this.sessions.get();
        let renewed = false;
        let attempt = 0;
        for (;;) {
            const url = new URL(`${session.origin}/owa/service.svc`);
            url.searchParams.set("action", action);
            url.searchParams.set("app", "Mail");
            url.searchParams.set("n", String(seq));
            let response: Response | undefined;
            try {
                response = await fetch(url, {
                    method: "POST",
                    headers: {
                        ...session.headers,
                        authorization: session.authorization,
                        "content-type": "application/json; charset=utf-8",
                        action,
                        "x-owa-actionsource": action,
                        "x-owa-sessionid": this.owaSessionId,
                        "x-req-source": "Mail",
                        "x-owa-hosted-ux": "false",
                        prefer: session.headers.prefer ?? PREFER,
                    },
                    body: JSON.stringify(body),
                    signal: AbortSignal.timeout(OWA_REQUEST_TIMEOUT_MS),
                });
            } catch (error) {
                attempt += 1;
                if (attempt >= MAX_ATTEMPTS) {
                    throw new OwaError(`${action} failed (network or timeout)`, undefined, {
                        cause: error,
                    });
                }
                await sleep(retryDelay(undefined, attempt));
                continue;
            }
            if (response.status === 401 || response.status === 403) {
                if (renewed) {
                    throw new AuthRequiredError(
                        `${action} rejected with HTTP ${String(response.status)} after token refresh; sign in again`,
                    );
                }
                renewed = true;
                session = await this.sessions.get(true);
                continue;
            }
            if (response.ok) {
                return await parsePayload(action, response);
            }
            attempt += 1;
            if (!isTransientStatus(response.status) || attempt >= MAX_ATTEMPTS) {
                throw new OwaError(`${action} failed with HTTP ${String(response.status)}`);
            }
            await sleep(retryDelay(response, attempt));
        }
    }
}

function isRecord(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function parsePayload(action: string, response: Response): Promise<JsonObject> {
    let parsed: unknown;
    try {
        parsed = await response.json();
    } catch (error) {
        throw new OwaError(`${action} returned a non-JSON response`, undefined, { cause: error });
    }
    if (!isRecord(parsed)) {
        throw new OwaError(`${action} returned an unexpected JSON shape`);
    }
    const payload = parsed;
    const inner = payload.Body;
    if (
        isRecord(inner) &&
        typeof inner.__type === "string" &&
        inner.__type.endsWith("ErrorResponse:#Exchange")
    ) {
        const message = typeof inner.MessageText === "string" ? inner.MessageText : "";
        const code = typeof inner.ResponseCode === "string" ? inner.ResponseCode : "Unknown";
        throw new OwaError(message || `${action} returned an ErrorResponse`, code);
    }
    return payload;
}
