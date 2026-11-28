import { authStatusSchema } from "@outlook-assistant/shared";
import { Router } from "express";

import type { AuthService } from "../services/auth.js";
import type { MailService } from "../services/mailbox.js";

export function createAuthRouter(auth: AuthService, mail: MailService): Router {
    const router = Router();

    router.get("/auth/status", async (_request, response) => {
        response.json(authStatusSchema.parse(await auth.status()));
    });

    router.post("/auth/login", async (_request, response) => {
        const status = await auth.signIn();
        mail.reset();
        response.json(authStatusSchema.parse(status));
    });

    router.post("/auth/logout", async (_request, response) => {
        const status = await auth.signOut();
        mail.reset();
        response.json(authStatusSchema.parse(status));
    });

    return router;
}
