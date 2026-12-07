import type { AuthStatus } from "@outlook-assistant/shared";

interface LoginPanelProps {
    auth: AuthStatus | undefined;
    pending: boolean;
    onLogin: () => void;
    onCancel: () => void;
}

export function LoginPanel({ auth, pending, onLogin, onCancel }: LoginPanelProps) {
    const signingIn = pending || auth?.state === "signing_in";

    return (
        <section className="login-panel">
            <h2>Sign in to Outlook</h2>
            <p className="muted">
                {signingIn
                    ? "Complete the sign-in in the browser window that opened."
                    : "Sign in to let the assistant read your mailbox. It only has read-only access."}
            </p>
            {auth?.state === "error" && auth.message ? (
                <p className="error-text">{auth.message}</p>
            ) : null}
            <div className="row">
                <button type="button" className="primary" disabled={signingIn} onClick={onLogin}>
                    {signingIn ? "Waiting for sign-in..." : "Sign in to Outlook"}
                </button>
                {pending ? (
                    <button type="button" className="ghost" onClick={onCancel}>
                        Cancel
                    </button>
                ) : null}
            </div>
        </section>
    );
}
