import {
    type Profile,
    profileSchema,
    reportLengthSchema,
    toneSchema,
} from "@outlook-assistant/shared";
import { useState } from "react";

interface ProfilePanelProps {
    profile: Profile;
    saving: boolean;
    onSave: (profile: Profile) => void;
    onReset: () => void;
}

export function ProfilePanel({ profile, saving, onSave, onReset }: ProfilePanelProps) {
    const [name, setName] = useState(profile.name);
    const [role, setRole] = useState(profile.role);
    const [tone, setTone] = useState(profile.tone);
    const [reportLength, setReportLength] = useState(profile.reportLength);
    const [senders, setSenders] = useState(profile.importantSenders.join("\n"));
    const [priorities, setPriorities] = useState(profile.priorities);
    const [problem, setProblem] = useState<string>();

    function submit(event: React.SyntheticEvent) {
        event.preventDefault();
        const parsed = profileSchema.safeParse({
            name: name.trim(),
            role: role.trim(),
            tone,
            reportLength,
            importantSenders: senders
                .split("\n")
                .map((line) => line.trim())
                .filter((line) => line.length > 0),
            priorities: priorities.trim(),
        });
        if (!parsed.success) {
            setProblem("Name and role are required; check the length of each field.");
            return;
        }
        setProblem(undefined);
        onSave(parsed.data);
    }

    return (
        <section className="card">
            <h2>Profile</h2>
            <form onSubmit={submit} className="stack">
                <label>
                    Name
                    <input
                        value={name}
                        onChange={(e) => {
                            setName(e.target.value);
                        }}
                        maxLength={80}
                    />
                </label>
                <label>
                    Role
                    <input
                        value={role}
                        onChange={(e) => {
                            setRole(e.target.value);
                        }}
                        maxLength={160}
                    />
                </label>
                <div className="row">
                    <label>
                        Tone
                        <select
                            value={tone}
                            onChange={(e) => {
                                setTone(toneSchema.parse(e.target.value));
                            }}
                        >
                            {toneSchema.options.map((option) => (
                                <option key={option} value={option}>
                                    {option}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Report length
                        <select
                            value={reportLength}
                            onChange={(e) => {
                                setReportLength(reportLengthSchema.parse(e.target.value));
                            }}
                        >
                            {reportLengthSchema.options.map((option) => (
                                <option key={option} value={option}>
                                    {option}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
                <label>
                    Important senders (one per line)
                    <textarea
                        rows={3}
                        value={senders}
                        onChange={(e) => {
                            setSenders(e.target.value);
                        }}
                    />
                </label>
                <label>
                    Priorities
                    <textarea
                        rows={3}
                        value={priorities}
                        maxLength={1000}
                        onChange={(e) => {
                            setPriorities(e.target.value);
                        }}
                    />
                </label>
                {problem ? <p className="error-text">{problem}</p> : null}
                <div className="row">
                    <button type="submit" disabled={saving}>
                        {saving ? "Saving..." : "Save profile"}
                    </button>
                    <button type="button" className="secondary" disabled={saving} onClick={onReset}>
                        Reset
                    </button>
                </div>
            </form>
        </section>
    );
}
