import { existsSync } from "node:fs";
import path from "node:path";

import express, { type Express } from "express";

import { errorHandler } from "./http/error-handler.js";
import { localOnly } from "./http/guards.js";
import { createAuthRouter } from "./routes/auth.js";
import { createConfigRouter } from "./routes/config.js";
import { createMailboxRouter } from "./routes/mailbox.js";
import { createProfilesRouter } from "./routes/profiles.js";
import { createSessionsRouter } from "./routes/sessions.js";
import type { AssistantService } from "./services/assistant.js";
import type { AuthService } from "./services/auth.js";
import type { MailService } from "./services/mailbox.js";
import type { ProfileStore } from "./store/profiles.js";

const BODY_LIMIT = "64kb";
const WEB_DIST = path.resolve(import.meta.dirname, "../../web/dist");

/** The collaborators the HTTP layer exposes. */
export interface AppServices {
    auth: AuthService;
    mail: MailService;
    profiles: ProfileStore;
    assistant: AssistantService;
}

/** Builds the Express application: the JSON API under /api and, once built, the web app. */
export function createApp(services: AppServices): Express {
    const app = express();
    app.disable("x-powered-by");
    app.use(localOnly);
    app.use(express.json({ limit: BODY_LIMIT }));

    const api = express.Router();
    api.use(createConfigRouter());
    api.use(createAuthRouter(services.auth, services.mail));
    api.use(createProfilesRouter(services.profiles));
    api.use(createMailboxRouter(services.mail));
    api.use(createSessionsRouter(services.assistant));
    api.use((_request, response) => {
        response.status(404).json({ detail: "Not found." });
    });
    app.use("/api", api);

    const indexFile = path.join(WEB_DIST, "index.html");
    if (existsSync(indexFile)) {
        app.use(express.static(WEB_DIST));
        app.use((request, response, next) => {
            if (request.method === "GET" || request.method === "HEAD") {
                response.sendFile(indexFile);
            } else {
                next();
            }
        });
    }

    app.use(errorHandler);
    return app;
}
