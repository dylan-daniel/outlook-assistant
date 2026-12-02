import type { MailClient, MailFolder, MailMessage } from "@outlook-assistant/outlook";

import { AppError } from "../errors.js";
import {
    type DailyCount,
    type MailStatistics,
    MAX_SEARCH_RESULTS,
    type SearchOptions,
    type SearchResult,
    summarize,
} from "./models.js";

/** The client has no pagination, so each folder contributes at most its newest 200 messages. */
export const MAX_MESSAGES_PER_FOLDER = 200;

const CACHE_TTL_MS = 60_000;
const DAY_MS = 86_400_000;
const TOP_SENDERS = 6;
const TOP_DOMAINS = 5;
const DEFAULT_LIMIT = 10;

interface CacheEntry {
    fetchedAt: number;
    messages: MailMessage[];
}

function addressOf(message: MailMessage): string {
    return message.from.address.toLowerCase();
}

function senderText(message: MailMessage): string {
    return `${message.from.name} ${message.from.address}`.toLowerCase();
}

function dayKey(time: number): string {
    return new Date(time).toISOString().slice(0, 10);
}

function countBy(values: readonly string[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return counts;
}

function topCounts(values: readonly string[], size: number): [string, number][] {
    return [...countBy(values)].sort((a, b) => b[1] - a[1]).slice(0, size);
}

/**
 * Searching, threading and statistics over a {@link MailClient}.
 *
 * Messages are cached in memory per folder for a minute and capped at
 * {@link MAX_MESSAGES_PER_FOLDER} newest messages per folder.
 */
export class MailSource {
    private readonly cache = new Map<string, CacheEntry>();
    private readonly pending = new Map<string, Promise<MailMessage[]>>();
    private folders: { fetchedAt: number; list: MailFolder[] } | undefined;

    constructor(
        private readonly client: MailClient,
        private readonly clock: () => number = Date.now,
    ) {}

    /** The mailbox's current time as a Date, used for relative date filters. */
    now(): Date {
        return new Date(this.clock());
    }

    /** Drops cached folders and messages so the next call reads the mailbox again. */
    invalidate(): void {
        this.cache.clear();
        this.pending.clear();
        this.folders = undefined;
    }

    /** Folders with their server-side total and unread counts. */
    async listFolders(): Promise<MailFolder[]> {
        return [...(await this.folderList())];
    }

    /** Messages of one folder, or of every folder when omitted, newest first. */
    async messages(folder?: string): Promise<MailMessage[]> {
        if (folder !== undefined && folder !== "") {
            return [...(await this.folderMessages(await this.resolveFolder(folder)))];
        }
        const names = (await this.folderList()).map((entry) => entry.name);
        const groups = await Promise.all(names.map((name) => this.folderMessages(name)));
        return groups.flat().sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    }

    /** Newest matches (at most `limit`) and the total match count. */
    async search(options: SearchOptions = {}): Promise<SearchResult> {
        const terms = (options.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
        const wantedSender = (options.sender ?? "").toLowerCase().trim();
        const sinceDays = Number.isFinite(options.sinceDays) ? options.sinceDays : undefined;
        const cutoff =
            sinceDays === undefined
                ? undefined
                : new Date(this.clock() - Math.max(sinceDays, 0) * DAY_MS).toISOString();
        const requested = Number.isFinite(options.limit)
            ? Math.trunc(options.limit ?? 0)
            : DEFAULT_LIMIT;
        const limit = Math.min(Math.max(requested, 1), MAX_SEARCH_RESULTS);

        const matches = (await this.messages(options.folder)).filter((message) => {
            const who = senderText(message);
            const text = `${message.subject} ${message.body} ${who}`.toLowerCase();
            return (
                terms.every((term) => text.includes(term)) &&
                who.includes(wantedSender) &&
                (!message.isRead || options.unreadOnly !== true) &&
                (cutoff === undefined || message.receivedAt >= cutoff)
            );
        });
        return { messages: matches.slice(0, limit), total: matches.length };
    }

    /** Every message of a conversation, oldest first. */
    async thread(threadId: string): Promise<MailMessage[]> {
        let found = (await this.messages()).filter((message) => message.threadId === threadId);
        if (found.length === 0) {
            found = await this.client.getThread(threadId);
        }
        if (found.length === 0) {
            throw new AppError(
                `No thread with id '${threadId}'. Use a threadId from a search.`,
                404,
            );
        }
        return found.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    }

    /** Counts, top senders and domains, and daily volume for a folder or the whole mailbox. */
    async statistics(folder?: string): Promise<MailStatistics> {
        const resolved =
            folder === undefined || folder === "" ? undefined : await this.resolveFolder(folder);
        const items = await this.messages(resolved);
        const unread = items.filter((message) => !message.isRead);
        const unreadBySender = countBy(unread.map(addressOf));
        const perDay = countBy(items.map((message) => message.receivedAt.slice(0, 10)));
        const today = this.clock();
        const lastWeek: DailyCount[] = Array.from({ length: 7 }, (_, offset) => {
            const date = dayKey(today - offset * DAY_MS);
            return { date, count: perDay.get(date) ?? 0 };
        });
        const oldest = unread.reduce<MailMessage | undefined>(
            (best, message) =>
                best === undefined || message.receivedAt < best.receivedAt ? message : best,
            undefined,
        );

        return {
            folder: resolved ?? "all folders",
            total: items.length,
            unread: unread.length,
            flagged: items.filter((message) => message.isFlagged).length,
            highImportanceUnread: unread.filter((message) => message.isHighImportance).length,
            topSenders: topCounts(items.map(addressOf), TOP_SENDERS).map(([sender, total]) => ({
                sender,
                total,
                unread: unreadBySender.get(sender) ?? 0,
            })),
            topDomains: topCounts(
                items.map((message) => addressOf(message).split("@").at(-1) ?? ""),
                TOP_DOMAINS,
            ).map(([domain, total]) => ({ domain, total })),
            receivedLast7Days: lastWeek,
            oldestUnread: oldest === undefined ? null : summarize(oldest),
        };
    }

    private async folderList(): Promise<MailFolder[]> {
        const now = this.clock();
        if (this.folders === undefined || now - this.folders.fetchedAt > CACHE_TTL_MS) {
            this.folders = { fetchedAt: now, list: await this.client.listFolders() };
        }
        return this.folders.list;
    }

    private async resolveFolder(name: string): Promise<string> {
        const folders = await this.folderList();
        const wanted = name.trim().toLowerCase();
        const match = folders.find((entry) => entry.name.toLowerCase() === wanted);
        if (match === undefined) {
            const known = folders.map((entry) => entry.name).join(", ");
            throw new AppError(`Unknown folder '${name}'. Folders: ${known}`, 404);
        }
        return match.name;
    }

    private async folderMessages(name: string): Promise<MailMessage[]> {
        const now = this.clock();
        const cached = this.cache.get(name);
        if (cached !== undefined && now - cached.fetchedAt <= CACHE_TTL_MS) {
            return cached.messages;
        }
        // Concurrent callers share one request so parallel tool calls do not flood the server.
        const running = this.pending.get(name);
        if (running !== undefined) {
            return running;
        }
        const load = this.client
            .listMessages(name, { limit: MAX_MESSAGES_PER_FOLDER })
            .then((messages) => {
                this.cache.set(name, { fetchedAt: now, messages });
                return messages;
            })
            .finally(() => {
                this.pending.delete(name);
            });
        this.pending.set(name, load);
        return load;
    }
}
