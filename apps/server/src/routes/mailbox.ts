import { mailboxResponseSchema } from "@outlook-assistant/shared";
import { Router } from "express";

import type { MailService } from "../services/mailbox.js";

export function createMailboxRouter(mail: MailService): Router {
    const router = Router();

    router.get("/mailbox", async (_request, response) => {
        const { source } = await mail.context();
        response.json(mailboxResponseSchema.parse({ folders: await source.listFolders() }));
    });

    return router;
}
