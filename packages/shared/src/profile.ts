import { z } from "zod";

export const toneSchema = z.enum(["friendly", "professional", "direct", "formal"]);
export const reportLengthSchema = z.enum(["brief", "standard", "detailed"]);

export const MAX_LABEL_CHARS = 60;

/** The editable fields of a profile. */
export const profileInputSchema = z.object({
    label: z.string().trim().min(1).max(MAX_LABEL_CHARS),
    name: z.string().min(1).max(80),
    role: z.string().min(1).max(160),
    tone: toneSchema.default("professional"),
    reportLength: reportLengthSchema.default("standard"),
    importantSenders: z.array(z.string().min(1).max(320)).max(20).default([]),
    priorities: z.string().max(1000).default(""),
});

export const profileSchema = profileInputSchema.extend({ id: z.uuid() });

export const profilesResponseSchema = z.object({
    activeId: z.uuid(),
    profiles: z.array(profileSchema),
});

export const activeProfileRequestSchema = z.object({ id: z.uuid() });

export type Tone = z.infer<typeof toneSchema>;
export type ReportLength = z.infer<typeof reportLengthSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type ProfileInput = z.infer<typeof profileInputSchema>;
export type ProfilesResponse = z.infer<typeof profilesResponseSchema>;
export type ActiveProfileRequest = z.infer<typeof activeProfileRequestSchema>;
