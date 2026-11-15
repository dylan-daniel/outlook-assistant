import type { MailMessage } from "@outlook-assistant/outlook";
import type { MessageSummary } from "@outlook-assistant/shared";

const PREVIEW_CHARS = 160;

/** Filters accepted by {@link MailSource.search}; every field is optional. */
export interface SearchOptions {
    /** Every whitespace-separated word must occur in the subject, body or sender. */
    query?: string;
    /** Folder name, matched case-insensitively; all folders when omitted. */
    folder?: string;
    /** Case-insensitive substring of the sender's name or address. */
    sender?: string;
    unreadOnly?: boolean;
    /** Only messages received within this many days of {@link MailSource.now}. */
    sinceDays?: number;
    /** Maximum number of results; clamped to 1..{@link MAX_SEARCH_RESULTS}. */
    limit?: number;
}

/** The newest matches plus the total number of matches before the limit was applied. */
export interface SearchResult {
    messages: MailMessage[];
    total: number;
}

export interface SenderCount {
    sender: string;
    total: number;
    unread: number;
}

export interface DomainCount {
    domain: string;
    total: number;
}

export interface DailyCount {
    /** Calendar date, YYYY-MM-DD. */
    date: string;
    count: number;
}

/** Aggregates over one folder or the whole mailbox. */
export interface MailStatistics {
    folder: string;
    total: number;
    unread: number;
    flagged: number;
    highImportanceUnread: number;
    topSenders: SenderCount[];
    topDomains: DomainCount[];
    /** Today first, then the six days before it. */
    receivedLast7Days: DailyCount[];
    oldestUnread: MessageSummary | null;
}

/** Upper bound for the `limit` of a search. */
export const MAX_SEARCH_RESULTS = 25;

/** Condenses a message into the lean listing entry shown before a full body is needed. */
export function summarize(message: MailMessage): MessageSummary {
    const text = message.body.split(/\s+/).filter(Boolean).join(" ");
    const sender = message.from.name === "" ? "" : `${message.from.name} `;
    return {
        threadId: message.threadId,
        messageId: message.id,
        folder: message.folder,
        from: `${sender}<${message.from.address}>`,
        subject: message.subject,
        received: message.receivedAt,
        unread: !message.isRead,
        flagged: message.isFlagged,
        highImportance: message.isHighImportance,
        preview: text.length <= PREVIEW_CHARS ? text : `${text.slice(0, PREVIEW_CHARS - 1)}…`,
    };
}
