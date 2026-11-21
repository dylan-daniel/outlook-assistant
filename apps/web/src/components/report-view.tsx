import type { Session, Turn } from "@outlook-assistant/shared";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface ReportViewProps {
    session: Session | undefined;
    disabled: boolean;
    busy: boolean;
}

function turnLabel(turn: Turn): string {
    return turn.kind === "initial" ? "Report" : `Refinement ${String(turn.number - 1)}`;
}

function TurnCard({ turn, latest }: { turn: Turn; latest: boolean }) {
    return (
        <article className={`turn ${turn.kind}`}>
            <header className="turn-head">
                <span className="badge">
                    v{turn.number} · {turnLabel(turn)}
                </span>
                {latest ? <span className="badge current">latest</span> : null}
                <span className="muted small">{new Date(turn.createdAt).toLocaleString()}</span>
            </header>
            <p className="turn-request">{turn.request}</p>
            <div className="markdown">
                <Markdown remarkPlugins={[remarkGfm]}>{turn.report}</Markdown>
            </div>
            <footer className="muted small">
                {turn.usage.inputTokens} in / {turn.usage.outputTokens} out tokens
            </footer>
            {turn.trace.length > 0 ? (
                <details>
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
        </article>
    );
}

export function ReportView({ session, disabled, busy }: ReportViewProps) {
    if (disabled) {
        return (
            <section className="card empty">
                <h2>Report</h2>
                <p className="muted">Sign in to Outlook to generate a report.</p>
            </section>
        );
    }

    if (!session) {
        return (
            <section className="card empty">
                <h2>Report</h2>
                <p className="muted">
                    {busy ? "Reading your mailbox..." : "Your report will appear here."}
                </p>
            </section>
        );
    }

    return (
        <section className="thread">
            <h2 className="thread-title">{session.title}</h2>
            {session.turns.map((turn, index) => (
                <TurnCard
                    key={turn.number}
                    turn={turn}
                    latest={index === session.turns.length - 1}
                />
            ))}
            {busy ? <p className="muted pending">Working on it...</p> : null}
        </section>
    );
}
