import { createMailClient } from "@outlook-assistant/outlook";

import { config } from "../config.js";
import { MailSource } from "../mail/mail-source.js";
import { MailIndex } from "../rag/mail-index.js";
import type { AuthService } from "./auth.js";

/** The mailbox of the signed-in account and everything built on it. */
export interface MailContext {
    account: string;
    source: MailSource;
    index: MailIndex;
}

/** Creates the mailbox objects on first use and discards them when the account changes. */
export class MailService {
    private current: MailContext | undefined;

    constructor(private readonly auth: AuthService) {}

    /** The mailbox objects; throws a 401 when nobody is signed in. */
    async context(): Promise<MailContext> {
        const account = await this.auth.requireSignedIn();
        if (this.current?.account !== account) {
            const source = new MailSource(createMailClient(config.paths.sessionFile));
            this.current = { account, source, index: new MailIndex(source) };
        }
        return this.current;
    }

    /** Drops cached messages and the search index, e.g. after signing in or out. */
    reset(): void {
        this.current?.source.invalidate();
        this.current = undefined;
    }
}
