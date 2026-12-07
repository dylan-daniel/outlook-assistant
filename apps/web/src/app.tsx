import type {
    AuthStatus,
    ConfigResponse,
    Profile,
    ProfileInput,
    Session,
    SessionSummary,
} from "@outlook-assistant/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, isAbort, messageOf } from "./api.js";
import { ChatSidebar } from "./components/chat-sidebar.js";
import { ChatView } from "./components/chat-view.js";
import { LoginPanel } from "./components/login-panel.js";
import { ProfileSidebar } from "./components/profile-sidebar.js";
import { TopBar } from "./components/top-bar.js";

type Panel = "chats" | "profiles";

export function App() {
    const [config, setConfig] = useState<ConfigResponse>();
    const [auth, setAuth] = useState<AuthStatus>();
    const [loginPending, setLoginPending] = useState(false);
    const [profiles, setProfiles] = useState<Profile[]>([]);
    const [activeProfileId, setActiveProfileId] = useState<string>();
    const [savingProfile, setSavingProfile] = useState(false);
    const [sessions, setSessions] = useState<SessionSummary[]>([]);
    const [session, setSession] = useState<Session>();
    const [pendingText, setPendingText] = useState<string>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();
    const [submitError, setSubmitError] = useState<string>();
    const [panel, setPanel] = useState<Panel>();

    const signedIn = auth?.state === "signed_in";
    const loginAbort = useRef<AbortController>(undefined);
    const view = useRef(0);

    const refreshProfiles = useCallback(async () => {
        try {
            const next = await api.profiles();
            setProfiles(next.profiles);
            setActiveProfileId(next.activeId);
        } catch (caught) {
            setError(messageOf(caught));
        }
    }, []);

    const refreshSessions = useCallback(async () => {
        try {
            setSessions(await api.sessions());
        } catch (caught) {
            setError(messageOf(caught));
        }
    }, []);

    useEffect(() => {
        async function load() {
            const [configResult, authResult, profilesResult] = await Promise.allSettled([
                api.config(),
                api.authStatus(),
                api.profiles(),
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
            if (profilesResult.status === "fulfilled") {
                setProfiles(profilesResult.value.profiles);
                setActiveProfileId(profilesResult.value.activeId);
            } else {
                setError(messageOf(profilesResult.reason));
            }
        }
        void load();
        return () => {
            loginAbort.current?.abort();
        };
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
            setSession(undefined);
            setSessions([]);
        } catch (caught) {
            setError(messageOf(caught));
        }
    }

    async function saveProfile(id: string | undefined, input: ProfileInput): Promise<boolean> {
        setError(undefined);
        setSavingProfile(true);
        try {
            await (id === undefined ? api.createProfile(input) : api.updateProfile(id, input));
            await refreshProfiles();
            return true;
        } catch (caught) {
            setError(messageOf(caught));
            return false;
        } finally {
            setSavingProfile(false);
        }
    }

    async function changeProfiles(action: () => Promise<unknown>) {
        setError(undefined);
        try {
            await action();
        } catch (caught) {
            setError(messageOf(caught));
        }
        await refreshProfiles();
    }

    async function submit(text: string): Promise<boolean> {
        setError(undefined);
        setSubmitError(undefined);
        setBusy(true);
        setPendingText(text);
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
            setSubmitError(messageOf(caught));
            return false;
        } finally {
            setPendingText(undefined);
            setBusy(false);
        }
    }

    async function openSession(id: string) {
        setError(undefined);
        setSubmitError(undefined);
        setPanel(undefined);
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

    function newChat() {
        view.current += 1;
        setSession(undefined);
        setSubmitError(undefined);
        setPanel(undefined);
    }

    async function removeSession(id: string) {
        setError(undefined);
        try {
            await api.deleteSession(id);
            if (session?.id === id) {
                newChat();
            }
            await refreshSessions();
        } catch (caught) {
            setError(messageOf(caught));
        }
    }

    const activeProfile = profiles.find((profile) => profile.id === activeProfileId);

    return (
        <div className="app">
            <TopBar
                auth={auth}
                onLogout={() => void logout()}
                onTogglePanel={(next) => {
                    setPanel((current) => (current === next ? undefined : next));
                }}
            />

            {error ? (
                <div className="banner" role="alert">
                    <span>{error}</span>
                    <button
                        type="button"
                        className="ghost icon-button"
                        aria-label="Dismiss"
                        onClick={() => {
                            setError(undefined);
                        }}
                    >
                        ×
                    </button>
                </div>
            ) : null}

            <div className="columns">
                {panel === undefined ? null : (
                    <button
                        type="button"
                        className="backdrop"
                        aria-label="Close panel"
                        onClick={() => {
                            setPanel(undefined);
                        }}
                    />
                )}
                <aside className={`sidebar sidebar-left${panel === "chats" ? " open" : ""}`}>
                    <ChatSidebar
                        sessions={sessions}
                        activeId={session?.id}
                        onNew={newChat}
                        onOpen={(id) => void openSession(id)}
                        onDelete={(id) => void removeSession(id)}
                    />
                </aside>

                <main className="main">
                    {signedIn ? (
                        <ChatView
                            key={session?.id ?? "new"}
                            session={session}
                            activeProfileLabel={activeProfile?.label}
                            pendingText={pendingText}
                            busy={busy}
                            error={submitError}
                            examples={config?.exampleRequests ?? []}
                            onSubmit={submit}
                        />
                    ) : (
                        <div className="login-wrap">
                            <LoginPanel
                                auth={auth}
                                pending={loginPending}
                                onLogin={() => void login()}
                                onCancel={cancelLogin}
                            />
                        </div>
                    )}
                </main>

                <aside className={`sidebar sidebar-right${panel === "profiles" ? " open" : ""}`}>
                    <ProfileSidebar
                        profiles={profiles}
                        activeId={activeProfileId}
                        saving={savingProfile}
                        onActivate={(id) => {
                            setActiveProfileId(id);
                            void changeProfiles(() => api.setActiveProfile(id));
                        }}
                        onSave={saveProfile}
                        onDuplicate={(id) => void changeProfiles(() => api.duplicateProfile(id))}
                        onDelete={(id) => void changeProfiles(() => api.deleteProfile(id))}
                    />
                </aside>
            </div>
        </div>
    );
}
