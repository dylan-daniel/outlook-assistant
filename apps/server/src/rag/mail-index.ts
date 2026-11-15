import { connect, type Table } from "@lancedb/lancedb";
import { z } from "zod";

import { config } from "../config.js";
import type { MailSource } from "../mail/mail-source.js";
import { embed, EMBEDDING_DIMENSIONS, embedOne } from "./embeddings.js";

/** Characters per chunk; overlapping chunks keep sentences that straddle a boundary findable. */
export const CHUNK_SIZE = 600;
export const CHUNK_OVERLAP = 80;
/** Upper bound for the `k` of a search. */
export const MAX_K = 10;

const TABLE_NAME = "mail_chunks";
const EXCLUDED_FOLDER = "junk";
const SEPARATORS = ["\n\n", "\n", ". ", " "];

const rowSchema = z.object({
    messageId: z.string(),
    threadId: z.string(),
    folder: z.string(),
    subject: z.string(),
    from: z.string(),
    receivedAt: z.string(),
    text: z.string(),
    _distance: z.number(),
});

const messageIdRowSchema = z.object({ messageId: z.string() });

/** One retrieved chunk of an email with its message metadata. */
export interface Passage {
    messageId: string;
    threadId: string;
    folder: string;
    subject: string;
    from: string;
    receivedAt: string;
    text: string;
    /** Cosine similarity to the query, 1 meaning identical direction. */
    similarity: number;
}

/**
 * Splits text into chunks of at most `size` characters, preferring paragraph, line,
 * sentence and word boundaries, with `overlap` characters repeated between neighbours.
 */
export function splitText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
    const source = text.trim();
    // An overlap of `size` or more would never let a chunk advance.
    const step = Math.min(Math.max(overlap, 0), Math.max(size - 1, 0));
    const chunks: string[] = [];
    let start = 0;
    while (start < source.length) {
        let end = Math.min(start + size, source.length);
        if (end < source.length) {
            const window = source.slice(start, end);
            for (const separator of SEPARATORS) {
                const at = window.lastIndexOf(separator);
                if (at > step) {
                    end = start + at + separator.length;
                    break;
                }
            }
        }
        const chunk = source.slice(start, end).trim();
        if (chunk !== "") {
            chunks.push(chunk);
        }
        if (end >= source.length) {
            break;
        }
        start = Math.max(end - step, start + 1);
    }
    return chunks;
}

type ChunkRow = Omit<z.infer<typeof rowSchema>, "_distance">;
type StoredRow = ChunkRow & { vector: number[] };

/** Semantic search over mail bodies, stored as a LanceDB table under the data directory. */
export class MailIndex {
    private table: Table | undefined;
    private refreshing: Promise<number> | undefined;

    constructor(
        private readonly source: MailSource,
        private readonly dbPath: string = config.paths.lanceDb,
    ) {}

    /**
     * Brings the index in line with the mailbox and returns the number of chunks indexed.
     * The table is rebuilt only when the set of indexed message ids differs from the mailbox's.
     */
    refresh(): Promise<number> {
        this.refreshing ??= this.rebuildIfChanged().finally(() => {
            this.refreshing = undefined;
        });
        return this.refreshing;
    }

    /** The `k` (at most {@link MAX_K}) chunks closest in meaning to the query. */
    async search(query: string, k = 5): Promise<Passage[]> {
        await this.refresh();
        if (this.table === undefined) {
            return [];
        }
        const limit = Math.min(Math.max(Number.isFinite(k) ? Math.trunc(k) : 5, 1), MAX_K);
        const rows = await this.table
            .vectorSearch(await embedOne(query))
            .distanceType("cosine")
            .limit(limit)
            .toArray();
        return rows.map((raw) => {
            const { _distance, ...row } = rowSchema.parse(raw);
            return { ...row, similarity: Math.round((1 - _distance) * 1000) / 1000 };
        });
    }

    private async rebuildIfChanged(): Promise<number> {
        // Junk is left out so spam cannot surface as relevant context.
        const messages = (await this.source.messages()).filter(
            (message) => message.folder.toLowerCase() !== EXCLUDED_FOLDER,
        );
        const rows: ChunkRow[] = messages.flatMap((message) => {
            const header = `From: ${message.from.name}\nSubject: ${message.subject}\n`;
            return splitText(message.body).map((chunk) => ({
                messageId: message.id,
                threadId: message.threadId,
                folder: message.folder,
                subject: message.subject,
                from: message.from.address,
                receivedAt: message.receivedAt,
                text: header + chunk,
            }));
        });
        const wanted = new Set(rows.map((row) => row.messageId));

        const db = await connect(this.dbPath);
        const exists = (await db.tableNames()).includes(TABLE_NAME);
        if (exists && this.table === undefined) {
            this.table = await db.openTable(TABLE_NAME);
        }
        if (this.table !== undefined) {
            const stored = await this.table.query().select(["messageId"]).toArray();
            const indexed = new Set(stored.map((row) => messageIdRowSchema.parse(row).messageId));
            if (indexed.size === wanted.size && [...wanted].every((id) => indexed.has(id))) {
                return stored.length;
            }
        }

        if (rows.length === 0) {
            if (exists) {
                await db.dropTable(TABLE_NAME);
            }
            this.table = undefined;
            return 0;
        }
        const vectors = await embed(rows.map((row) => row.text));
        const data: StoredRow[] = rows.map((row, index) => {
            const vector = vectors[index];
            if (vector?.length !== EMBEDDING_DIMENSIONS) {
                throw new Error("The embedding model returned a vector of unexpected size.");
            }
            return { ...row, vector };
        });
        this.table = await db.createTable(TABLE_NAME, data, { mode: "overwrite" });
        return data.length;
    }
}
