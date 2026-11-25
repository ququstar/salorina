import type { FeynmanDockInput, FeynmanKeyPoint } from "@/components/feynman-dock";

export interface TeachBackMessageLike {
	role?: string;
	content?: unknown;
}

export interface ActiveTeachBack {
	toolCallId: string;
	input: FeynmanDockInput;
	/** True once the learner has sent at least one message after `start` (unlocks keyPoints). */
	hasRetell: boolean;
}

interface RawTeachBackArgs {
	topic?: unknown;
	phase?: unknown;
	keyPoints?: unknown;
	followUps?: unknown;
}

function normalizeKeyPoints(raw: unknown): FeynmanKeyPoint[] {
	if (!Array.isArray(raw)) return [];
	const out: FeynmanKeyPoint[] = [];
	for (let i = 0; i < raw.length; i++) {
		const item = raw[i];
		if (!item || typeof item !== "object") continue;
		const rec = item as { label?: unknown; status?: unknown; note?: unknown };
		if (typeof rec.label !== "string" || !rec.label.trim()) continue;
		const status =
			rec.status === "covered" || rec.status === "missed" || rec.status === "confused" || rec.status === "pending"
				? rec.status
				: "pending";
		const note = typeof rec.note === "string" && rec.note.trim() ? rec.note.trim() : undefined;
		out.push({ id: `${i}:${rec.label}`, label: rec.label.trim(), status, ...(note ? { note } : {}) });
	}
	return out;
}

function normalizeFollowUps(raw: unknown): string[] {
	if (!Array.isArray(raw)) return [];
	return raw.filter((q): q is string => typeof q === "string" && q.trim().length > 0).map((q) => q.trim());
}

/**
 * Derive the currently active `teach_back` session from native messages.
 *
 * Contract 4 (SaltLAMP):
 * - ONE tool (`teach_back`), three phases (`start` | `update` | `end`).
 * - Renders from tool CALL arguments only, never from result text.
 * - `end` closes the dock (returns null).
 * - If an `update` omits `keyPoints`, retains the committed list from `start`.
 */
export function activeTeachBackOf(messages: readonly TeachBackMessageLike[]): ActiveTeachBack | null {
	let active = null as ActiveTeachBack | null;

	for (const msg of messages) {
		if (msg.role === "user") {
			if (active) active = { ...active, hasRetell: true };
			continue;
		}
		if (msg.role !== "assistant" || !Array.isArray(msg.content)) continue;
		for (const block of msg.content) {
			if (!block || typeof block !== "object") continue;
			const rec = block as { type?: unknown; id?: unknown; name?: unknown; arguments?: unknown };
			if (rec.type !== "toolCall" || rec.name !== "teach_back" || typeof rec.id !== "string") continue;
			const args = (rec.arguments && typeof rec.arguments === "object" ? rec.arguments : {}) as RawTeachBackArgs;
			const phase = args.phase === "start" || args.phase === "update" || args.phase === "end" ? args.phase : null;
			if (!phase) continue;

			if (phase === "end") {
				active = null;
				continue;
			}

			const topic = typeof args.topic === "string" && args.topic.trim()
				? args.topic.trim()
				: active?.input.topic ?? "";
			if (!topic) continue;

			const parsedPoints = normalizeKeyPoints(args.keyPoints);
			const keyPoints = parsedPoints.length > 0 ? parsedPoints : active?.input.keyPoints ?? [];
			const followUps = normalizeFollowUps(args.followUps);

			active = {
				toolCallId: rec.id,
				hasRetell: phase === "update",
				input: {
					topic,
					phase,
					keyPoints,
					followUps,
				},
			};
		}
	}

	return active;
}
