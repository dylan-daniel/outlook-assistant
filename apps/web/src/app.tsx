import type {
    AuthStatus,
    ConfigResponse,
    MailboxResponse,
    Profile,
    Session,
    SessionSummary,
} from "@outlook-assistant/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, isAbort, messageOf } from "./api.js";
import { LoginPanel } from "./components/login-panel.js";
import { ProfilePanel } from "./components/profile-panel.js";
import { ReportView } from "./components/report-view.js";
import { RequestBox } from "./components/request-box.js";

const blankProfile: Profile = {
    name: "",
    role: "",
    tone: "professional",
    reportLength: "standard",
    importantSenders: [],
    priorities: "",
};

export function App() {
    const [config, setConfig] = useState<ConfigResponse>();
    const [auth, setAuth] = useState<AuthStatus>();
    const [loginPending, setLoginPending] = useState(false);
    const [profile, setProfile] = useState<Profile>();
    const [profileRevision, setProfileRevision] = useState(0);
    const [savingProfile, setSavingProfile] = useState(false);
    const [mailbox, setMailbox] = useState<MailboxResponse>();
    const [sessions, setSessions] = useState<SessionSummary[]>([]);
    const [session, setSession] = useState<Session>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();

    const signedIn = auth?.state === "signed_in";
    const loginAbort = useRef<AbortController>(undefined);
    const view = useRef(0);

    useEffect(() => {
        async function load() {
            const [configResult, authResult, profileResult] = await Promise.allSettled([
                api.config(),
                api.authStatus(),
                api.profile(),
            ]);
            if (configResult.status === "fulfilled") {
                setConfig(configResult.value);
            } else {
                setError(messageOf(configResult.reason));
            }
            if (authResult.status === "fulfilled") {
                setAuth(authResult.value);
            } else {
                setError(messageOf(authResult.reason));
            }
            if (profileResult.status === "fulfilled") {
                setProfile(profileResult.value);
                setProfileRevision((value) => value + 1);
            }
        }
        void load();
        return () => {
            loginAbort.current?.abort();
        };
    }, []);

    const refreshSessions = useCallback(async () => {
        try {
            setSessions(await api.sessions());
        } catch (caught) {
            setError(messageOf(caught));
        }
    }, []);

    useEffect(() => {
        if (!signedIn) {
            return;
        }
        let cancelled = false;
        async function load() {
            // History comes from local storage, so a mailbox error must not hide it.
            const [mailboxResult, sessionsResult] = await Promise.allSettled([
                api.mailbox(),
                api.sessions(),
            ]);
            if (cancelled) {
                return;
            }
            if (sessionsResult.status === "fulfilled") {
                setSessions(sessionsResult.value);
            }
            if (mailboxResult.status === "fulfilled") {
                setMailbox(mailboxResult.value);
            }
            const failed = [mailboxResult, sessionsResult].find(
                (result) => result.status === "rejected",
            );
            if (failed !== undefined) {
                setError(messageOf(failed.reason));
            }
        }
        void load();
        return () => {
            cancelled = true;
        };
    }, [signedIn]);

    async function login() {
        setError(undefined);
        const controller = new AbortController();
        loginAbort.current = controller;
        setLoginPending(true);
        try {
            setAuth(await api.login(controller.signal));
        } catch (caught) {
            if (isAbort(caught)) {
                try {
                    setAuth(await api.authStatus());
                } catch {
                    // Status stays as it was; the user can try signing in again.
                }
            } else {
                setError(messageOf(caught));
            }
        } finally {
            if (loginAbort.current === controller) {
                loginAbort.current = undefined;
                setLoginPending(false);
            }
        }
    }

    function cancelLogin() {
        loginAbort.current?.abort();
    }

    async function logout() {
        setError(undefined);
        try {
            setAuth(await api.logout());
            view.current += 1;
            setMailbox(undefined);
            setSession(undefined);
            setSessions([]);
        } catch (caught) {
            setError(messageOf(caught));
        }
    }

    async function saveProfile(next: Profile) {
        setError(undefined);
        setSavingProfile(true);
        try {
            setProfile(await api.saveProfile(next));
            setProfileRevision((value) => value + 1);
        } catch (caught) {
            setError(messageOf(caught));
        } finally {
            setSavingProfile(false);
        }
    }

    async function resetProfile() {
        setError(undefined);
        setSavingProfile(true);
        try {
            setProfile(await api.resetProfile());
            setProfileRevision((value) => value + 1);
        } catch (caught) {
            setError(messageOf(caught));
        } finally {
            setSavingProfile(false);
        }
    }

    async function submit(text: string): Promise<boolean> {
        setError(undefined);
        setBusy(true);
        const token = view.current;
        try {
            const next = session
                ? await api.refine(session.id, text)
                : await api.createSession(text);
            if (view.current === token) {
                setSession(next);
            }
            await refreshSessions();
            return true;
        } catch (caught) {
            setError(messageOf(caught));
            return false;
        } finally {
            setBusy(false);
        }
    }

    async function openSession(id: string) {
        setError(undefined);
        view.current += 1;
        const token = view.current;
        try {
            const next = await api.session(id);
            if (view.current === token) {
                setSession(next);
            }
        } catch (caught) {
            setError(messageOf(caught));
        }
    }

    async function removeSession(id: string) {
        setError(undefined);
        try {
            await api.deleteSession(id);
            if (session?.id === id) {
                view.current += 1;
                setSession(undefined);
            }
            await refreshSessions();
        } catch (caught) {
            setError(messageOf(caught));
        }
    }

    return (
        <div className="app">
            <header className="app-header">
                <div>
                    <h1>Outlook Assistant</h1>
                    {config ? <span className="muted small">Model: {config.model}</span> : null}
                </div>
                {signedIn && mailbox ? (
                    <ul className="folders">
                        {mailbox.folders.map((folder) => (
                            <li key={folder.name}>
                                <strong>{folder.name}</strong>
                                <span>
                                    {folder.total} total · {folder.unread} unread
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </header>

            <LoginPanel
                auth={auth}
                pending={loginPending}
                onLogin={() => void login()}
                onCancel={cancelLogin}
                onLogout={() => void logout()}
            />

            {error ? (
                <div className="banner" role="alert">
                    {error}
                </div>
            ) : null}

            <div className="layout">
                <aside className="sidebar">
                    <ProfilePanel
                        key={profileRevision}
                        profile={profile ?? blankProfile}
                        saving={savingProfile}
                        onSave={(next) => void saveProfile(next)}
                        onReset={() => void resetProfile()}
                    />
                    <section className="card">
                        <div className="row between">
                            <h2>History</h2>
                            {session ? (
                                <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => {
                                        view.current += 1;
                                        setSession(undefined);
                                    }}
                                >
                                    New session
                                </button>
                            ) : null}
                        </div>
                        {sessions.length === 0 ? (
                            <p className="muted small">No past sessions yet.</p>
                        ) : (
                            <ul className="history">
                                {sessions.map((item) => (
                                    <li
                                        key={item.id}
                                        className={item.id === session?.id ? "active" : ""}
                                    >
                                        <button
                                            type="button"
                                            className="link"
                                            onClick={() => void openSession(item.id)}
                                        >
                                            <span>{item.title}</span>
                                            <span className="muted small">
                                                {item.turns} {item.turns === 1 ? "turn" : "turns"} ·{" "}
                                                {new Date(item.createdAt).toLocaleDateString()}
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            className="icon"
                                            aria-label={`Delete ${item.title}`}
                                            onClick={() => void removeSession(item.id)}
                                        >
                                            ×
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </aside>

                <main className="main">
                    {session ? null : (
                        <RequestBox
                            mode="new"
                            disabled={!signedIn}
                            busy={busy}
                            examples={config?.exampleRequests ?? []}
                            onSubmit={submit}
                        />
                    )}
                    <ReportView session={session} disabled={!signedIn} busy={busy} />
                    {session ? (
                        <RequestBox
                            mode="refine"
                            disabled={!signedIn}
                            busy={busy}
                            examples={[]}
                            onSubmit={submit}
                        />
                    ) : null}
                </main>
            </div>
        </div>
    );
}
