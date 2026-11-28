import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Profile, ReportLength, Tone } from "@outlook-assistant/shared";

import { config } from "../config.js";

const TONE_GUIDANCE: Record<Tone, string> = {
    friendly: "friendly (warm and conversational, plain words, light touch)",
    professional: "professional (courteous, clear and neutral, no slang)",
    direct: "direct (short sentences, lead with the point, no pleasantries)",
    formal: "formal (polite and measured, complete sentences, traditional wording)",
};

const LENGTH_GUIDANCE: Record<ReportLength, string> = {
    brief: "brief (aim for under 200 words: the summary, the top items and next steps only)",
    standard: "standard (aim for 200 to 450 words with a short reason for each item)",
    detailed: "detailed (up to about 900 words, with context for each item and any drafts in full)",
};

const FORMAT_DIRECTIVES: Record<ReportLength, string> = {
    brief: "Markdown report, brief: under 200 words, summary first, finish with next steps.",
    standard:
        "Markdown report, standard length: 200 to 450 words, summary first, finish with next steps.",
    detailed:
        "Markdown report, detailed: up to about 900 words, summary first, finish with next steps.",
};

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

/** Replaces every `{{name}}` in the template; a placeholder without a value is an error. */
export function renderTemplate(template: string, values: Readonly<Record<string, string>>): string {
    return template
        .replaceAll(PLACEHOLDER, (_match, key: string) => {
            const value = values[key];
            if (value === undefined) {
                throw new Error(`The prompt template uses an unknown placeholder '${key}'.`);
            }
            return value;
        })
        .trim();
}

async function loadTemplate(name: string): Promise<string> {
    return readFile(path.join(config.paths.prompts, `${name}.md`), "utf8");
}

function bulletList(items: readonly string[]): string {
    return items.length === 0
        ? "    - none given"
        : items.map((item) => `    - ${item}`).join("\n");
}

/** Inputs of the system prompt besides the profile. */
export interface SystemPromptContext {
    now: Date;
    /** Address of the signed-in mailbox, when known. */
    account?: string | undefined;
}

/** Renders prompts/system.md for the given profile, moment and mailbox. */
export async function renderSystemPrompt(
    profile: Profile,
    context: SystemPromptContext,
): Promise<string> {
    const { now } = context;
    return renderTemplate(await loadTemplate("system"), {
        name: profile.name,
        role: profile.role,
        tone: TONE_GUIDANCE[profile.tone],
        reportLength: LENGTH_GUIDANCE[profile.reportLength],
        importantSenders: bulletList(profile.importantSenders),
        priorities: profile.priorities.trim() === "" ? "none given" : profile.priorities.trim(),
        today: now.toLocaleDateString("en-US", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
        }),
        time: now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        account: context.account ?? "not available",
    });
}

/** Renders prompts/request.md, which wraps the first request of a session. */
export async function renderRequestPrompt(request: string, profile: Profile): Promise<string> {
    return renderTemplate(await loadTemplate("request"), {
        request: request.trim(),
        format: FORMAT_DIRECTIVES[profile.reportLength],
    });
}

/** Renders prompts/refinement.md, which wraps a follow-up that revises the previous report. */
export async function renderRefinementPrompt(request: string, profile: Profile): Promise<string> {
    return renderTemplate(await loadTemplate("refinement"), {
        name: profile.name,
        request: request.trim(),
        format: FORMAT_DIRECTIVES[profile.reportLength],
    });
}
