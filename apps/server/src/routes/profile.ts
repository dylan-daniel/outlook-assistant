import { profileSchema } from "@outlook-assistant/shared";
import { Router } from "express";

import { parseBody } from "../http/validate.js";
import type { ProfileStore } from "../store/profiles.js";

export function createProfileRouter(profiles: ProfileStore): Router {
    const router = Router();

    router.get("/profile", (_request, response) => {
        response.json(profiles.get());
    });

    router.put("/profile", (request, response) => {
        response.json(profiles.save(parseBody(profileSchema, request.body)));
    });

    router.delete("/profile", (_request, response) => {
        profiles.reset();
        response.status(204).end();
    });

    return router;
}
