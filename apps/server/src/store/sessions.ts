import {
    type Profile,
    profileSchema,
    type Session,
    type SessionSummary,
    sessionSummarySchema,
    type Turn,
    turnSchema,
} from "@outlook-assistant/shared";
import { z } from "zod";

import type { AppDatabase } from "./database.js";

const sessionRowSchema = z.object({
    id: z.string(),
    model: z.string(),
    systemPrompt: z.string(),
    title: z.string(),
    profileLabel: z.string(),
});

const profileRowSchema = z.object({ profileData: z.string() });

const turnRowSchema = z.object({ data: z.string() });

/** What is stored about a session besides its turns. */
export interface SessionRecord {
    id: string;
    model: string;
    systemPrompt: string;
    title: string;
    createdAt: string;
    /** The profile the session started with, kept as it was then. */
    profile: Profile;
}

/** Sessions and their turns, kept in SQLite. */
export class SessionStore {
    constructor(private readonly db: AppDatabase) {}

    /** Stores a new session together with its first turn, all or nothing. */
    create(record: SessionRecord, firstTurn: Turn): void {
        this.db.transaction(() => {
            this.db
                .prepare(
                    `INSERT INTO sessions (id, model, systemPrompt, title, createdAt,
                                           profileId, profileLabel, profileData)
                     VALUES (@id, @model, @systemPrompt, @title, @createdAt,
                             @profileId, @profileLabel, @profileData)`,
                )
                .run({
                    id: record.id,
                    model: record.model,
                    systemPrompt: record.systemPrompt,
                    title: record.title,
                    createdAt: record.createdAt,
                    profileId: record.profile.id,
                    profileLabel: record.profile.label,
                    profileData: JSON.stringify(record.profile),
                });
            this.insertTurn(record.id, firstTurn);
        })();
    }

    addTurn(sessionId: string, turn: Turn): void {
        this.insertTurn(sessionId, turn);
    }

    /** Newest session first. */
    list(): SessionSummary[] {
        const rows = this.db
            .prepare(
                `SELECT s.id AS id, s.title AS title, s.createdAt AS createdAt,
                        s.profileLabel AS profileLabel, COUNT(t.number) AS turns
                 FROM sessions s LEFT JOIN turns t ON t.sessionId = s.id
                 GROUP BY s.id
                 ORDER BY s.createdAt DESC, s.rowid DESC`,
            )
            .all();
        return z.array(sessionSummarySchema).parse(rows);
    }

    get(id: string): Session | undefined {
        const row = this.db
            .prepare(
                "SELECT id, model, systemPrompt, title, profileLabel FROM sessions WHERE id = ?",
            )
            .get(id);
        if (row === undefined) {
            return undefined;
        }
        const turns = this.db
            .prepare("SELECT data FROM turns WHERE sessionId = ? ORDER BY number")
            .all(id)
            .map((turn) => turnSchema.parse(JSON.parse(turnRowSchema.parse(turn).data)));
        return { ...sessionRowSchema.parse(row), turns };
    }

    /** The profile a session started with; undefined when there is no such session. */
    profileOf(id: string): Profile | undefined {
        const row = this.db.prepare("SELECT profileData FROM sessions WHERE id = ?").get(id);
        return row === undefined
            ? undefined
            : profileSchema.parse(JSON.parse(profileRowSchema.parse(row).profileData));
    }

    /** Removes a session and its turns; false when there was no such session. */
    delete(id: string): boolean {
        return this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id).changes > 0;
    }

    private insertTurn(sessionId: string, turn: Turn): void {
        this.db
            .prepare("INSERT INTO turns (sessionId, number, data) VALUES (?, ?, ?)")
            .run(sessionId, turn.number, JSON.stringify(turn));
    }
}
