import path from "node:path";

import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";

import { createApp } from "./app.js";
import { config } from "./config.js";
import { AssistantService } from "./services/assistant.js";
import { AuthService } from "./services/auth.js";
import { MailService } from "./services/mailbox.js";
import { openDatabase } from "./store/database.js";
import { ProfileStore } from "./store/profiles.js";
import { SessionStore } from "./store/sessions.js";

const HOST = "127.0.0.1";

const db = openDatabase(path.join(config.paths.dataDir, "app.db"));
const profiles = new ProfileStore(db);

const auth = new AuthService(config.paths.sessionFile);
const mail = new MailService(auth);

const assistant = new AssistantService({
    apiKey: config.anthropicApiKey,
    model: config.anthropicModel,
    profiles,
    sessions: new SessionStore(db),
    mail,
    checkpointer: new SqliteSaver(db),
});

const server = createApp({ auth, mail, profiles, assistant }).listen(config.port, HOST, () => {
    console.log(`Outlook Assistant API listening on http://${HOST}:${String(config.port)}`);
    if (config.anthropicApiKey === undefined) {
        console.warn("ANTHROPIC_API_KEY is not set; requests to the assistant will fail.");
    }
});

let closing = false;

function shutdown(): void {
    if (closing) {
        return;
    }
    closing = true;
    server.close(() => {
        db.close();
        process.exit(0);
    });
    server.closeAllConnections();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
