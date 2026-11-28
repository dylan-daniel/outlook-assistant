import {
    AuthFailedError,
    AuthRequiredError,
    AuthUnavailableError,
    OwaError,
} from "@outlook-assistant/outlook";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { AppError } from "../errors.js";

const clientErrorSchema = z.object({
    status: z.number().int().min(400).max(499),
    type: z.string().optional(),
});

interface Failure {
    status: number;
    detail: string;
}

function describe(error: unknown): Failure {
    if (error instanceof AppError) {
        return { status: error.status, detail: error.message };
    }
    if (error instanceof AuthRequiredError || error instanceof AuthFailedError) {
        return { status: 401, detail: error.message };
    }
    if (error instanceof AuthUnavailableError) {
        return { status: 503, detail: error.message };
    }
    if (error instanceof OwaError) {
        return { status: 502, detail: `Outlook returned an error: ${error.message}` };
    }
    const client = clientErrorSchema.safeParse(error);
    if (client.success) {
        if (client.data.type === "entity.too.large") {
            return { status: 413, detail: "The request body is too large." };
        }
        if (client.data.type === "entity.parse.failed") {
            return { status: 400, detail: "The request body is not valid JSON." };
        }
        return { status: client.data.status, detail: "The request could not be processed." };
    }
    return { status: 500, detail: "Something went wrong on the server." };
}

/** Sends every failure as `{ detail }` with a fitting status; unexpected errors are logged. */
export function errorHandler(
    error: unknown,
    _request: Request,
    response: Response,
    next: NextFunction,
): void {
    if (response.headersSent) {
        next(error);
        return;
    }
    const failure = describe(error);
    if (failure.status >= 500 && !(error instanceof AppError)) {
        console.error(error);
    }
    response.status(failure.status).json({ detail: failure.detail });
}
