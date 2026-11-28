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
 * Spec validation for chart, geometry, and surface3d lives in
 * src/server/fence-lint.ts (server-side, reusing the pure plugin spec parsers)
 * so this core module stays dependency-free while still sharing one fence
 * extractor.
 */

/** Languages the product deliberately supports, in the order the router lists them. */
export const FENCE_LANGUAGES = ["mermaid", "chart", "geometry", "surface3d", "html", "code"] as const;
export type FenceLanguage = (typeof FENCE_LANGUAGES)[number];

export type FenceCounts = Partial<Record<FenceLanguage, number>>;

export interface ExtractedFence {
	language: FenceLanguage;
	body: string;
}

/**
 * Extract the known fenced blocks from one markdown document.
 *
 * A line that starts a fence is ``` or ~~~ optionally followed by an info
 * string; the same delimiter closes it. Only known FENCE_LANGUAGES are
 * returned, in document order.
 */
export function extractFences(text: string): ExtractedFence[] {
	const blocks: ExtractedFence[] = [];
	let inside = false;
	let marker = "";
	let currentLanguage: FenceLanguage | undefined;
	let bodyLines: string[] = [];

	const flush = () => {
		if (currentLanguage) {
			blocks.push({ language: currentLanguage, body: bodyLines.join("\n") });
		}
		currentLanguage = undefined;
		bodyLines = [];
	};

	for (const line of text.split(/\r?\n/)) {
		const match = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
		if (match) {
			const fence = match[1]!;
			if (!inside) {
				inside = true;
				marker = fence[0]!;
				const language = match[2]!.toLowerCase();
				currentLanguage = FENCE_LANGUAGES.find((candidate) => candidate === language);
				bodyLines = [];
				continue;
			}
			// A closing fence must use the same character.
			if (fence[0] === marker) {
				flush();
				inside = false;
				continue;
			}
		}
		if (inside && currentLanguage) {
			bodyLines.push(line);
		}
	}
	if (inside) flush();
	return blocks;
}

/**
 * Tally the OPENING fences in one markdown document.
 */
export function countFences(text: string): FenceCounts {
	const counts: FenceCounts = {};
	for (const block of extractFences(text)) {
		counts[block.language] = (counts[block.language] ?? 0) + 1;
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
