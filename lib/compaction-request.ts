/**
 * Forced-compaction request, shared by the lesson-kind switch prompt and the slash
 * commands (owner 2026-11-29: "给用户傻瓜式的解释，弹出小窗口问你是否要压缩，并留出正经
 * harness 的斜杠指令").
 *
 * Why a queue instead of a dedicated endpoint: compaction needs the request's own engine
 * (provider/model, projection), so it rides the NEXT turn instead of a second POST. The
 * flag is one-shot — consumed when the body is built, so a later send is never silently
 * compacted again.
 *
 * `switch` and `force` differ only in the summarizer's口径: a switch also tells the
 * summarizer which two lesson kinds met, so it can demote the old kind's moves.
 */

export type CompactionRequest = "force" | "switch";
export type SwitchCompactionPref = "ask" | "auto" | "off";

const PREF_KEY = "lh.compact.onSwitch";
const LAST_KIND_PREFIX = "lh.course.last.";

let pending: CompactionRequest | undefined;

/** Queue a forced compaction for the next submitted turn. */
export function requestCompaction(kind: CompactionRequest = "force"): void {
	// A switch request carries more information; it wins if both land before a send.
	pending = pending === "switch" || kind === "switch" ? "switch" : "force";
}

/** Take the queued request (one-shot). Undefined when nothing was queued. */
export function consumeCompaction(): CompactionRequest | undefined {
	const taken = pending;
	pending = undefined;
	return taken;
}

/** Peek without consuming (the UI wants to show "will compact on send"). */
export function peekCompaction(): CompactionRequest | undefined {
	return pending;
}

export function clearCompactionRequest(): void {
	pending = undefined;
}

function safeLocalStorage(): Storage | null {
	try {
		return typeof window === "undefined" ? null : window.localStorage;
	} catch {
		return null;
	}
}

export function switchCompactionPref(): SwitchCompactionPref {
	const value = safeLocalStorage()?.getItem(PREF_KEY);
	return value === "auto" || value === "off" ? value : "ask";
}

export function setSwitchCompactionPref(pref: SwitchCompactionPref): void {
	safeLocalStorage()?.setItem(PREF_KEY, pref);
}

/** Remember the lesson kind a chat was last opened under, so the NEXT view can tell
 *  whether a switch happened while it was not mounted. */
export function rememberCourseKind(chatId: string, kind: string | undefined): void {
	if (!kind) return;
	safeLocalStorage()?.setItem(`${LAST_KIND_PREFIX}${chatId}`, kind);
}

/** Returns the previously remembered kind (or undefined) and records the current one. */
export function takePreviousCourseKind(chatId: string, current: string | undefined): string | undefined {
	const store = safeLocalStorage();
	if (!store || !current) return undefined;
	const key = `${LAST_KIND_PREFIX}${chatId}`;
	const previous = store.getItem(key) ?? undefined;
	store.setItem(key, current);
	return previous;
}
