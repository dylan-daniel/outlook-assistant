import { randomUUID } from "node:crypto";

import {
    MAX_LABEL_CHARS,
    type Profile,
    type ProfileInput,
    profileInputSchema,
    profileSchema,
} from "@outlook-assistant/shared";
import { z } from "zod";

import type { AppDatabase } from "./database.js";

const ACTIVE_KEY = "activeProfileId";
const DEFAULT_LABEL = "Default";
const COPY_SUFFIX = " (copy)";

const rowSchema = z.object({ id: z.string(), label: z.string(), data: z.string() });
const dataRowSchema = z.object({ data: z.string() });
const valueRowSchema = z.object({ value: z.string() });

/** The profile every installation starts with. */
export const DEFAULT_PROFILE: ProfileInput = profileInputSchema.parse({
    label: DEFAULT_LABEL,
    name: "User",
    role: "Mailbox owner",
});

/** Why a profile operation was refused. */
export type ProfileFailure = "missing" | "last";

const dataSchema = z.record(z.string(), z.unknown());

function toProfile(row: unknown): Profile {
    const parsed = rowSchema.parse(row);
    return profileSchema.parse({
        ...dataSchema.parse(JSON.parse(parsed.data)),
        id: parsed.id,
        label: parsed.label,
    });
}

/** The saved profiles and which one new chats use. */
export class ProfileStore {
    constructor(private readonly db: AppDatabase) {
        this.ensureDefault();
    }

    /** Every profile ordered by label. */
    list(): Profile[] {
        return this.db
            .prepare("SELECT id, label, data FROM profiles ORDER BY label COLLATE NOCASE, id")
            .all()
            .map((row) => toProfile(row));
    }

    get(id: string): Profile | undefined {
        const row = this.db.prepare("SELECT id, label, data FROM profiles WHERE id = ?").get(id);
        return row === undefined ? undefined : toProfile(row);
    }

    /** The profile new chats use. */
    active(): Profile {
        const stored = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(ACTIVE_KEY);
        const found =
            stored === undefined ? undefined : this.get(valueRowSchema.parse(stored).value);
        if (found !== undefined) {
            return found;
        }
        const [first] = this.list();
        if (first === undefined) {
            throw new Error("There is no profile.");
        }
        this.setActiveId(first.id);
        return first;
    }

    create(input: ProfileInput): Profile {
        const profile: Profile = { ...input, id: randomUUID() };
        this.db
            .prepare("INSERT INTO profiles (id, label, data) VALUES (?, ?, ?)")
            .run(profile.id, profile.label, JSON.stringify(input));
        return profile;
    }

    update(id: string, input: ProfileInput): Profile | undefined {
        const changes = this.db
            .prepare("UPDATE profiles SET label = ?, data = ? WHERE id = ?")
            .run(input.label, JSON.stringify(input), id).changes;
        return changes > 0 ? { ...input, id } : undefined;
    }

    /** Removes a profile; the first remaining one becomes active when the active one goes. */
    remove(id: string): ProfileFailure | undefined {
        const all = this.list();
        if (!all.some((profile) => profile.id === id)) {
            return "missing";
        }
        if (all.length === 1) {
            return "last";
        }
        const activeId = this.active().id;
        this.db.prepare("DELETE FROM profiles WHERE id = ?").run(id);
        if (activeId === id) {
            const [first] = this.list();
            if (first !== undefined) {
                this.setActiveId(first.id);
            }
        }
        return undefined;
    }

    duplicate(id: string): Profile | undefined {
        const source = this.get(id);
        if (source === undefined) {
            return undefined;
        }
        const label = `${source.label.slice(0, MAX_LABEL_CHARS - COPY_SUFFIX.length)}${COPY_SUFFIX}`;
        return this.create({ ...profileInputSchema.parse(source), label });
    }

    /** Makes a profile the one new chats use; false when it does not exist. */
    setActive(id: string): boolean {
        if (this.get(id) === undefined) {
            return false;
        }
        this.setActiveId(id);
        return true;
    }

    private setActiveId(id: string): void {
        this.db
            .prepare(
                `INSERT INTO settings (key, value) VALUES (?, ?)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            )
            .run(ACTIVE_KEY, id);
    }

    /** Creates the default profile when none exists and records it on chats that lack one. */
    private ensureDefault(): void {
        if (this.list().length === 0) {
            const created = this.create(this.savedSingleProfile() ?? DEFAULT_PROFILE);
            this.setActiveId(created.id);
        }
        const fallback = this.active();
        this.db
            .prepare(
                `UPDATE sessions SET profileId = ?, profileData = ?
                 WHERE profileData IS NULL`,
            )
            .run(fallback.id, JSON.stringify(fallback));
    }

    /** The profile saved by an installation that had a single one, labelled "Default". */
    private savedSingleProfile(): ProfileInput | undefined {
        const exists = this.db
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'profile'")
            .get();
        if (exists === undefined) {
            return undefined;
        }
        const row = this.db.prepare("SELECT data FROM profile WHERE id = 1").get();
        if (row === undefined) {
            return undefined;
        }
        const parsed = profileInputSchema.safeParse({
            ...dataSchema.parse(JSON.parse(dataRowSchema.parse(row).data)),
            label: DEFAULT_LABEL,
        });
        return parsed.success ? parsed.data : undefined;
    }
}
