import type { AuthStatus } from "@outlook-assistant/shared";

interface TopBarProps {
    auth: AuthStatus | undefined;
    onLogout: () => void;
    onTogglePanel: (panel: "chats" | "profiles") => void;
}

export function TopBar({ auth, onLogout, onTogglePanel }: TopBarProps) {
    const signedIn = auth?.state === "signed_in";

    return (
        <header className="top-bar">
            <div className="top-bar-left">
                <button
                    type="button"
                    className="ghost toggle toggle-chats"
                    aria-label="Chats"
                    title="Chats"
                    onClick={() => {
                        onTogglePanel("chats");
                    }}
                >
                    ☰
                </button>
                <h1>Outlook Assistant</h1>
            </div>
            <div className="top-bar-right">
                {signedIn ? (
                    <>
                        <span className="account muted">
                            <span className="status-dot" aria-hidden="true" />
                            Signed in as {auth.account ?? "your account"}
                        </span>
                        <button type="button" className="ghost" onClick={onLogout}>
                            Sign out
                        </button>
                    </>
                ) : (
                    <span className="muted">Not signed in</span>
                )}
                <button
                    type="button"
                    className="ghost toggle toggle-profiles"
                    aria-label="Profiles"
                    title="Profiles"
                    onClick={() => {
                        onTogglePanel("profiles");
                    }}
                >
                    ◧
                </button>
            </div>
        </header>
    );
}
