/**
 * Fence usage counting (salt fork, 2026-11-28).
 *
 * The question this answers is not "is the code correct" but "which tool does
 * the model actually reach for". Without a count, every doctrine change is a
 * guess: the chart fence could be carrying the whole product, or the model
 * could be quietly writing HTML demos for static pictures and nobody would
 * know. So the assistant's text is scanned for fenced blocks and tallied —
 * derived on demand from the stored transcripts, never written back.
 *
 * What it deliberately does NOT count: whether a spec was valid. That happens
 * client-side in the renderers (they are plugin code, not importable here), so
 * a separate signal would have to be invented; better to show the usage split
 * honestly than to imply a rejection rate we did not measure.
 */

/** Languages the product deliberately supports, in the order the router lists them. */
export const FENCE_LANGUAGES = ["mermaid", "chart", "geometry", "surface3d", "html", "code"] as const;
export type FenceLanguage = (typeof FENCE_LANGUAGES)[number];

export type FenceCounts = Partial<Record<FenceLanguage, number>>;

/**
 * Tally the OPENING fences in one markdown document.
 *
 * A line that starts a fence is ``` or ~~~ optionally followed by an info
 * string; the same delimiter closes it. Only openings count, so one block is
 * one use. An info string with a language we do not know is ignored on
 * purpose — the point is to see the supported tools being chosen.
 */
export function countFences(text: string): FenceCounts {
	const counts: FenceCounts = {};
	let inside = false;
	let marker = "";
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
		if (!match) continue;
		const fence = match[1]!;
		if (!inside) {
			inside = true;
			marker = fence[0]!;
			const language = match[2]!.toLowerCase();
			const known = FENCE_LANGUAGES.find((candidate) => candidate === language);
			if (known) counts[known] = (counts[known] ?? 0) + 1;
			continue;
		}
		// A closing fence must use the same character and be at least as long.
		if (fence[0] === marker) inside = false;
	}
	return counts;
}

export function addCounts(into: FenceCounts, more: FenceCounts): FenceCounts {
	for (const [language, count] of Object.entries(more) as Array<[FenceLanguage, number]>) {
		into[language] = (into[language] ?? 0) + count;
	}
	return into;
}

/** Text of one message whatever shape it arrived in (native parts or a string). */
export function messageTextForCounts(message: unknown): string {
	const content = (message as { content?: unknown } | null)?.content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((part) => {
			const record = part as { type?: string; text?: string } | null;
			return record?.type === "text" && typeof record.text === "string" ? record.text : "";
		})
		.filter(Boolean)
		.join("\n");
}

export interface SessionFenceUsage {
	counts: FenceCounts;
	messages: number;
}

/** Tally one whole transcript (assistant turns only — the teacher's own output). */
export function countSession(messages: readonly unknown[]): SessionFenceUsage {
	const counts: FenceCounts = {};
	let seen = 0;
	for (const message of messages) {
		if ((message as { role?: string } | null)?.role !== "assistant") continue;
		const text = messageTextForCounts(message);
		if (!text) continue;
		seen += 1;
		addCounts(counts, countFences(text));
	}
	return { counts, messages: seen };
}
