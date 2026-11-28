/**
 * Owner rule 2026-11-28: a session that belongs to no course always shows a
 * forced "未归类" prefix in front of its name.
 *
 * The prefix is DERIVED AT RENDER TIME, never stored — so renaming a session can
 * edit its own title but can never remove the prefix. Move the session into a
 * course (`PATCH /api/chats/:id` with `{ courseId }`, the rail's "移动到课程")
 * and the prefix disappears on its own, because the rule is "no course → mark",
 * not "title starts with a word".
 */
export const UNATTRIBUTED_PREFIX = "未归类 · ";
export const UNATTRIBUTED_PREFIX_EN = "Unfiled · ";

export function unattributedPrefix(zh: boolean): string {
	return zh ? UNATTRIBUTED_PREFIX : UNATTRIBUTED_PREFIX_EN;
}

/** True when a session has no course membership at all. */
export function isUnattributed(chat: { courseId?: string | null }): boolean {
	return !chat.courseId;
}

/**
 * Display title for a session row: `courseId` present -> the stored title,
 * absent -> the stored title behind the forced prefix. A title the user typed
 * themselves is never prefixed twice, and the stored value is left untouched.
 */
export function sessionDisplayTitle(
	chat: { title: string; courseId?: string | null },
	zh = true,
): string {
	const base = chat.title?.trim() || (zh ? "未命名会话" : "Untitled session");
	if (!isUnattributed(chat)) return base;
	const prefix = unattributedPrefix(zh);
	return base.startsWith(prefix) ? base : `${prefix}${base}`;
}

/**
 * Dispatched on `window` when a session's course membership changes (the rail's
 * "移动到课程"). Surfaces that snapshot the session list — the organize/review
 * material trees — listen and refetch, because a snapshot taken before the move
 * keeps showing the old 未归类 mark.
 */
export const SESSION_MEMBERSHIP_EVENT = "lh:session-membership-changed";