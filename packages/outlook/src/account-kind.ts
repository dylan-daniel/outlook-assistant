import { z } from "zod";

/** Zod schema for the kind of Microsoft account behind a mailbox. */
export const accountKindSchema = z.enum(["work", "personal"]);

/** `work` is a work or school (Entra ID) account; `personal` is an outlook.com/hotmail/live one. */
export type AccountKind = z.infer<typeof accountKindSchema>;
