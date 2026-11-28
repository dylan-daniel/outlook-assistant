import { mkdirSync } from "node:fs";
import path from "node:path";

import Database from "better-sqlite3";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    model TEXT NOT NULL,
    systemPrompt TEXT NOT NULL,
    title TEXT NOT NULL,
    createdAt TEXT NOT NULL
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

/** Opens (creating when needed) the database file and makes sure the tables exist. */
export function openDatabase(file: string): AppDatabase {
    mkdirSync(path.dirname(file), { recursive: true });
    const db = new Database(file);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.exec(SCHEMA);
    return db;
}
