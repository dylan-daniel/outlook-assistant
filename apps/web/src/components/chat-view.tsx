import type { Session, Turn } from "@outlook-assistant/shared";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Composer } from "./composer.js";

interface ChatViewProps {
    session: Session | undefined;
    /** Label of the profile a new chat would use. */
    activeProfileLabel: string | undefined;
    /** The request being worked on, shown before its report arrives. */
    pendingText: string | undefined;
    busy: boolean;
    error: string | undefined;
    examples: string[];
    onSubmit: (text: string) => Promise<boolean>;
}

function turnLabel(turn: Turn): string {
    return turn.kind === "initial" ? "Report" : `Refinement ${String(turn.number - 1)}`;
}

function clock(iso: string): string {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function Report({ turn }: { turn: Turn }) {
    return (
        <div className="message assistant">
            <article className="report markdown">
                <Markdown remarkPlugins={[remarkGfm]}>{turn.report}</Markdown>
            </article>
            <div className="message-footer">
                <span title={turnLabel(turn)}>
                    {clock(turn.createdAt)} · v{turn.number} ·{" "}
                    {turn.usage.inputTokens.toLocaleString()} in /{" "}
                    {turn.usage.outputTokens.toLocaleString()} out tokens
                </span>
                {turn.trace.length > 0 ? (
                    <details className="lookups">
                        <summary>Mailbox lookups ({turn.trace.length})</summary>
                        <ul className="trace">
                            {turn.trace.map((step, index) => (
                                <li key={`${step.tool}-${String(index)}`}>
                                    <code>{step.tool}</code>
                                    <pre>{JSON.stringify(step.arguments)}</pre>
                                </li>
                            ))}
                        </ul>
                    </details>
                ) : null}
            </div>
        </div>
    );
}

export function ChatView({
    session,
    activeProfileLabel,
    pendingText,
    busy,
    error,
    examples,
    onSubmit,
}: ChatViewProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const [text, setText] = useState("");
    const turnCount = session?.turns.length ?? 0;
    const empty = session === undefined && pendingText === undefined;

    useEffect(() => {
        scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
    }, [session?.id, turnCount, pendingText]);

    return (
        <section className="chat">
            <div className="chat-header">
                <h2 className="chat-heading">{session?.title ?? "New chat"}</h2>
                <span className="pill">
                    Profile: {session?.profileLabel ?? activeProfileLabel ?? "..."}
                </span>
            </div>
            <div className="messages" ref={scroller}>
                <div className="chat-inner">
                    {empty ? (
                        <div className="empty-chat">
                            <p className="empty-title">What do you want to know about your mail?</p>
                            <div className="chips">
                                {examples.map((example) => (
                                    <button
                                        key={example}
                                        type="button"
                                        className="chip"
                                        disabled={busy}
                                        onClick={() => {
                                            setText(example);
                                        }}
                                    >
                                        {example}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : null}
                    {session?.turns.map((turn) => (
                        <div key={turn.number} className="turn-group">
                            <div className="message user">
                                <div className="bubble">{turn.request}</div>
                            </div>
                            <Report turn={turn} />
                        </div>
                    ))}
                    {pendingText === undefined ? null : (
                        <div className="turn-group">
                            <div className="message user">
                                <div className="bubble">{pendingText}</div>
                            </div>
                            <div className="message assistant">
                                <div className="thinking" role="status">
                                    <span className="shimmer">Reading your mailbox</span>
                                    <span className="dots" aria-hidden="true">
                                        <i />
                                        <i />
                                        <i />
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            <Composer
                text={text}
                refining={session !== undefined}
                busy={busy}
                error={error}
                onTextChange={setText}
                onSend={() => {
                    const sent = text;
                    setText("");
                    void onSubmit(sent).then((ok) => {
                        if (!ok) {
                            setText(sent);
                        }
                    });
                }}
            />
        </section>
    );
}
