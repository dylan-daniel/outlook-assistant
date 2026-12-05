import { z } from "zod";

export const MAX_REQUEST_CHARS = 4000;

export const textRequestSchema = z.object({
    request: z
        .string()
        .max(MAX_REQUEST_CHARS)
        .refine((value) => value.trim().length > 0, { error: "Type a request first." }),
});

export const newSessionRequestSchema = textRequestSchema;
export const refineRequestSchema = textRequestSchema;

export const traceStepSchema = z.object({
    tool: z.string(),
    arguments: z.record(z.string(), z.unknown()),
    result: z.string(),
});

export const usageSchema = z.object({
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
});

export const turnSchema = z.object({
    number: z.number().int().positive(),
    kind: z.enum(["initial", "refinement"]),
    request: z.string(),
    userPrompt: z.string(),
    report: z.string(),
    trace: z.array(traceStepSchema),
    usage: usageSchema,
    createdAt: z.string(),
});

export const sessionSchema = z.object({
    id: z.string(),
    model: z.string(),
    systemPrompt: z.string(),
    title: z.string(),
    profileLabel: z.string(),
    turns: z.array(turnSchema),
});

export const sessionSummarySchema = z.object({
    id: z.string(),
    title: z.string(),
    createdAt: z.string(),
    profileLabel: z.string(),
    turns: z.number().int().nonnegative(),
});

export const configResponseSchema = z.object({
    model: z.string(),
    exampleRequests: z.array(z.string()),
});

export type TextRequest = z.infer<typeof textRequestSchema>;
export type NewSessionRequest = z.infer<typeof newSessionRequestSchema>;
export type RefineRequest = z.infer<typeof refineRequestSchema>;
export type TraceStep = z.infer<typeof traceStepSchema>;
export type Usage = z.infer<typeof usageSchema>;
export type Turn = z.infer<typeof turnSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type SessionSummary = z.infer<typeof sessionSummarySchema>;
export type ConfigResponse = z.infer<typeof configResponseSchema>;
