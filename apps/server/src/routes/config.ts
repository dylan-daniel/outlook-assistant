import { configResponseSchema } from "@outlook-assistant/shared";
import { Router } from "express";

import { config } from "../config.js";

const EXAMPLE_REQUESTS = [
    "Triage my unread mail and tell me what to do first.",
    "What deadlines do I have in the next two weeks?",
    "Draft a reply to the most important unanswered email.",
];

export function createConfigRouter(): Router {
    const router = Router();
    router.get("/config", (_request, response) => {
        response.json(
            configResponseSchema.parse({
                model: config.anthropicModel,
                exampleRequests: EXAMPLE_REQUESTS,
            }),
        );
    });
    return router;
}
