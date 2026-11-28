import path from "node:path";

import { config as loadDotenv } from "dotenv";
import { z } from "zod";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

loadDotenv({ path: path.join(repoRoot, ".env"), quiet: true });

const envSchema = z.object({
    // A blank value (`ANTHROPIC_API_KEY=`) counts as not set.
    ANTHROPIC_API_KEY: z
        .string()
        .transform((value) => (value.trim() === "" ? undefined : value.trim()))
        .optional(),
    ANTHROPIC_MODEL: z.string().min(1).default("claude-haiku-5-5"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8000),
});

const env = envSchema.parse(process.env);
const dataDir = path.join(repoRoot, ".data");

/** Validated server settings and the on-disk locations it uses. */
export const config = {
    anthropicApiKey: env.ANTHROPIC_API_KEY,
    anthropicModel: env.ANTHROPIC_MODEL,
    port: env.PORT,
    paths: {
        dataDir,
        sessionFile: path.join(dataDir, "outlook-session.json"),
        lanceDb: path.join(dataDir, "lancedb"),
        prompts: path.join(repoRoot, "prompts"),
    },
} as const;
