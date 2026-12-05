import { mkdirSync } from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";
import { z } from "zod";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    model TEXT NOT NULL,
    systemPrompt TEXT NOT NULL,
    title TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    profileId TEXT,
    profileLabel TEXT NOT NULL DEFAULT 'Default',
    profileData TEXT
);
CREATE TABLE IF NOT EXISTS turns (
    sessionId TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (sessionId, number)
);
`;

/** The application's SQLite connection; profiles, sessions and agent checkpoints share it. */
export type AppDatabase = Database.Database;

const rowSchema = z.object({ name: z.string() });

/** Adds the session profile columns to a database created without them. */
function updateSchema(db: Database.Database): void {
    const columns = new Set(
        z
            .array(rowSchema)
            .parse(db.prepare("SELECT name FROM pragma_table_info('sessions')").all())
            .map((column) => column.name),
    );
    for (const [name, definition] of [
        ["profileId", "TEXT"],
        ["profileLabel", "TEXT NOT NULL DEFAULT 'Default'"],
        ["profileData", "TEXT"],
    ] as const) {
        if (!columns.has(name)) {
            db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${definition}`);
        }
    }
}

/** Opens (creating when needed) the database file and makes sure the tables exist. */
export function openDatabase(file: string): AppDatabase {
    mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.exec(SCHEMA);
    updateSchema(db);
    return db;
}
