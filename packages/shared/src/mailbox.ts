import { z } from "zod";

export const folderSummarySchema = z.object({
    name: z.string(),
    total: z.number().int().nonnegative(),
    unread: z.number().int().nonnegative(),
});

export const mailboxResponseSchema = z.object({
    folders: z.array(folderSummarySchema),
});

export const messageSummarySchema = z.object({
    threadId: z.string(),
    messageId: z.string(),
    folder: z.string(),
    from: z.string(),
    subject: z.string(),
    received: z.string(),
    unread: z.boolean(),
    flagged: z.boolean(),
    highImportance: z.boolean(),
    preview: z.string(),
});

export type FolderSummary = z.infer<typeof folderSummarySchema>;
export type MailboxResponse = z.infer<typeof mailboxResponseSchema>;
export type MessageSummary = z.infer<typeof messageSummarySchema>;
