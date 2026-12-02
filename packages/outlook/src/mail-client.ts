import { OwaError } from "./errors.js";
import { htmlToText } from "./html.js";
import {
    findConversation,
    findConversationBodySchema,
    findFolder,
    folderSchema,
    getConversationProperties,
    getItem,
    messageSchema,
    parseOwa,
    type RawFolder,
    type RawMailbox,
    type RawMessage,
    responseItems,
    WELL_KNOWN_FOLDERS,
} from "./owa-protocol.js";
import { OwaTransport } from "./owa-transport.js";
import { SessionProvider } from "./session.js";

const FOLDER_CACHE_TTL_MS = 60_000;
const DEFAULT_LIST_LIMIT = 25;
/** OWA rejects GetConversationItems and GetItem batches above this size. */
const OWA_MAX_ITEMS_PER_REQUEST = 100;
const CONVERSATIONS_PER_REQUEST = 10;
const SMTP_SHAPE = /^[^\s@<>]+@[^\s@<>]+$/;

/** One mail folder with its message counts. */
export interface MailFolder {
    name: string;
    total: number;
    unread: number;
}

/** A sender or recipient; empty strings when OWA gave no usable value. */
export interface MailAddress {
    name: string;
    address: string;
}

/** A full message with a plain-text body. */
export interface MailMessage {
    id: string;
    /** The OWA conversation id the message belongs to. */
    threadId: string;
    /** Display name of the folder holding the message. */
    folder: string;
    from: MailAddress;
    to: MailAddress[];
    subject: string;
    /** Body as plain text: the unique part of the message (quoted history removed) when OWA has it. */
    body: string;
    /** ISO 8601 instant the message was received. */
    receivedAt: string;
    isRead: boolean;
    isFlagged: boolean;
    isHighImportance: boolean;
    hasAttachments: boolean;
}

/** Options for {@link MailClient.listMessages}. */
export interface ListMessagesOptions {
    /** Maximum number of messages, newest first; default 25. */
    limit?: number;
}

/** Read-only mail access over OWA; refreshes the stored session lazily before each request. */
export interface MailClient {
    listFolders(): Promise<MailFolder[]>;
    listMessages(folder: string, options?: ListMessagesOptions): Promise<MailMessage[]>;
    getMessage(id: string): Promise<MailMessage>;
    /** Every message of one conversation across all folders, oldest first; empty if unknown. */
    getThread(threadId: string): Promise<MailMessage[]>;
}

function smtpCandidate(value: string | null | undefined): string | null {
    const trimmed = (value ?? "").trim().replace(/^smtp:/i, "");
    return SMTP_SHAPE.test(trimmed) ? trimmed.toLowerCase() : null;
}

function toAddress(mailbox: RawMailbox | null | undefined): MailAddress | undefined {
    if (mailbox === null || mailbox === undefined) {
        return undefined;
    }
    // EmailAddress is an an X500 distinguished name when RoutingType is "EX"; never trust it then.
    const primary =
        (mailbox.RoutingType ?? "SMTP").toUpperCase() === "EX"
            ? null
            : smtpCandidate(mailbox.EmailAddress);
    const address =
        primary ?? smtpCandidate(mailbox.SmtpAddress) ?? smtpCandidate(mailbox.OriginalDisplayName);
    return { name: (mailbox.Name ?? "").trim(), address: address ?? "" };
}

function toIso(value: string | null | undefined): string {
    const time = value === null || value === undefined ? Number.NaN : Date.parse(value);
    return new Date(Number.isNaN(time) ? 0 : time).toISOString();
}

function bodyText(raw: RawMessage): string {
    // Prefer the de-quoted UniqueBody, then the normalized and full bodies.
    const body = [raw.UniqueBody, raw.NormalizedBody, raw.Body].find(
        (candidate) =>
            candidate?.Value !== null && candidate?.Value !== undefined && candidate.Value !== "",
    );
    const value = body?.Value ?? "";
    return body?.BodyType === "Text" ? value.trim() : htmlToText(value);
}

function chunks<T>(values: readonly T[], size: number): T[][] {
    const result: T[][] = [];
    for (let start = 0; start < values.length; start += size) {
        result.push(values.slice(start, start + size));
    }
    return result;
}

class OwaMailClient implements MailClient {
    private readonly transport: OwaTransport;
    private folders: { fetchedAt: number; list: RawFolder[] } | undefined;

    constructor(sessionPath: string) {
        this.transport = new OwaTransport(new SessionProvider(sessionPath));
    }

    async listFolders(): Promise<MailFolder[]> {
        const folders = await this.loadFolders(true);
        return folders.map((folder) => ({
            name: folder.DisplayName ?? "",
            total: folder.TotalCount ?? 0,
            unread: folder.UnreadCount ?? 0,
        }));
    }

    async listMessages(folder: string, options: ListMessagesOptions = {}): Promise<MailMessage[]> {
        const limit = Math.max(1, Math.floor(options.limit ?? DEFAULT_LIST_LIMIT));
        const target = await this.resolveFolder(folder);
        const payload = await this.transport.call(
            "FindConversation",
            findConversation(target.wireId, 0, limit),
        );
        // FindConversation returns a flat list at Body.Conversations, not under ResponseMessages.
        const body = parseOwa(findConversationBodySchema, payload.Body ?? {}, "FindConversation");
        const conversationIds = (body.Conversations ?? []).map((raw) => raw.ConversationId.Id);

        const found: { id: string; received: number }[] = [];
        for (const batch of chunks(conversationIds, CONVERSATIONS_PER_REQUEST)) {
            const response = await this.transport.call(
                "GetConversationItems",
                getConversationProperties(
                    batch,
                    ["ItemParentId", "DateTimeReceived"],
                    OWA_MAX_ITEMS_PER_REQUEST,
                ),
            );
            // A conversation that vanished since FindConversation reports an error; skip it.
            for (const item of responseItems(response, "GetConversationItems", true)) {
                for (const node of item.Conversation?.ConversationNodes ?? []) {
                    for (const rawItem of node.Items ?? []) {
                        const raw = parseOwa(messageSchema, rawItem, "message");
                        // A conversation can span folders; keep only this folder's messages.
                        if (
                            target.folderId === undefined ||
                            raw.ParentFolderId?.Id === target.folderId
                        ) {
                            found.push({
                                id: raw.ItemId.Id,
                                received: Date.parse(toIso(raw.DateTimeReceived)),
                            });
                        }
                    }
                }
            }
        }
        const ids = [
            ...new Set(found.sort((a, b) => b.received - a.received).map((e) => e.id)),
        ].slice(0, limit);
        return this.fetchMessages(ids);
    }

    async getMessage(id: string): Promise<MailMessage> {
        const [message] = await this.fetchMessages([id]);
        if (message === undefined) {
            throw new OwaError(`Message not found: ${id}`, "ErrorItemNotFound");
        }
        return message;
    }

    async getThread(threadId: string): Promise<MailMessage[]> {
        const response = await this.transport.call(
            "GetConversationItems",
            getConversationProperties(
                [threadId],
                ["ItemParentId", "DateTimeReceived"],
                OWA_MAX_ITEMS_PER_REQUEST,
            ),
        );
        const ids: string[] = [];
        for (const item of responseItems(response, "GetConversationItems", true)) {
            for (const node of item.Conversation?.ConversationNodes ?? []) {
                for (const rawItem of node.Items ?? []) {
                    ids.push(parseOwa(messageSchema, rawItem, "message").ItemId.Id);
                }
            }
        }
        const messages = await this.fetchMessages([...new Set(ids)]);
        return messages.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    }

    private async fetchMessages(ids: readonly string[]): Promise<MailMessage[]> {
        const byId = new Map<string, RawMessage>();
        for (const batch of chunks(ids, OWA_MAX_ITEMS_PER_REQUEST)) {
            const payload = await this.transport.call("GetItem", getItem(batch));
            // A message moved or deleted since it was listed reports an error; leave it out.
            for (const item of responseItems(payload, "GetItem", true)) {
                for (const rawItem of item.Items ?? []) {
                    const raw = parseOwa(messageSchema, rawItem, "message");
                    byId.set(raw.ItemId.Id, raw);
                }
            }
        }
        const folders = await this.loadFolders(false);
        const names = new Map(
            folders.map((folder) => [folder.FolderId.Id, folder.DisplayName ?? ""]),
        );
        return ids.flatMap((id) => {
            const raw = byId.get(id);
            return raw === undefined ? [] : [this.toMessage(raw, names)];
        });
    }

    private toMessage(raw: RawMessage, folderNames: ReadonlyMap<string, string>): MailMessage {
        return {
            id: raw.ItemId.Id,
            threadId: raw.ConversationId?.Id ?? "",
            folder: folderNames.get(raw.ParentFolderId?.Id ?? "") ?? "",
            from: toAddress(raw.From ?? raw.Sender) ?? { name: "", address: "" },
            to: (raw.ToRecipients ?? []).flatMap((mailbox) => toAddress(mailbox) ?? []),
            subject: (raw.Subject ?? "").replaceAll(/\s+/g, " ").trim(),
            body: bodyText(raw),
            receivedAt: toIso(raw.DateTimeReceived),
            isRead: raw.IsRead ?? false,
            isFlagged: raw.Flag?.FlagStatus === "Flagged",
            isHighImportance: raw.Importance === "High",
            hasAttachments: raw.HasAttachments ?? false,
        };
    }

    /** All mail folders (cached for a minute; `refresh` bypasses the cache so counts are current). */
    private async loadFolders(refresh: boolean): Promise<RawFolder[]> {
        if (
            !refresh &&
            this.folders !== undefined &&
            Date.now() - this.folders.fetchedAt < FOLDER_CACHE_TTL_MS
        ) {
            return this.folders.list;
        }
        const payload = await this.transport.call("FindFolder", findFolder());
        const list: RawFolder[] = [];
        for (const item of responseItems(payload, "FindFolder")) {
            for (const raw of [...(item.RootFolder?.Folders ?? []), ...(item.Folders ?? [])]) {
                const folder = parseOwa(folderSchema, raw, "folder");
                // Keep mail folders; skip calendar, contacts, tasks and similar.
                if (
                    folder.FolderClass === null ||
                    folder.FolderClass === undefined ||
                    folder.FolderClass.startsWith("IPF.Note")
                ) {
                    list.push(folder);
                }
            }
        }
        this.folders = { fetchedAt: Date.now(), list };
        return list;
    }

    /** Turns a well-known name or display name into a wire id plus the raw folder id for filtering. */
    private async resolveFolder(
        reference: string,
    ): Promise<{ wireId: string; folderId: string | undefined }> {
        const lower = reference.toLowerCase();
        const folders = await this.loadFolders(false);
        const match = folders.find(
            (folder) =>
                folder.DistinguishedFolderId?.toLowerCase() === lower ||
                (folder.DisplayName ?? "").toLowerCase() === lower,
        );
        if (match !== undefined) {
            return { wireId: match.FolderId.Id, folderId: match.FolderId.Id };
        }
        if (WELL_KNOWN_FOLDERS.has(lower)) {
            return { wireId: lower, folderId: undefined };
        }
        const available = folders
            .map((folder) => folder.DisplayName ?? "")
            .filter(Boolean)
            .slice(0, 10);
        throw new OwaError(
            `No folder named "${reference}". Available folders include: ${available.join(", ")}`,
        );
    }
}

/** Creates a read-only mail client backed by the session file at `sessionPath`. */
export function createMailClient(sessionPath: string): MailClient {
    return new OwaMailClient(sessionPath);
}
