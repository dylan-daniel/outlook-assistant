import {
    activeProfileRequestSchema,
    profileInputSchema,
    profileSchema,
    profilesResponseSchema,
} from "@outlook-assistant/shared";
import { Router } from "express";

import { AppError } from "../errors.js";
import { parseBody } from "../http/validate.js";
import type { ProfileStore } from "../store/profiles.js";

const NOT_FOUND = "That profile no longer exists.";

export function createProfilesRouter(profiles: ProfileStore): Router {
    const router = Router();

    router.get("/profiles", (_request, response) => {
        response.json(
            profilesResponseSchema.parse({
                activeId: profiles.active().id,
                profiles: profiles.list(),
            }),
        );
    });

    router.post("/profiles", (request, response) => {
        const created = profiles.create(parseBody(profileInputSchema, request.body));
        response.status(201).json(profileSchema.parse(created));
    });

    // Registered before the :id routes so "active" is not read as an id.
    router.put("/profiles/active", (request, response) => {
        const { id } = parseBody(activeProfileRequestSchema, request.body);
        if (!profiles.setActive(id)) {
            throw new AppError(NOT_FOUND, 404);
        }
        response.status(204).end();
    });

    router.put("/profiles/:id", (request, response) => {
        const updated = profiles.update(
            request.params.id,
            parseBody(profileInputSchema, request.body),
        );
        if (updated === undefined) {
            throw new AppError(NOT_FOUND, 404);
        }
        response.json(profileSchema.parse(updated));
    });

    router.delete("/profiles/:id", (request, response) => {
        const failure = profiles.remove(request.params.id);
        if (failure === "missing") {
            throw new AppError(NOT_FOUND, 404);
        }
        if (failure === "last") {
            throw new AppError("The last profile cannot be deleted.", 409);
        }
        response.status(204).end();
    });

    router.post("/profiles/:id/duplicate", (request, response) => {
        const copy = profiles.duplicate(request.params.id);
        if (copy === undefined) {
            throw new AppError(NOT_FOUND, 404);
        }
        response.status(201).json(profileSchema.parse(copy));
    });

    return router;
}
