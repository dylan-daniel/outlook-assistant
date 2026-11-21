import { MAX_REQUEST_CHARS } from "@outlook-assistant/shared";
import { useEffect, useRef, useState } from "react";

interface RequestBoxProps {
    mode: "new" | "refine";
    disabled: boolean;
    busy: boolean;
    examples: string[];
    onSubmit: (text: string) => Promise<boolean>;
}

export function RequestBox({ mode, disabled, busy, examples, onSubmit }: RequestBoxProps) {
    const [text, setText] = useState("");
    const box = useRef<HTMLTextAreaElement>(null);
    const tokens = Math.ceil(text.length / 4);
    const empty = text.trim().length === 0;
    const refining = mode === "refine";

    useEffect(() => {
        if (mode === "refine") {
            box.current?.focus();
        }
    }, [mode]);

    async function submit() {
        if (empty || disabled || busy) {
            return;
        }
        if (await onSubmit(text)) {
            setText("");
        }
    }

    return (
        <section className="card">
            <h2>{refining ? "Follow-up" : "New request"}</h2>
            <textarea
                ref={box}
                aria-label={refining ? "Follow-up request" : "Request"}
                rows={refining ? 3 : 5}
                value={text}
                maxLength={MAX_REQUEST_CHARS}
                disabled={disabled}
                readOnly={busy}
                placeholder={
                    refining
                        ? "Ask for changes, e.g. shorter, only unread, add a table..."
                        : "What should the assistant look into?"
                }
                onChange={(e) => {
                    setText(e.target.value);
                }}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void submit();
                    }
                }}
            />
            <div className="row between">
                <span className="muted small">
                    {text.length} / {MAX_REQUEST_CHARS} characters · about {tokens} tokens
                </span>
                <button
                    type="button"
                    disabled={disabled || busy || empty}
                    onClick={() => void submit()}
                >
                    {busy ? "Working..." : refining ? "Refine report" : "Generate report"}
                </button>
            </div>
            {!refining && !disabled && examples.length > 0 ? (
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
            ) : null}
            {disabled ? <p className="muted small">Sign in to Outlook to send requests.</p> : null}
        </section>
    );
}
