export type ReviewRating = "solid" | "fuzzy" | "forgot";

export interface ReviewCardItem {
	id: string;
	front: string;
	back: string;
	mistakeHint?: string;
}

export interface ReviewDeckInput {
	title: string;
	cards: readonly ReviewCardItem[];
}

export interface ActiveReviewDeck {
	toolCallId: string;
	input: ReviewDeckInput;
}

export interface ReviewCardResult {
	id: string;
	front: string;
	back: string;
	mistakeHint?: string;
	rating: ReviewRating;
	ms: number;
	note?: string;
}

export interface ReviewDeckSubmission {
	toolCallId: string;
	title: string;
	results: readonly ReviewCardResult[];
}

export interface ReviewDeckMessageLike {
	role?: string;
	content?: unknown;
}

const SUMMARY_PREFIX = "[[LH_REVIEW_SUMMARY:";
const SUMMARY_SUFFIX = "]]";

interface RawReviewCard {
	id?: unknown;
	front?: unknown;
	back?: unknown;
	mistakeHint?: unknown;
}

function normalizeCards(raw: unknown): ReviewCardItem[] {
	if (!Array.isArray(raw)) return [];
	const out: ReviewCardItem[] = [];
	for (let i = 0; i < raw.length; i++) {
		const item = raw[i];
		if (!item || typeof item !== "object") continue;
		const rec = item as RawReviewCard;
		if (typeof rec.front !== "string" || !rec.front.trim()) continue;
		if (typeof rec.back !== "string" || !rec.back.trim()) continue;
		const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `c${i + 1}`;
		const mistakeHint =
			typeof rec.mistakeHint === "string" && rec.mistakeHint.trim() ? rec.mistakeHint.trim() : undefined;
		out.push({
			id,
			front: rec.front.trim(),
			back: rec.back.trim(),
			...(mistakeHint ? { mistakeHint } : {}),
		});
	}
	return out;
}

/**
 * Derive the currently active `review_deck` from native messages (Contract 7).
 * Closes as soon as any subsequent user message lands after the tool call.
 */
export function activeReviewDeckOf(messages: readonly ReviewDeckMessageLike[]): ActiveReviewDeck | null {
	let active = null as ActiveReviewDeck | null;

	for (const msg of messages) {
		if (msg.role === "user") {
			active = null;
			continue;
		}
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const block of msg.content) {
			if (!block || typeof block !== "object") continue;
			const rec = block as { type?: unknown; id?: unknown; name?: unknown; arguments?: unknown };
			if (rec.type !== "toolCall" || rec.name !== "review_deck" || typeof rec.id !== "string") continue;
			const args = (rec.arguments && typeof rec.arguments === "object" ? rec.arguments : {}) as {
				title?: unknown;
				cards?: unknown;
			};
			const cards = normalizeCards(args.cards);
			if (cards.length === 0) continue;
			const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Review deck";
			active = {
				toolCallId: rec.id,
				input: { title, cards },
			};
		}
	}

	return active;
}

/**
 * Encode a completed deck review into a compact, model-readable message
 * carrying an embedded JSON marker so the transcript renders a quiet
 * ReviewSummaryCard instead of raw dump text.
 */
export function formatReviewDeckSubmission(submission: ReviewDeckSubmission): string {
	const solid = submission.results.filter((r) => r.rating === "solid").length;
	const fuzzy = submission.results.filter((r) => r.rating === "fuzzy").length;
	const forgot = submission.results.filter((r) => r.rating === "forgot").length;
	const lines = [
		`Review deck completed: "${submission.title}" (${solid} solid, ${fuzzy} fuzzy, ${forgot} forgot).`,
		...submission.results.map((r) => {
			const sec = (r.ms / 1000).toFixed(1);
			const notePart = r.note ? ` | note: ${r.note}` : "";
			return `- [${r.rating}] ${r.id} (${sec}s): ${r.front}${notePart}`;
		}),
		`${SUMMARY_PREFIX}${JSON.stringify(submission)}${SUMMARY_SUFFIX}`,
	];
	return lines.join("\n");
}

/**
 * Parse a transcript user message back into a ReviewDeckSubmission if it
 * originated from ReviewDock; returns null for normal user messages.
 */
export function parseReviewDeckSubmission(text: string): ReviewDeckSubmission | null {
	const start = text.lastIndexOf(SUMMARY_PREFIX);
	if (start === -1) return null;
	const end = text.indexOf(SUMMARY_SUFFIX, start + SUMMARY_PREFIX.length);
	if (end === -1) return null;
	try {
		const parsed = JSON.parse(text.slice(start + SUMMARY_PREFIX.length, end)) as Partial<ReviewDeckSubmission>;
		if (
			!parsed ||
			typeof parsed.title !== "string" ||
			typeof parsed.toolCallId !== "string" ||
			!Array.isArray(parsed.results)
		) {
			return null;
		}
		return parsed as ReviewDeckSubmission;
	} catch {
		return null;
	}
}
