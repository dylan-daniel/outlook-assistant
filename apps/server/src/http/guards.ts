import type { NextFunction, Request, Response } from "express";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isLocalHost(value: string): boolean {
    try {
        return LOCAL_HOSTNAMES.has(new URL(`http://${value}`).hostname);
    } catch {
        return false;
    }
}

function isLocalOrigin(value: string): boolean {
    try {
        return LOCAL_HOSTNAMES.has(new URL(value).hostname);
    } catch {
        return false;
    }
}

function refuse(response: Response, detail: string): void {
    response.status(403).json({ detail });
}

/**
 * Refuses requests whose Host or Origin names a non-local site. The server only listens on the
 * loopback address, but a hostile web page could still reach it through a DNS name that
 * resolves there; checking the names closes that route.
 */
export function localOnly(request: Request, response: Response, next: NextFunction): void {
    const host = request.headers.host;
    if (host === undefined || !isLocalHost(host)) {
        refuse(response, "Requests must be addressed to localhost.");
        return;
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !isLocalOrigin(origin)) {
        refuse(response, "Requests from other sites are not allowed.");
        return;
    }
    next();
}
