import type { Profile, ProfileInput } from "@outlook-assistant/shared";
import { useEffect, useRef, useState } from "react";

import { ProfileForm } from "./profile-form.js";

interface ProfileSidebarProps {
    profiles: Profile[];
    activeId: string | undefined;
    saving: boolean;
    onActivate: (id: string) => void;
    onSave: (id: string | undefined, input: ProfileInput) => Promise<boolean>;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
}

/** `null` is the form for a new profile; a profile is the one being edited. */
type Editing = Profile | null | undefined;

interface MenuState {
    id: string;
    right: number;
    top: number;
}

/** Approximate rendered height of the three-item menu, used to flip it upward. */
const MENU_HEIGHT = 124;

export function ProfileSidebar({
    profiles,
    activeId,
    saving,
    onActivate,
    onSave,
    onDuplicate,
    onDelete,
}: ProfileSidebarProps) {
    const [editing, setEditing] = useState<Editing>(undefined);
    const [menu, setMenu] = useState<MenuState | undefined>(undefined);
    const buttons = useRef(new Map<string, HTMLButtonElement>());

    useEffect(() => {
        if (menu === undefined) {
            return;
        }
        const close = () => {
            setMenu(undefined);
        };
        const onMouseDown = (event: MouseEvent) => {
            if (!(event.target instanceof Element) || event.target.closest(".menu") === null) {
                close();
            }
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                buttons.current.get(menu.id)?.focus();
                close();
            }
        };
        document.addEventListener("mousedown", onMouseDown);
        document.addEventListener("keydown", onKey);
        window.addEventListener("resize", close);
        return () => {
            document.removeEventListener("mousedown", onMouseDown);
            document.removeEventListener("keydown", onKey);
            window.removeEventListener("resize", close);
        };
    }, [menu]);

    function openMenu(id: string, button: HTMLButtonElement) {
        if (menu?.id === id) {
            setMenu(undefined);
            return;
        }
        const rect = button.getBoundingClientRect();
        const up = rect.bottom + MENU_HEIGHT + 8 > window.innerHeight;
        setMenu({
            id,
            right: window.innerWidth - rect.right,
            top: up ? rect.top - MENU_HEIGHT - 4 : rect.bottom + 4,
        });
    }

    const menuProfile = profiles.find((profile) => profile.id === menu?.id);

    if (editing !== undefined) {
        return (
            <>
                <div className="sidebar-head">
                    <h2>{editing === null ? "New profile" : "Edit profile"}</h2>
                </div>
                <ProfileForm
                    key={editing?.id ?? "new"}
                    profile={editing ?? undefined}
                    saving={saving}
                    onSave={(input) => {
                        void onSave(editing?.id, input).then((saved) => {
                            if (saved) {
                                setEditing(undefined);
                            }
                        });
                    }}
                    onCancel={() => {
                        setEditing(undefined);
                    }}
                />
            </>
        );
    }

    return (
        <>
            <div className="sidebar-head">
                <h2>Profiles</h2>
                <button
                    type="button"
                    className="ghost small"
                    onClick={() => {
                        setEditing(null);
                    }}
                >
                    + New
                </button>
            </div>
            <ul className="profile-list">
                {profiles.map((profile) => {
                    const active = profile.id === activeId;
                    return (
                        <li key={profile.id} className={active ? "active" : ""}>
                            <button
                                type="button"
                                className="profile-main"
                                aria-pressed={active}
                                onClick={() => {
                                    onActivate(profile.id);
                                }}
                            >
                                <span className="profile-label">
                                    {active ? (
                                        <span className="active-dot" aria-hidden="true" />
                                    ) : null}
                                    {profile.label}
                                </span>
                                <span className="muted profile-role">{profile.role}</span>
                                <span className="pills">
                                    <span className="pill">{profile.tone}</span>
                                    <span className="pill">{profile.reportLength}</span>
                                </span>
                            </button>
                            <button
                                type="button"
                                className="profile-more"
                                aria-label={`Actions for ${profile.label}`}
                                aria-haspopup="menu"
                                aria-expanded={menu?.id === profile.id}
                                ref={(node) => {
                                    if (node === null) {
                                        buttons.current.delete(profile.id);
                                    } else {
                                        buttons.current.set(profile.id, node);
                                    }
                                }}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    openMenu(profile.id, event.currentTarget);
                                }}
                            >
                                ⋯
                            </button>
                        </li>
                    );
                })}
            </ul>
            {menu !== undefined && menuProfile !== undefined ? (
                <div className="menu" role="menu" style={{ right: menu.right, top: menu.top }}>
                    <button
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => {
                            setMenu(undefined);
                            setEditing(menuProfile);
                        }}
                    >
                        Edit
                    </button>
                    <button
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => {
                            setMenu(undefined);
                            onDuplicate(menuProfile.id);
                        }}
                    >
                        Duplicate
                    </button>
                    <button
                        type="button"
                        role="menuitem"
                        className="menu-item danger"
                        disabled={profiles.length === 1}
                        title={
                            profiles.length === 1 ? "You can't delete your only profile" : undefined
                        }
                        onClick={() => {
                            setMenu(undefined);
                            if (
                                window.confirm(
                                    `Delete profile '${menuProfile.label}'? Chats made with it are kept.`,
                                )
                            ) {
                                onDelete(menuProfile.id);
                            }
                        }}
                    >
                        Delete
                    </button>
                </div>
            ) : null}
            <p className="muted tiny sidebar-note">
                New chats use the active profile. Existing chats keep the profile they started with.
            </p>
        </>
    );
}
