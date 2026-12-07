import {
    type AuthStatus,
    authStatusSchema,
    type ConfigResponse,
    configResponseSchema,
    type MailboxResponse,
    mailboxResponseSchema,
    type Profile,
    type ProfileInput,
    profileSchema,
    type ProfilesResponse,
    profilesResponseSchema,
    type Session,
    sessionSchema,
    type SessionSummary,
    sessionSummarySchema,
} from "@outlook-assistant/shared";
import { z } from "zod";

export class ApiError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.name = "ApiError";
        this.status = status;
    }
}

interface Parser<T> {
    parse: (data: unknown) => T;
}

async function errorMessage(response: Response): Promise<string> {
    try {
        const body: unknown = await response.json();
        const parsed = z.object({ detail: z.string() }).safeParse(body);
        if (parsed.success) {
            return parsed.data.detail;
        }
    } catch {
        // Body was not JSON; fall back to the status line below.
    }
    return `Request failed (${String(response.status)} ${response.statusText})`;
}

async function send(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
): Promise<Response> {
    const init: RequestInit = { method };
    if (signal) {
        init.signal = signal;
    }
    if (body !== undefined) {
        init.headers = { "Content-Type": "application/json" };
        init.body = JSON.stringify(body);
    }
    let response: Response;
    try {
        response = await fetch(`/api${path}`, init);
    } catch (caught) {
        if (caught instanceof DOMException && caught.name === "AbortError") {
            throw caught;
        }
        throw new ApiError("Cannot reach the server. Is it running?", 0);
    }
    if (!response.ok) {
        throw new ApiError(await errorMessage(response), response.status);
    }
    return response;
}

async function request<T>(
    method: string,
    path: string,
    schema: Parser<T>,
    body?: unknown,
    signal?: AbortSignal,
): Promise<T> {
    const response = await send(method, path, body, signal);
    const data: unknown = await response.json();
    return schema.parse(data);
}

export const api = {
    config: (): Promise<ConfigResponse> => request("GET", "/config", configResponseSchema),
    authStatus: (): Promise<AuthStatus> => request("GET", "/auth/status", authStatusSchema),
    login: (signal: AbortSignal): Promise<AuthStatus> =>
        request("POST", "/auth/login", authStatusSchema, undefined, signal),
    logout: (): Promise<AuthStatus> => request("POST", "/auth/logout", authStatusSchema),
    profiles: (): Promise<ProfilesResponse> => request("GET", "/profiles", profilesResponseSchema),
    createProfile: (input: ProfileInput): Promise<Profile> =>
        request("POST", "/profiles", profileSchema, input),
    updateProfile: (id: string, input: ProfileInput): Promise<Profile> =>
        request("PUT", `/profiles/${encodeURIComponent(id)}`, profileSchema, input),
    duplicateProfile: (id: string): Promise<Profile> =>
        request("POST", `/profiles/${encodeURIComponent(id)}/duplicate`, profileSchema),
    deleteProfile: async (id: string): Promise<void> => {
        await send("DELETE", `/profiles/${encodeURIComponent(id)}`);
    },
    setActiveProfile: async (id: string): Promise<void> => {
        await send("PUT", "/profiles/active", { id });
    },
    mailbox: (): Promise<MailboxResponse> => request("GET", "/mailbox", mailboxResponseSchema),
    sessions: (): Promise<SessionSummary[]> =>
        request("GET", "/sessions", z.array(sessionSummarySchema)),
    session: (id: string): Promise<Session> =>
        request("GET", `/sessions/${encodeURIComponent(id)}`, sessionSchema),
    createSession: (text: string): Promise<Session> =>
        request("POST", "/sessions", sessionSchema, { request: text }),
    refine: (id: string, text: string): Promise<Session> =>
        request("POST", `/sessions/${encodeURIComponent(id)}/refine`, sessionSchema, {
            request: text,
        }),
    deleteSession: async (id: string): Promise<void> => {
        await send("DELETE", `/sessions/${encodeURIComponent(id)}`);
    },
};

export function isAbort(error: unknown): boolean {
    return error instanceof DOMException && error.name === "AbortError";
}

export function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : "Something went wrong.";
}
