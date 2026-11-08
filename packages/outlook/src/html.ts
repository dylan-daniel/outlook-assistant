const NAMED_ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "-",
    mdash: "-",
    hellip: "...",
    rsquo: "'",
    lsquo: "'",
    rdquo: '"',
    ldquo: '"',
};

function decodeEntities(value: string): string {
    return value.replaceAll(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
        if (entity.startsWith("#")) {
            const hex = entity[1] === "x" || entity[1] === "X";
            const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
            return Number.isFinite(code) && code > 0 && code <= 0x10ffff
                ? String.fromCodePoint(code)
                : match;
        }
        return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    });
}

/** Converts an HTML message body to readable plain text (no HTML tags, collapsed whitespace). */
export function htmlToText(html: string): string {
    const text = html
        .replaceAll(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, "")
        .replaceAll(/<!--[\s\S]*?-->/g, "")
        .replaceAll(/<br\s*\/?>/gi, "\n")
        .replaceAll(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, "\n")
        .replaceAll(/<li\b[^>]*>/gi, "- ")
        .replaceAll(/<\/t[dh]>/gi, " ")
        .replaceAll(/<[^>]+>/g, "");
    return decodeEntities(text)
        .replaceAll("\u00a0", " ")
        .replaceAll(/[^\S\n]+/g, " ")
        .replaceAll(/ ?\n ?/g, "\n")
        .replaceAll(/\n{3,}/g, "\n\n")
        .trim();
}
