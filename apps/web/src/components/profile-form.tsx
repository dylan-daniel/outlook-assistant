import {
    type Profile,
    type ProfileInput,
    profileInputSchema,
    reportLengthSchema,
    toneSchema,
} from "@outlook-assistant/shared";
import { useState } from "react";

interface ProfileFormProps {
    /** The profile being edited; undefined when creating one. */
    profile: Profile | undefined;
    saving: boolean;
    onSave: (input: ProfileInput) => void;
    onCancel: () => void;
}

type FieldErrors = Partial<Record<keyof ProfileInput, string>>;

const BLANK = {
    label: "",
    name: "",
    role: "",
    tone: "professional",
    reportLength: "standard",
    sendersText: "",
    priorities: "",
};

function initialValues(profile: Profile | undefined) {
    if (profile === undefined) {
        return BLANK;
    }
    return {
        label: profile.label,
        name: profile.name,
        role: profile.role,
        tone: profile.tone,
        reportLength: profile.reportLength,
        sendersText: profile.importantSenders.join("\n"),
        priorities: profile.priorities,
    };
}

export function ProfileForm({ profile, saving, onSave, onCancel }: ProfileFormProps) {
    const [values, setValues] = useState(() => initialValues(profile));
    const [errors, setErrors] = useState<FieldErrors>({});

    function set(field: keyof typeof BLANK, value: string) {
        setValues((current) => ({ ...current, [field]: value }));
    }

    function submit() {
        const parsed = profileInputSchema.safeParse({
            label: values.label,
            name: values.name.trim(),
            role: values.role.trim(),
            tone: values.tone,
            reportLength: values.reportLength,
            importantSenders: values.sendersText
                .split("\n")
                .map((line) => line.trim())
                .filter((line) => line !== ""),
            priorities: values.priorities,
        });
        if (parsed.success) {
            setErrors({});
            onSave(parsed.data);
            return;
        }
        const next: FieldErrors = {};
        for (const issue of parsed.error.issues) {
            const field = issue.path[0];
            if (typeof field === "string" && !(field in next)) {
                next[field as keyof ProfileInput] = issue.message;
            }
        }
        setErrors(next);
    }

    return (
        <form
            className="profile-form"
            onSubmit={(event) => {
                event.preventDefault();
                submit();
            }}
        >
            <label>
                <span>Label</span>
                <input
                    value={values.label}
                    onChange={(e) => {
                        set("label", e.target.value);
                    }}
                />
                {errors.label ? <span className="field-error">{errors.label}</span> : null}
            </label>
            <label>
                <span>Name</span>
                <input
                    value={values.name}
                    onChange={(e) => {
                        set("name", e.target.value);
                    }}
                />
                {errors.name ? <span className="field-error">{errors.name}</span> : null}
            </label>
            <label>
                <span>Role</span>
                <input
                    value={values.role}
                    onChange={(e) => {
                        set("role", e.target.value);
                    }}
                />
                {errors.role ? <span className="field-error">{errors.role}</span> : null}
            </label>
            <label>
                <span>Tone</span>
                <select
                    value={values.tone}
                    onChange={(e) => {
                        set("tone", e.target.value);
                    }}
                >
                    {toneSchema.options.map((tone) => (
                        <option key={tone} value={tone}>
                            {tone}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                <span>Report length</span>
                <select
                    value={values.reportLength}
                    onChange={(e) => {
                        set("reportLength", e.target.value);
                    }}
                >
                    {reportLengthSchema.options.map((length) => (
                        <option key={length} value={length}>
                            {length}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                <span>Important senders (one per line)</span>
                <textarea
                    rows={3}
                    value={values.sendersText}
                    onChange={(e) => {
                        set("sendersText", e.target.value);
                    }}
                />
                {errors.importantSenders ? (
                    <span className="field-error">{errors.importantSenders}</span>
                ) : null}
            </label>
            <label>
                <span>Priorities</span>
                <textarea
                    rows={4}
                    value={values.priorities}
                    onChange={(e) => {
                        set("priorities", e.target.value);
                    }}
                />
                {errors.priorities ? (
                    <span className="field-error">{errors.priorities}</span>
                ) : null}
            </label>
            <div className="row">
                <button type="submit" className="primary" disabled={saving}>
                    {saving ? "Saving..." : "Save"}
                </button>
                <button type="button" className="ghost" onClick={onCancel}>
                    Cancel
                </button>
            </div>
        </form>
    );
}
