/**
 * Remember which lesson kind a chat ran under, so a switch can be announced to the
 * model exactly once (owner 2026-11-29: "切换课型的提示其实只要一句『已经切换到xx课』
 * 这种类似的不就好了 … 用不了的工具定义也进不到上下文啊").
 *
 * Why in-process memory and not a stored field: the record already carries the
 * CURRENT kind, the tool list is rebuilt per turn from it, and a disabled tool's
 * definition never reaches the model — so the only missing piece is "was it different
 * last time?". A Map is enough for a single-user desktop app; after a restart the first
 * turn simply re-establishes the baseline and no note is emitted (nothing to compare).
 */
import type { CourseType } from "../core/courses.ts";
import type { CourseTypeChange } from "../core/contracts.ts";
import { courseSegments } from "../../lib/course-timeline.ts";

const lastKindByChat = new Map<string, CourseType | undefined>();

/** Returns the PREVIOUS kind when this turn's kind differs from the last one seen,
 *  otherwise undefined. Always records the current kind. */
export function courseSwitchFrom(chatId: string, current?: CourseType): CourseType | undefined {
	const seen = lastKindByChat.get(chatId);
	lastKindByChat.set(chatId, current);
	if (!seen || !current || seen === current) return undefined;
	return seen;
}

/** Test seam: forget every chat (keeps suites independent). */
export function forgetCourseSwitchState(): void {
	lastKindByChat.clear();
}
/**
 * Is this message part of an EARLIER lesson kind than the one the session is in now?
 *
 * Owner 2026-11-29, the stale-question edge: after a switch, an unanswered question card
 * from the previous kind stays visible in history (the transcript keeps everything), but
 * its tool is trimmed — answering it would submit to a move the current teacher does not
 * have. The card must not look live.
 *
 * Returns false when the session never switched (no recorded changes) so old records and
 * single-kind sessions keep today's behaviour exactly.
 */
export function isFromEarlierLesson(
	messageId: string | undefined,
	messages: readonly { id: string }[],
	changes: readonly CourseTypeChange[] | undefined,
): boolean {
	if (!messageId || !changes || changes.length === 0) return false;
	const segments = courseSegments(messages, changes, undefined);
	const index = messages.findIndex((m) => m.id === messageId);
	if (index < 0) return false;
	const last = segments.at(-1);
	if (!last) return false;
	return index < last.from;
}