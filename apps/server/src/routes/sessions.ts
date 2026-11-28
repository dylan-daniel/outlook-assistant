import {
    newSessionRequestSchema,
    refineRequestSchema,
    sessionSchema,
    sessionSummarySchema,
} from "@outlook-assistant/shared";
import { Router } from "express";
import { z } from "zod";

import { parseBody } from "../http/validate.js";
import type { AssistantService } from "../services/assistant.js";

export function createSessionsRouter(assistant: AssistantService): Router {
    const router = Router();

    router.get("/sessions", (_request, response) => {
        response.json(z.array(sessionSummarySchema).parse(assistant.list()));
    });

    router.post("/sessions", async (request, response) => {
        const { request: text } = parseBody(newSessionRequestSchema, request.body);
        response.status(201).json(sessionSchema.parse(await assistant.start(text)));
    });

    router.get("/sessions/:id", (request, response) => {
        response.json(sessionSchema.parse(assistant.get(request.params.id)));
    });

    router.post("/sessions/:id/refine", async (request, response) => {
        const { request: text } = parseBody(refineRequestSchema, request.body);
        response.json(sessionSchema.parse(await assistant.refine(request.params.id, text)));
    });

    router.delete("/sessions/:id", async (request, response) => {
        await assistant.remove(request.params.id);
        response.status(204).end();
    });

    return router;
}
