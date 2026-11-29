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
