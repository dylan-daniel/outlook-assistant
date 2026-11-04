import { z } from "zod";

export const toneSchema = z.enum(["friendly", "professional", "direct", "formal"]);
export const reportLengthSchema = z.enum(["brief", "standard", "detailed"]);

export const profileSchema = z.object({
    name: z.string().min(1).max(80),
    role: z.string().min(1).max(160),
    tone: toneSchema.default("professional"),
    reportLength: reportLengthSchema.default("standard"),
    importantSenders: z.array(z.string().min(1).max(320)).max(20).default([]),
    priorities: z.string().max(1000).default(""),
});

export type Tone = z.infer<typeof toneSchema>;
export type ReportLength = z.infer<typeof reportLengthSchema>;
export type Profile = z.infer<typeof profileSchema>;
