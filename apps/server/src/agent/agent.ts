import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
    AIMessage,
    type BaseMessage,
    HumanMessage,
    RemoveMessage,
    SystemMessage,
    ToolMessage,
} from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { ToolNode, toolsCondition } from "@langchain/langgraph/prebuilt";
import type { TraceStep, Usage } from "@outlook-assistant/shared";
import { z } from "zod";

/** Upper bound for graph steps in one turn; each model call and each tool run is a step. */
export const RECURSION_LIMIT = 25;

const MAX_RESULT_CHARS = 300;
const argumentsSchema = z.record(z.string(), z.unknown());
const messageUsageSchema = z.object({
    usage_metadata: z.object({ input_tokens: z.number(), output_tokens: z.number() }),
});
const toolMessageSchema = z.object({
    tool_call_id: z.string(),
    content: z.unknown(),
    artifact: z.unknown().optional(),
});

/** Everything needed to run one turn of a conversation. */
export interface AgentRequest {
    /** A chat model that supports tool calling. */
    model: BaseChatModel;
    tools: StructuredToolInterface[];
    systemPrompt: string;
    /** The user message for this turn; earlier turns come from the checkpoint. */
    userPrompt: string;
    /** Conversation identifier; turns with the same id share memory. */
    threadId: string;
    checkpointer: BaseCheckpointSaver;
    /** Aborts the turn at the next step boundary. */
    signal?: AbortSignal;
}

/** The outcome of one turn. */
export interface AgentResult {
    report: string;
    trace: TraceStep[];
    usage: Usage;
}

function textOf(content: unknown): string {
    if (typeof content === "string") {
        return content;
    }
    return z
        .array(z.object({ type: z.string(), text: z.string().optional() }))
        .catch([])
        .parse(content)
        .map((block) => (block.type === "text" ? (block.text ?? "") : ""))
        .join("");
}

function shorten(text: string): string {
    const oneLine = text.replaceAll(/\s+/g, " ").trim();
    return oneLine.length <= MAX_RESULT_CHARS ? oneLine : `${oneLine.slice(0, MAX_RESULT_CHARS)}…`;
}

function resultOf(message: BaseMessage): { id: string; result: string } | undefined {
    if (!ToolMessage.isInstance(message)) {
        return undefined;
    }
    const parsed = toolMessageSchema.parse(message);
    const summary = typeof parsed.artifact === "string" ? parsed.artifact : undefined;
    return { id: parsed.tool_call_id, result: summary ?? shorten(textOf(parsed.content)) };
}

/** Pairs each tool call the model made with the summary of its result, in call order. */
export function buildTrace(messages: readonly BaseMessage[]): TraceStep[] {
    const results = new Map<string, string>();
    for (const message of messages) {
        const found = resultOf(message);
        if (found !== undefined) {
            results.set(found.id, found.result);
        }
    }
    return messages
        .filter((message) => AIMessage.isInstance(message))
        .flatMap((message) =>
            (message.tool_calls ?? []).map((call) => ({
                tool: call.name,
                arguments: argumentsSchema.parse(call.args),
                result: results.get(call.id ?? "") ?? "No result was returned.",
            })),
        );
}

/** Adds up the token counts the model reported for the given messages. */
export function sumUsage(messages: readonly BaseMessage[]): Usage {
    let inputTokens = 0;
    let outputTokens = 0;
    for (const message of messages) {
        const reported = messageUsageSchema.safeParse(message);
        if (reported.success) {
            inputTokens += reported.data.usage_metadata.input_tokens;
            outputTokens += reported.data.usage_metadata.output_tokens;
        }
    }
    return { inputTokens, outputTokens };
}

type Graph = ReturnType<typeof buildGraph>;

/** Removes the messages a failed turn left in the checkpoint, so a retry starts clean. */
async function discardTurn(graph: Graph, config: RunnableConfig, keep: number): Promise<void> {
    const state = (await graph.getState(config)).values as { messages?: BaseMessage[] };
    const messages = state.messages ?? [];
    const removals = messages
        .slice(keep)
        .flatMap((message) =>
            message.id === undefined ? [] : [new RemoveMessage({ id: message.id })],
        );
    if (removals.length > 0) {
        await graph.updateState(config, { messages: removals }, "tools");
    }
}

function buildGraph(request: AgentRequest) {
    if (request.model.bindTools === undefined) {
        throw new Error("The chat model does not support tool calling.");
    }
    const model = request.model.bindTools(request.tools);
    const system = new SystemMessage(request.systemPrompt);
    return new StateGraph(MessagesAnnotation)
        .addNode("agent", async (state) => ({
            messages: [await model.invoke([system, ...state.messages])],
        }))
        .addNode("tools", new ToolNode(request.tools))
        .addEdge(START, "agent")
        .addConditionalEdges("agent", toolsCondition, ["tools", END])
        .addEdge("tools", "agent")
        .compile({ checkpointer: request.checkpointer });
}

/**
 * Runs one turn: the model plans, calls tools until it has what it needs, then writes the
 * report. The conversation so far is loaded from, and saved to, the checkpoint of `threadId`.
 */
export async function runAgent(request: AgentRequest): Promise<AgentResult> {
    const graph = buildGraph(request);
    const config: RunnableConfig = {
        configurable: { thread_id: request.threadId },
        recursionLimit: RECURSION_LIMIT,
    };
    const previous = (await graph.getState(config)).values as { messages?: BaseMessage[] };
    const before = previous.messages?.length ?? 0;

    let finalState;
    try {
        finalState = await graph.invoke(
            { messages: [new HumanMessage(request.userPrompt)] },
            request.signal === undefined ? config : { ...config, signal: request.signal },
        );
    } catch (error) {
        await discardTurn(graph, config, before).catch(() => undefined);
        throw error;
    }

    const added = finalState.messages.slice(before + 1);
    const report = textOf(
        added.filter((message) => AIMessage.isInstance(message)).at(-1)?.content,
    ).trim();
    if (report === "") {
        throw new Error("The model finished without writing a report.");
    }
    return { report, trace: buildTrace(added), usage: sumUsage(added) };
}
