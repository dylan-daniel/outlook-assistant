import { type StructuredToolInterface, tool } from "@langchain/core/tools";
import { AuthFailedError, AuthRequiredError } from "@outlook-assistant/outlook";
import { z } from "zod";

import type { MailSource } from "../mail/mail-source.js";
import { MAX_SEARCH_RESULTS, summarize } from "../mail/models.js";
import { type MailIndex, MAX_K } from "../rag/mail-index.js";

/** Longest message body, in characters, that `read_thread` passes on to the model. */
export const MAX_BODY_CHARS = 4000;

const MAX_THREAD_MESSAGES = 20;
const MAX_ERROR_CHARS = 300;

/** What the tools read from; created per signed-in mailbox. */
export interface ToolContext {
    source: MailSource;
    index: MailIndex;
}

interface ToolOutput {
    /** Result handed to the model, before it is wrapped as untrusted data. */
    text: string;
    /** One line for the trace shown to the person. */
    summary: string;
}

/** Marks tool output as mailbox data, with `<` escaped so mail cannot close the wrapper early. */
export function wrapEmailData(text: string): string {
    return `<email_data>\n${text.replaceAll("<", "&lt;")}\n</email_data>`;
}

function truncate(text: string, limit: number): string {
    return text.length <= limit ? text : `${text.slice(0, limit)}… [truncated]`;
}

function errorText(error: unknown): string {
    const message =
        error instanceof Error ? error.message : "The tool failed for an unknown reason.";
    return truncate(message, MAX_ERROR_CHARS);
}

const SESSION_EXPIRED_TEXT =
    "Error: the Outlook sign-in has expired. Stop calling tools and tell the user to sign in again.";

/** Called when a tool finds that the Outlook sign-in is no longer valid. */
export type AuthLostHandler = (error: Error) => void;

function defineTool<Schema extends z.ZodObject>(
    onAuthLost: AuthLostHandler,
    spec: {
        name: string;
        description: string;
        schema: Schema;
        run: (input: z.infer<Schema>) => Promise<ToolOutput>;
    },
): StructuredToolInterface {
    return tool(
        async (input: z.infer<Schema>): Promise<[string, string]> => {
            try {
                const output = await spec.run(input);
                return [wrapEmailData(output.text), output.summary];
            } catch (error) {
                if (error instanceof AuthRequiredError || error instanceof AuthFailedError) {
                    onAuthLost(error);
                    return [wrapEmailData(SESSION_EXPIRED_TEXT), SESSION_EXPIRED_TEXT];
                }
                const message = `Error: ${errorText(error)}`;
                return [wrapEmailData(message), message];
            }
        },
        {
            name: spec.name,
            description: spec.description,
            schema: spec.schema,
            responseFormat: "content_and_artifact",
        },
    );
}

/** The read-only mailbox tools the agent can call. */
export function createTools(
    context: ToolContext,
    onAuthLost: AuthLostHandler,
): StructuredToolInterface[] {
    const { source, index } = context;

    const listFolders = defineTool(onAuthLost, {
        name: "list_folders",
        description:
            "List every mail folder with its total and unread message counts. " +
            "Use it first when you do not know which folders exist.",
        schema: z.object({}),
        run: async () => {
            const folders = await source.listFolders();
            return {
                text: JSON.stringify(folders),
                summary: `${String(folders.length)} folders`,
            };
        },
    });

    const searchMail = defineTool(onAuthLost, {
        name: "search_mail",
        description:
            "Search messages with exact filters and return the newest matches as short " +
            "summaries (threadId, from, subject, received, unread, flagged, preview). " +
            "Every word of `query` must occur in the subject, body or sender. " +
            "Use read_thread with a threadId to read full bodies.",
        schema: z.object({
            query: z.string().optional().describe("Words that must all appear; omit to match any"),
            folder: z.string().optional().describe("Folder name, for example Inbox"),
            sender: z.string().optional().describe("Part of the sender's name or address"),
            unreadOnly: z.boolean().optional().describe("Only messages that are still unread"),
            sinceDays: z
                .number()
                .min(0)
                .optional()
                .describe("Only messages received within this many days"),
            limit: z
                .number()
                .int()
                .min(1)
                .max(MAX_SEARCH_RESULTS)
                .optional()
                .describe(`Maximum results, at most ${String(MAX_SEARCH_RESULTS)}`),
        }),
        run: async (input) => {
            const result = await source.search({
                ...(input.query === undefined ? {} : { query: input.query }),
                ...(input.folder === undefined ? {} : { folder: input.folder }),
                ...(input.sender === undefined ? {} : { sender: input.sender }),
                ...(input.unreadOnly === undefined ? {} : { unreadOnly: input.unreadOnly }),
                ...(input.sinceDays === undefined ? {} : { sinceDays: input.sinceDays }),
                ...(input.limit === undefined ? {} : { limit: input.limit }),
            });
            return {
                text: JSON.stringify({
                    totalMatches: result.total,
                    shown: result.messages.length,
                    messages: result.messages.map((message) => summarize(message)),
                }),
                summary: `${String(result.messages.length)} of ${String(result.total)} matching messages`,
            };
        },
    });

    const readThread = defineTool(onAuthLost, {
        name: "read_thread",
        description:
            "Read every message of one conversation, oldest first, with the sender, " +
            `recipients, date and body (cut to ${String(MAX_BODY_CHARS)} characters). ` +
            "Take the threadId from search_mail or semantic_search.",
        schema: z.object({ threadId: z.string().min(1).describe("The threadId of a message") }),
        run: async (input) => {
            const messages = await source.thread(input.threadId);
            const shown = messages.slice(-MAX_THREAD_MESSAGES);
            return {
                text: JSON.stringify({
                    threadId: input.threadId,
                    messageCount: messages.length,
                    omittedOlderMessages: messages.length - shown.length,
                    messages: shown.map((message) => ({
                        messageId: message.id,
                        folder: message.folder,
                        from: `${message.from.name} <${message.from.address}>`,
                        to: message.to.map((person) => `${person.name} <${person.address}>`),
                        subject: message.subject,
                        received: message.receivedAt,
                        unread: !message.isRead,
                        hasAttachments: message.hasAttachments,
                        body: truncate(message.body.trim(), MAX_BODY_CHARS),
                    })),
                }),
                summary: `${String(messages.length)} messages, subject "${messages[0]?.subject ?? ""}"`,
            };
        },
    });

    const mailStatistics = defineTool(onAuthLost, {
        name: "mail_statistics",
        description:
            "Counts for one folder or the whole mailbox: totals, unread, flagged, " +
            "unread high-importance, top senders and domains, volume over the last 7 days " +
            "and the oldest unread message.",
        schema: z.object({
            folder: z.string().optional().describe("Folder name; omit for all folders"),
        }),
        run: async (input) => {
            const statistics = await source.statistics(input.folder);
            return {
                text: JSON.stringify(statistics),
                summary: `${statistics.folder}: ${String(statistics.total)} messages, ${String(statistics.unread)} unread`,
            };
        },
    });

    const semanticSearch = defineTool(onAuthLost, {
        name: "semantic_search",
        description:
            "Find passages of mail by meaning rather than exact words, for example " +
            "deadlines, requests for action or a topic. Returns the closest passages with " +
            "their message metadata and a similarity score (higher is closer).",
        schema: z.object({
            query: z.string().min(1).describe("What to look for, in natural language"),
            k: z
                .number()
                .int()
                .min(1)
                .max(MAX_K)
                .optional()
                .describe(`Number of passages, at most ${String(MAX_K)}`),
        }),
        run: async (input) => {
            const passages = await index.search(input.query, input.k);
            const best = passages[0]?.similarity;
            return {
                text: JSON.stringify(passages),
                summary:
                    best === undefined
                        ? "no passages"
                        : `${String(passages.length)} passages, best similarity ${String(best)}`,
            };
        },
    });

    return [listFolders, searchMail, readThread, mailStatistics, semanticSearch];
}
