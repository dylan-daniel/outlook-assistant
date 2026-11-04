import { z } from "zod";

export const authStateSchema = z.enum(["signed_out", "signing_in", "signed_in", "error"]);

export const authStatusSchema = z.object({
    state: authStateSchema,
    account: z.string().optional(),
    message: z.string().optional(),
});

export type AuthState = z.infer<typeof authStateSchema>;
export type AuthStatus = z.infer<typeof authStatusSchema>;
