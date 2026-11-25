import { stores } from "./stores.ts";
import type { LhMessage } from "../core/native-messages.ts";
import type { QuestionAnswerData } from "../core/question-core.ts";

export type ReviewItemSource = "practice" | "quiz" | "deck";

export interface ReviewQueueItem {
	id: string;
	source: ReviewItemSource;
	prompt: string;
	hint?: string;
	severity: "urgent" | "fuzzy";
	chatId: string;
	chatTitle: string;
	courseId?: string;
	updatedAt: string;
}

export interface ReviewQueueResult {
	items: ReviewQueueItem[];
	total: number;
	urgentCount: number;
	courseId: string | null;
}

export interface ReviewChatSnapshot {
	id: string;
	title: string;
	courseId?: string;
	updatedAt: string;
	messages: readonly LhMessage[];
}

const DECK_SUMMARY_PREFIX = "[[LH_REVIEW_SUMMARY:";
const DECK_SUMMARY_SUFFIX = "]]";

function clip(text: string, max = 140): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function messagePlainText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((b) => (b && typeof b === "object" && (b as { type?: unknown }).type === "text" ? String((b as { text?: unknown }).text ?? "") : ""))
		.filter(Boolean)
		.join("\n");
}

/**
 * Pure aggregator: extract review-worthy misses/retests from chat records.
 * Covers three real sources:
 * 1. Practice `conclude` calls with `retest: true`, `surrendered`, `solvedWithHints`, or a `missClass`.
 * 2. Graded `quiz` / `probe` tool results with `correct === false` or `dontKnow === true`.
 * 3. Completed `review_deck` sweeps with cards rated `forgot` or `fuzzy`.
 */
export function collectReviewItemsFromChats(
	chats: readonly ReviewChatSnapshot[],
	opts?: { courseId?: string | null; limit?: number },
): ReviewQueueResult {
	const filterCourseId = opts?.courseId?.trim() || null;
	const limit = opts?.limit ?? 40;
	const items: ReviewQueueItem[] = [];
	const seen = new Set<string>();

	const push = (item: ReviewQueueItem) => {
		const key = `${item.chatId}:${item.source}:${item.prompt.toLowerCase()}`;
		if (seen.has(key)) return;
		seen.add(key);
		items.push(item);
	};

	const sorted = [...chats].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

	for (const chat of sorted) {
		if (filterCourseId && chat.courseId !== filterCourseId) continue;

		// Track latest problem statement inside this chat so conclude records carry its prompt.
		let lastProblemStatement = "";

		for (let mi = 0; mi < chat.messages.length; mi++) {
			const msg = chat.messages[mi];
			if (!msg) continue;

			if (msg.role === "assistant" && Array.isArray(msg.content)) {
				for (const block of msg.content) {
					if (!block || typeof block !== "object" || block.type !== "toolCall") continue;
					const args = (block.arguments && typeof block.arguments === "object" ? block.arguments : {}) as Record<string, unknown>;
					if (block.name === "problem" && typeof args.statement === "string") {
						lastProblemStatement = args.statement;
					} else if (block.name === "conclude") {
						const outcome = typeof args.outcome === "string" ? args.outcome : "";
						const retest = args.retest === true;
						const missClass = typeof args.missClass === "string" ? args.missClass : null;
						const verdict = typeof args.verdict === "string" ? args.verdict : "";
						if (retest || outcome === "surrendered" || outcome === "solvedWithHints" || missClass) {
							const prompt = clip(lastProblemStatement || verdict || chat.title);
							if (prompt) {
								push({
									id: `p-${chat.id}-${block.id}`,
									source: "practice",
									prompt,
									...(verdict ? { hint: clip(verdict, 120) } : missClass ? { hint: missClass } : {}),
									severity: outcome === "surrendered" || retest ? "urgent" : "fuzzy",
									chatId: chat.id,
									chatTitle: chat.title,
									...(chat.courseId ? { courseId: chat.courseId } : {}),
									updatedAt: chat.updatedAt,
								});
							}
						}
					}
				}
			} else if (msg.role === "toolResult" && (msg.toolName === "quiz" || msg.toolName === "probe")) {
				const details = msg.details as Partial<QuestionAnswerData> | null | undefined;
				if (!details || details.dismissed) continue;
				if (details.correct === false || details.dontKnow === true) {
					const prompt = clip(details.questionText || chat.title);
					if (prompt) {
						push({
							id: `q-${chat.id}-${msg.toolCallId}`,
							source: "quiz",
							prompt,
							...(details.explanation ? { hint: clip(details.explanation, 120) } : {}),
							severity: details.dontKnow ? "urgent" : "fuzzy",
							chatId: chat.id,
							chatTitle: chat.title,
							...(chat.courseId ? { courseId: chat.courseId } : {}),
							updatedAt: chat.updatedAt,
						});
					}
				}
			} else if (msg.role === "user") {
				const text = messagePlainText(msg.content);
				const start = text.lastIndexOf(DECK_SUMMARY_PREFIX);
				if (start === -1) continue;
				const end = text.indexOf(DECK_SUMMARY_SUFFIX, start + DECK_SUMMARY_PREFIX.length);
				if (end === -1) continue;
				try {
					const parsed = JSON.parse(text.slice(start + DECK_SUMMARY_PREFIX.length, end)) as {
						results?: Array<{ id?: string; front?: string; back?: string; mistakeHint?: string; rating?: string }>;
					};
					for (const r of parsed.results ?? []) {
						if (r.rating !== "forgot" && r.rating !== "fuzzy") continue;
						if (typeof r.front !== "string" || !r.front.trim()) continue;
						push({
							id: `d-${chat.id}-${mi}-${r.id ?? r.front.slice(0, 12)}`,
							source: "deck",
							prompt: clip(r.front),
							...(r.mistakeHint ? { hint: clip(r.mistakeHint, 120) } : r.back ? { hint: clip(r.back, 120) } : {}),
							severity: r.rating === "forgot" ? "urgent" : "fuzzy",
							chatId: chat.id,
							chatTitle: chat.title,
							...(chat.courseId ? { courseId: chat.courseId } : {}),
							updatedAt: chat.updatedAt,
						});
					}
				} catch {
					/* ignore malformed marker */
				}
			}
		}
	}

	// Put urgent items first while keeping recency order inside each tier.
	items.sort((a, b) => {
		if (a.severity !== b.severity) return a.severity === "urgent" ? -1 : 1;
		return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
	});

	const sliced = items.slice(0, limit);
	return {
		items: sliced,
		total: items.length,
		urgentCount: items.filter((i) => i.severity === "urgent").length,
		courseId: filterCourseId,
	};
}

export function listReviewItems(opts?: { courseId?: string | null; limit?: number }): ReviewQueueResult {
	const summaries = stores.chatStore.listChats();
	const snapshots: ReviewChatSnapshot[] = [];
	for (const s of summaries) {
		if (opts?.courseId && s.courseId !== opts.courseId) continue;
		const full = stores.chatStore.getChat(s.id);
		if (!full || full.messages.length === 0) continue;
		snapshots.push({
			id: full.id,
			title: full.title,
			courseId: full.courseId,
			updatedAt: full.updatedAt,
			messages: full.messages,
		});
	}
	return collectReviewItemsFromChats(snapshots, opts);
}
