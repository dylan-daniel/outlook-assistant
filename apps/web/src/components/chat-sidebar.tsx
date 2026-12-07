import type { SessionSummary } from "@outlook-assistant/shared";

interface ChatSidebarProps {
    sessions: SessionSummary[];
    activeId: string | undefined;
    onNew: () => void;
    onOpen: (id: string) => void;
    onDelete: (id: string) => void;
}

function describe(item: SessionSummary): string {
    const turns = `${String(item.turns)} ${item.turns === 1 ? "turn" : "turns"}`;
    const date = new Date(item.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
    });
    return `${item.profileLabel} · ${turns} · ${date}`;
}

export function ChatSidebar({ sessions, activeId, onNew, onOpen, onDelete }: ChatSidebarProps) {
    return (
        <>
            <button type="button" className="new-chat" onClick={onNew}>
                <span className="new-chat-plus" aria-hidden="true">
                    +
                </span>
                New chat
            </button>
            <h2 className="section-label">Chats</h2>
            {sessions.length === 0 ? (
                <p className="muted empty-note">No chats yet.</p>
            ) : (
                <ul className="chat-list">
                    {sessions.map((item) => (
                        <li key={item.id} className={item.id === activeId ? "active" : ""}>
                            <button
                                type="button"
                                className="chat-main"
                                title={describe(item)}
                                onClick={() => {
                                    onOpen(item.id);
                                }}
                            >
                                <span className="chat-title">{item.title}</span>
                            </button>
                            <button
                                type="button"
                                className="chat-delete"
                                aria-label={`Delete ${item.title}`}
                                onClick={() => {
                                    if (window.confirm("Delete this chat?")) {
                                        onDelete(item.id);
                                    }
                                }}
                            >
                                ×
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}
