import type { AuthStatus } from "@outlook-assistant/shared";

interface LoginPanelProps {
    auth: AuthStatus | undefined;
    pending: boolean;
    onLogin: () => void;
    onCancel: () => void;
    onLogout: () => void;
}

export function LoginPanel({ auth, pending, onLogin, onCancel, onLogout }: LoginPanelProps) {
    const signingIn = pending || auth?.state === "signing_in";

    if (auth?.state === "signed_in") {
        return (
            <section className="card login-panel">
                <div>
                    <span className="status-dot online" aria-hidden="true" />
                    <strong>Outlook</strong>
                    <span className="muted"> signed in as {auth.account ?? "your account"}</span>
                </div>
                <button type="button" className="secondary" onClick={onLogout}>
                    Sign out
                </button>
            </section>
        );
    }

    return (
        <section className="card login-panel">
            <div>
                <span className="status-dot" aria-hidden="true" />
                <strong>Outlook</strong>
                <span className="muted">
                    {signingIn
                        ? " complete sign-in in the browser window"
                        : " sign in to let the assistant read your mailbox"}
                </span>
                {auth?.state === "error" && auth.message ? (
                    <p className="error-text">{auth.message}</p>
                ) : null}
            </div>
            <div className="row">
                <button type="button" disabled={signingIn} onClick={onLogin}>
                    {signingIn ? "Waiting for sign-in..." : "Sign in to Outlook"}
                </button>
                {pending ? (
                    <button type="button" className="secondary" onClick={onCancel}>
                        Cancel
                    </button>
                ) : null}
            </div>
        </section>
    );
}
