import { z } from "zod";

import { OwaError } from "./errors.js";

/** A JSON object body as sent to service.svc. */
export type JsonObject = Record<string, unknown>;

/** Distinguished folder names OWA accepts in place of a raw folder id. */
export const WELL_KNOWN_FOLDERS: ReadonlySet<string> = new Set([
    "inbox",
    "sentitems",
    "drafts",
    "deleteditems",
    "junkemail",
    "archive",
    "outbox",
    "msgfolderroot",
    "root",
]);

const DEFAULT_SERVER_VERSION = "V2018_01_08";
const CONVERSATION_SERVER_VERSION = "V2017_08_18";

const FOLDER_FIELDS = [
    "DistinguishedFolderId",
    "FolderClass",
    "FolderDisplayName",
    "TotalCount",
    "UnreadCount",
];
const ITEM_FIELDS = [
    "ItemParentId",
    "Subject",
    "Preview",
    "From",
    "Sender",
    "ToRecipients",
    "Flag",
    "ConversationId",
    "Importance",
    "HasAttachments",
    "IsRead",
    "DateTimeReceived",
    "Body",
    "NormalizedBody",
    "UniqueBody",
];

function propertyUri(fieldUri: string): JsonObject {
    return { __type: "PropertyUri:#Exchange", FieldURI: fieldUri };
}

function folderId(folder: string): JsonObject {
    const lower = folder.toLowerCase();
    return WELL_KNOWN_FOLDERS.has(lower)
        ? { __type: "DistinguishedFolderId:#Exchange", Id: lower }
        : { __type: "FolderId:#Exchange", Id: folder };
}

function indexedPageView(offset: number, maxEntries: number): JsonObject {
    return {
        __type: "IndexedPageView:#Exchange",
        BasePoint: "Beginning",
        Offset: offset,
        MaxEntriesReturned: maxEntries,
    };
}

function envelope(
    action: string,
    body: JsonObject,
    serverVersion: string = DEFAULT_SERVER_VERSION,
): JsonObject {
    return {
        __type: `${action}JsonRequest:#Exchange`,
        Header: {
            __type: "JsonRequestHeaders:#Exchange",
            RequestServerVersion: serverVersion,
            TimeZoneContext: {
                __type: "TimeZoneContext:#Exchange",
                TimeZoneDefinition: { __type: "TimeZoneDefinitionType:#Exchange", Id: "UTC" },
            },
        },
        Body: body,
    };
}

/** FindFolder request listing every folder under the mailbox root (deep traversal). */
export function findFolder(maxEntries = 1000): JsonObject {
    return envelope("FindFolder", {
        __type: "FindFolderRequest:#Exchange",
        FolderShape: {
            __type: "FolderResponseShape:#Exchange",
            BaseShape: "IdOnly",
            AdditionalProperties: FOLDER_FIELDS.map(propertyUri),
        },
        Paging: indexedPageView(0, maxEntries),
        ParentFolderIds: [folderId("msgfolderroot")],
        ReturnParentFolder: true,
        ShapeName: "Folder",
        Traversal: "Deep",
        DoCustomSort: false,
    });
}

/** FindConversation request for one folder, newest conversation first. */
export function findConversation(folder: string, offset: number, maxEntries: number): JsonObject {
    const sort = (field: string): JsonObject => ({
        __type: "SortResults:#Exchange",
        Order: "Descending",
        Path: propertyUri(field),
    });
    // OWA quirk: this Body deliberately has no "__type" of its own.
    return envelope("FindConversation", {
        ParentFolderId: { __type: "TargetFolderId:#Exchange", BaseFolderId: folderId(folder) },
        ConversationShape: {
            __type: "ConversationResponseShape:#Exchange",
            BaseShape: "IdOnly",
            AdditionalProperties: [propertyUri("ConversationFlagDueDate")],
        },
        ShapeName: "ReactConversationListView",
        Paging: indexedPageView(offset, maxEntries),
        ViewFilter: "All",
        SortOrder: [
            sort("ConversationLastDeliveryOrRenewTime"),
            sort("ConversationLastDeliveryTime"),
        ],
        FocusedViewFilter: -1,
    });
}

/**
 * GetConversationItems request (no bodies) asking only for the given per-message fields of
 * several conversations, newest messages first.
 */
export function getConversationProperties(
    conversationIds: readonly string[],
    fields: readonly string[],
    maxItems: number,
): JsonObject {
    return envelope(
        "GetConversationItems",
        {
            __type: "GetConversationItemsRequest:#Exchange",
            Conversations: conversationIds.map((id) => ({
                __type: "ConversationRequestType:#Exchange",
                ConversationId: { __type: "ItemId:#Exchange", Id: id },
                SyncState: "",
            })),
            ItemShape: {
                __type: "ItemResponseShape:#Exchange",
                BaseShape: "IdOnly",
                AdditionalProperties: fields.map(propertyUri),
            },
            ShapeName: "ItemPart",
            SortOrder: "DateOrderDescending",
            MaxItemsToReturn: maxItems,
            Action: "ReturnRootNode",
            FoldersToIgnore: [],
            ReturnSubmittedItems: true,
            ReturnDeletedItems: true,
        },
        CONVERSATION_SERVER_VERSION,
    );
}

/** GetItem request for one or more messages by id, with bodies. */
export function getItem(itemIds: readonly string[]): JsonObject {
    return envelope("GetItem", {
        __type: "GetItemRequest:#Exchange",
        ItemShape: {
            __type: "ItemResponseShape:#Exchange",
            BaseShape: "IdOnly",
            AdditionalProperties: ITEM_FIELDS.map(propertyUri),
        },
        ItemIds: itemIds.map((id) => ({ __type: "ItemId:#Exchange", Id: id })),
    });
}

const text = z.string().nullish();
const idSchema = z.object({ Id: z.string() });

const mailboxInner = z.object({
    Name: text,
    EmailAddress: text,
    RoutingType: text,
    SmtpAddress: text,
    OriginalDisplayName: text,
});

// OWA sometimes wraps a mailbox as {"Mailbox": {...}} and sometimes sends it flat.
const mailboxSchema = z.preprocess(
    (value) =>
        typeof value === "object" && value !== null && "Mailbox" in value ? value.Mailbox : value,
    mailboxInner,
);

const bodySchema = z.object({ BodyType: text, Value: text });

/** FindFolder entry. */
export const folderSchema = z.object({
    FolderId: idSchema,
    DisplayName: text,
    DistinguishedFolderId: text,
    FolderClass: text,
    TotalCount: z.number().nullish(),
    UnreadCount: z.number().nullish(),
});
export type RawFolder = z.infer<typeof folderSchema>;

/** FindConversation entry. */
export const conversationSchema = z.object({ ConversationId: idSchema });

/** FindConversation response Body (a flat list, not under ResponseMessages). */
export const findConversationBodySchema = z.object({
    Conversations: z.array(conversationSchema).nullish(),
});

/** Message entry from GetConversationItems / GetItem. */
export const messageSchema = z.object({
    ItemId: idSchema,
    ParentFolderId: idSchema.nullish(),
    ConversationId: idSchema.nullish(),
    Subject: text,
    Sender: mailboxSchema.nullish(),
    From: mailboxSchema.nullish(),
    ToRecipients: z.array(mailboxSchema).nullish(),
    DateTimeReceived: text,
    IsRead: z.boolean().nullish(),
    Importance: text,
    HasAttachments: z.boolean().nullish(),
    Flag: z.object({ FlagStatus: text }).nullish(),
    UniqueBody: bodySchema.nullish(),
    NormalizedBody: bodySchema.nullish(),
    Body: bodySchema.nullish(),
});
export type RawMessage = z.infer<typeof messageSchema>;
export type RawMailbox = z.infer<typeof mailboxInner>;

/** One entry of Body.ResponseMessages.Items. */
export const responseItemSchema = z.object({
    ResponseClass: text,
    ResponseCode: text,
    MessageText: text,
    RootFolder: z.object({ Folders: z.array(z.unknown()).nullish() }).nullish(),
    Folders: z.array(z.unknown()).nullish(),
    Items: z.array(z.unknown()).nullish(),
    Conversation: z
        .object({
            ConversationNodes: z
                .array(z.object({ Items: z.array(z.unknown()).nullish() }))
                .nullish(),
        })
        .nullish(),
});
export type ResponseItem = z.infer<typeof responseItemSchema>;

const responseEnvelopeSchema = z.object({
    Body: z
        .object({
            ResponseMessages: z.object({ Items: z.array(z.unknown()).nullish() }).nullish(),
        })
        .nullish(),
});

/** Parses `value` with `schema`, reporting a shape mismatch as an {@link OwaError}. */
export function parseOwa<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
    const result = schema.safeParse(value);
    if (!result.success) {
        throw new OwaError(`Unexpected ${what} shape in the OWA response`, undefined, {
            cause: result.error,
        });
    }
    return result.data;
}

/**
 * Returns Body.ResponseMessages.Items, throwing on any ResponseClass "Error" item. With
 * `skipErrors`, error items (for example a message deleted since it was listed) are left out.
 */
export function responseItems(
    payload: JsonObject,
    action: string,
    skipErrors = false,
): ResponseItem[] {
    const envelopeBody = parseOwa(responseEnvelopeSchema, payload, action);
    const items = (envelopeBody.Body?.ResponseMessages?.Items ?? []).map((item) =>
        parseOwa(responseItemSchema, item, action),
    );
    if (skipErrors) {
        return items.filter((item) => item.ResponseClass !== "Error");
    }
    for (const item of items) {
        if (item.ResponseClass === "Error") {
            const message = item.MessageText ?? "";
            throw new OwaError(
                message || `${action} returned an error response`,
                item.ResponseCode ?? "Unknown",
            );
        }
    }
    return items;
}
