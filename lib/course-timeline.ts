/**
 * Course-type segments over one session's transcript (owner 2026-11-29).
 *
 * A session may change lesson kind mid-way, and the timeline has to know exactly
 * which messages belong to which kind so it can draw the boundary and render the
 * current kind's workbench after the last message of the current segment.
 *
 * Why a pure module: the mapping "recorded change → message index" is the part that
 * silently goes wrong (off-by-one, a boundary pointing at a deleted message, a switch
 * made before the first message), and it must be testable without a DOM.
 *
 * Boundary semantics: `atMessageId` is the LAST message that existed when the switch
 * happened, so the new kind starts AFTER it. A null anchor means the switch happened
 * before any message — the new kind starts at index 0.
 *
 * When an anchor cannot be resolved (its message was trimmed or compacted away) the
 * switch is DROPPED and the transcript is labelled with the current kind. We cannot
 * know which messages came before that switch, and guessing "the old kind" would be a
 * fabricated boundary. One honest segment beats two wrong ones.
 */
import type { CourseType } from "@/src/core/courses";
import type { CourseTypeChange } from "@/src/core/contracts";

export interface CourseSegment {
	/** The lesson kind for this stretch of the transcript; null reads as teach. */
	kind: CourseType | null;
	/** First message index belonging to this segment (inclusive). */
	from: number;
	/** Last message index (exclusive). */
	to: number;
	/** The switch that OPENED this segment (absent for the opening segment). */
	change?: CourseTypeChange;
}

/** Split a transcript into lesson-kind segments. Pure; the message array is never
 *  mutated and unknown anchors are ignored instead of throwing. */
export function courseSegments(
	messages: readonly { id: string }[],
	changes: readonly CourseTypeChange[] | undefined,
	currentKind: CourseType | null | undefined,
): CourseSegment[] {
	const total = messages.length;
	const indexOf = new Map<string, number>();
	messages.forEach((m, i) => indexOf.set(m.id, i));

	// Resolve every change to a start index, dropping ones we cannot place.
	const resolved: Array<{ start: number; change: CourseTypeChange }> = [];
	for (const change of changes ?? []) {
		if (!change.atMessageId) {
			resolved.push({ start: 0, change });
			continue;
		}
		const anchor = indexOf.get(change.atMessageId);
		if (anchor === undefined) continue; // message trimmed/compacted away
		resolved.push({ start: anchor + 1, change });
	}
	resolved.sort((a, b) => a.start - b.start || a.change.at.localeCompare(b.change.at));

	const segments: CourseSegment[] = [];
	const openingKind = resolved.length > 0 ? resolved[0]!.change.from : (currentKind ?? null);
	let cursor = 0;
	if (total > 0 || resolved.length === 0) {
		segments.push({ kind: openingKind, from: 0, to: resolved.length > 0 ? resolved[0]!.start : total });
	}
	for (let i = 0; i < resolved.length; i++) {
		const entry = resolved[i]!;
		const next = resolved[i + 1]?.start ?? total;
		// A zero-length middle segment (two switches at the same message) is kept only
		// when it is the last one — the timeline still needs its label.
		if (entry.start > next) continue;
		segments.push({ kind: entry.change.to, from: entry.start, to: next, change: entry.change });
	}
	return segments;
}

/** The segment the learner is currently working in (the last one). */
export function currentCourseSegment(segments: readonly CourseSegment[]): CourseSegment | null {
	return segments.length > 0 ? segments[segments.length - 1]! : null;
}
