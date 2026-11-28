import type { z } from "zod";

import { AppError } from "../errors.js";

/** Parses a request body with a zod schema; a mismatch becomes a 422 with a readable detail. */
export function parseBody<Schema extends z.ZodType>(
    schema: Schema,
    body: unknown,
): z.infer<Schema> {
    const result = schema.safeParse(body);
    if (result.success) {
        return result.data;
    }
    const detail = result.error.issues
        .map((issue) =>
            issue.path.length === 0
                ? issue.message
                : `${issue.path.map(String).join(".")}: ${issue.message}`,
        )
        .join("; ");
    throw new AppError(detail, 422);
}
