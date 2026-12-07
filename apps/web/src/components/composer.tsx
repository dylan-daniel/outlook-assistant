import { MAX_REQUEST_CHARS } from "@outlook-assistant/shared";
import { useLayoutEffect, useRef } from "react";

interface ComposerProps {
    text: string;
    refining: boolean;
    busy: boolean;
    error: string | undefined;
    onTextChange: (text: string) => void;
    onSend: () => void;
}

const MIN_LINES = 1;
const MAX_LINES = 8;

export function Composer({ text, refining, busy, error, onTextChange, onSend }: ComposerProps) {
    const box = useRef<HTMLTextAreaElement>(null);
    const wrapper = useRef<HTMLDivElement>(null);
    const empty = text.trim().length === 0;

    useLayoutEffect(() => {
        const element = box.current;
        if (element === null) {
            return;
        }
        const style = getComputedStyle(element);
        const line = Number.parseFloat(style.lineHeight);
        const padding =
            Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
        element.style.height = "auto";
        const height = Math.min(
            Math.max(element.scrollHeight, line * MIN_LINES + padding),
            line * MAX_LINES + padding,
        );
        element.style.height = `${String(height)}px`;
    }, [text]);

    useLayoutEffect(() => {
        const element = wrapper.current;
        const host = element?.parentElement;
        if (!element || !host) {
            return;
        }
        const publish = () => {
            host.style.setProperty("--composer-h", `${String(element.offsetHeight)}px`);
        };
        publish();
        const observer = new ResizeObserver(publish);
        observer.observe(element);
        return () => {
            observer.disconnect();
        };
    }, []);

    useLayoutEffect(() => {
        if (!busy) {
            box.current?.focus();
        }
    }, [busy]);

    function send() {
        if (!empty && !busy) {
            onSend();
        }
    }

    return (
        <div className="composer" ref={wrapper}>
            <div className="chat-inner">
                {error ? (
                    <p className="inline-error" role="alert">
                        {error}
                    </p>
                ) : null}
                <div className="composer-box">
                    <textarea
                        ref={box}
                        aria-label={refining ? "Follow-up request" : "Request"}
                        rows={MIN_LINES}
                        value={text}
                        maxLength={MAX_REQUEST_CHARS}
                        disabled={busy}
                        placeholder={
                            refining
                                ? "Ask for a change, e.g. make it shorter"
                                : "Ask about your mail, e.g. Triage my unread mail"
                        }
                        onChange={(e) => {
                            onTextChange(e.target.value);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                send();
                            }
                        }}
                    />
                    <div className="composer-row">
                        <span className="faint tiny">
                            {text.length}/{MAX_REQUEST_CHARS} · ~{Math.ceil(text.length / 4)} tokens
                        </span>
                        <button
                            type="button"
                            className="send-button"
                            aria-label={refining ? "Refine" : "Send"}
                            title={refining ? "Refine" : "Send"}
                            disabled={busy || empty}
                            onClick={send}
                        >
                            ↑
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
