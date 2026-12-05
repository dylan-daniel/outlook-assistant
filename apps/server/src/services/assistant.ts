import { randomUUID } from "node:crypto";

import { ChatAnthropic } from "@langchain/anthropic";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { GraphRecursionError } from "@langchain/langgraph";
import type { Session, SessionSummary, Turn } from "@outlook-assistant/shared";
import { z } from "zod";

import { type AgentResult, runAgent } from "../agent/agent.js";
import {
    renderRefinementPrompt,
    renderRequestPrompt,
    renderSystemPrompt,
} from "../agent/prompts.js";
import { createTools } from "../agent/tools.js";
import { AppError } from "../errors.js";
import type { ProfileStore } from "../store/profiles.js";
import type { SessionStore } from "../store/sessions.js";
import type { MailContext, MailService } from "./mailbox.js";

const MAX_TITLE_CHARS = 80;
const MAX_OUTPUT_TOKENS = 8192;
const NO_KEY_MESSAGE = "Add ANTHROPIC_API_KEY to .env and restart.";
const SESSION_EXPIRED_MESSAGE = "Your Outlook sign-in has expired. Sign in again and retry.";

const statusSchema = z.object({ status: z.number() });

/** Everything the assistant needs from the rest of the application. */
export interface AssistantDependencies {
    apiKey: string | undefined;
    model: string;
    profiles: ProfileStore;
    sessions: SessionStore;
    mail: MailService;
    checkpointer: BaseCheckpointSaver & { deleteThread: (threadId: string) => Promise<void> };
}

function titleOf(request: string): string {
    const title = request.split(/\s+/).filter(Boolean).join(" ");
    return title.length <= MAX_TITLE_CHARS ? title : `${title.slice(0, MAX_TITLE_CHARS - 1)}…`;
}

function modelFailure(error: unknown): AppError {
    if (error instanceof AppError) {
        return error;
    }
    if (error instanceof GraphRecursionError) {
        return new AppError(
            "The assistant needed too many steps for this request. Try a narrower request.",
            502,
            { cause: error },
        );
    }
    const status = statusSchema.safeParse(error);
    const detail = error instanceof Error ? error.message : "Unknown error.";
    if (status.success && (status.data.status === 401 || status.data.status === 403)) {
        return new AppError(
            "Anthropic rejected the API key. Check ANTHROPIC_API_KEY in .env.",
            503,
            {
                cause: error,
            },
        );
    }
    if (status.success && status.data.status === 429) {
        return new AppError("Anthropic is rate limiting requests. Wait a moment and retry.", 429, {
            cause: error,
        });
    }
    return new AppError(`The assistant could not finish: ${detail}`, 502, { cause: error });
}

/** Runs requests through the agent and keeps the resulting sessions. */
export class AssistantService {
    private readonly models = new Map<string, ChatAnthropic>();
    private readonly busy = new Set<string>();

    constructor(private readonly deps: AssistantDependencies) {}

    list(): SessionSummary[] {
        return this.deps.sessions.list();
    }

    get(id: string): Session {
        const session = this.deps.sessions.get(id);
        if (session === undefined) {
            throw new AppError("That session no longer exists.", 404);
        }
        return session;
    }

    async remove(id: string): Promise<void> {
        if (this.busy.has(id)) {
            throw new AppError("That session is still working on a request.", 409);
        }
        if (!this.deps.sessions.delete(id)) {
            throw new AppError("That session no longer exists.", 404);
        }
        await this.deps.checkpointer.deleteThread(id);
    }

    /** Starts a session: runs the first request and stores the report as turn 1. */
    async start(request: string): Promise<Session> {
        const model = this.modelFor(this.deps.model);
        const mail = await this.deps.mail.context();
        const profile = this.deps.profiles.active();
        const id = randomUUID();
        const systemPrompt = await renderSystemPrompt(profile, {
            now: new Date(),
            account: mail.account,
        });
        const userPrompt = await renderRequestPrompt(request, profile);

        this.busy.add(id);
        try {
            const outcome = await this.run({ id, model, mail, systemPrompt, userPrompt });
            this.deps.sessions.create(
                {
                    id,
                    model: this.deps.model,
                    systemPrompt,
                    title: titleOf(request),
                    createdAt: new Date().toISOString(),
                    profile,
                },
                this.turn(1, "initial", request, userPrompt, outcome),
            );
        } catch (error) {
            await this.deps.checkpointer.deleteThread(id).catch(() => undefined);
            throw error;
        } finally {
            this.busy.delete(id);
        }
        return this.get(id);
    }

    /** Revises the latest report of a session according to a follow-up. */
    async refine(id: string, request: string): Promise<Session> {
        const session = this.get(id);
        const model = this.modelFor(session.model);
        if (this.busy.has(id)) {
            throw new AppError("That session is still working on a request.", 409);
        }
        this.busy.add(id);
        try {
            const mail = await this.deps.mail.context();
            const profile = this.deps.sessions.profileOf(id);
            if (profile === undefined) {
                throw new AppError("That session no longer exists.", 404);
            }
            const userPrompt = await renderRefinementPrompt(request, profile);
            const outcome = await this.run({
                id,
                model,
                mail,
                systemPrompt: session.systemPrompt,
                userPrompt,
            });
            const number = (session.turns.at(-1)?.number ?? 0) + 1;
            this.deps.sessions.addTurn(
                id,
                this.turn(number, "refinement", request, userPrompt, outcome),
            );
        } finally {
            this.busy.delete(id);
        }
        return this.get(id);
    }

    /** One agent turn on the session's thread; an expired Outlook sign-in becomes a 401. */
    private async run(turn: {
        id: string;
        model: ChatAnthropic;
        mail: MailContext;
        systemPrompt: string;
        userPrompt: string;
    }): Promise<AgentResult> {
        const abort = new AbortController();
        const tools = createTools(turn.mail, () => {
            abort.abort();
        });
        try {
            return await runAgent({
                model: turn.model,
                tools,
                systemPrompt: turn.systemPrompt,
                userPrompt: turn.userPrompt,
                threadId: turn.id,
                checkpointer: this.deps.checkpointer,
                signal: abort.signal,
            });
        } catch (error) {
            throw abort.signal.aborted
                ? new AppError(SESSION_EXPIRED_MESSAGE, 401, { cause: error })
                : modelFailure(error);
        }
    }

    private turn(
        number: number,
        kind: Turn["kind"],
        request: string,
        userPrompt: string,
        outcome: AgentResult,
    ): Turn {
        return {
            number,
            kind,
            request,
            userPrompt,
            report: outcome.report,
            trace: outcome.trace,
            usage: outcome.usage,
            createdAt: new Date().toISOString(),
        };
    }

    private modelFor(name: string): ChatAnthropic {
        if (this.deps.apiKey === undefined) {
            throw new AppError(NO_KEY_MESSAGE, 503);
        }
        let model = this.models.get(name);
        if (model === undefined) {
            model = new ChatAnthropic({
                model: name,
                apiKey: this.deps.apiKey,
                maxTokens: MAX_OUTPUT_TOKENS,
            });
            this.models.set(name, model);
        }
        return model;
    }
}
