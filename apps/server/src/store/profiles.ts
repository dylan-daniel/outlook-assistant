import { type Profile, profileSchema } from "@outlook-assistant/shared";
import { z } from "zod";

import type { AppDatabase } from "./database.js";

const rowSchema = z.object({ data: z.string() });

/** The profile used until the person saves their own. */
export const DEFAULT_PROFILE: Profile = profileSchema.parse({
    name: "User",
    role: "Mailbox owner",
});

/** The single saved profile of this installation. */
export class ProfileStore {
    constructor(private readonly db: AppDatabase) {}

    /** The saved profile, or the default when none is saved or the saved one is unreadable. */
    get(): Profile {
        const row = this.db.prepare("SELECT data FROM profile WHERE id = 1").get();
        if (row === undefined) {
            return DEFAULT_PROFILE;
        }
        try {
            return profileSchema.parse(JSON.parse(rowSchema.parse(row).data));
        } catch {
            return DEFAULT_PROFILE;
        }
    }

    save(profile: Profile): Profile {
        this.db
            .prepare(
                `INSERT INTO profile (id, data) VALUES (1, ?)
                 ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
            )
            .run(JSON.stringify(profile));
        return profile;
    }

    reset(): Profile {
        this.db.prepare("DELETE FROM profile WHERE id = 1").run();
        return DEFAULT_PROFILE;
    }
}
