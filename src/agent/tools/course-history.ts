import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";

/**
 * course_history — the course is a SHELF of sessions, not a timeline
 * (salt fork, owner request 2026-11-27).
 *
 * Problem it solves: sessions are grouped under a course for navigation only;
 * the agent pipeline never saw `courseId`, so a teacher opened a new section
 * blind to its siblings even when the learner had spent hours next door.
 *
 * Why a tool and not an injected summary: learners jump between courses in no
 * particular order, so "the previous lesson" is a fiction. The catalog is
 * event-shaped — the teacher lists the course, picks what matters, and reads
 * only that. No linear assumption, no fixed token cost, nothing read until
 * asked.
 *
 * Bounds (mirrors read.ts: read-only, self-describing, bounded):
 *   - only sessions whose `courseId` equals the current session's; anything
 *     else (including the current session) is refused by the catalog itself,
 *     not by the model's good behaviour;
 *   - at most MAX_SESSIONS rows, MAX_TURNS turns per read, MAX_CHARS per line.
 */

export const MAX_SESSIONS = 12;
export const MAX_TURNS = 8;
export const MAX_CHARS = 200;

export interface CourseSessionSummary {
	id: string;
	title: string;
	updatedAt: string;
	turns: number;
	excerpt: string;
}

export interface CourseCatalogContext {
	/** Siblings under the SAME course, newest first, current session excluded. */
	list: () => CourseSessionSummary[];
	/** A cheap digest of one sibling (no model call); null when it is not in this course. */
	digest: (sessionId: string) => string | null;
	/** Recent transcript of one sibling, already trimmed; null when it is not in this course. */
	read: (sessionId: string) => string | null;
}

const input = Type.Object({
	action: Type.Union([Type.Literal("list"), Type.Literal("read")], {
		description: "list = this course's other sessions as a catalog; read = the recent turns of one of them",
	}),
	sessionId: Type.Optional(
		Type.String({ minLength: 1, description: "A session id taken from action:list (required for action:read)" }),
	),
	detail: Type.Optional(
		Type.Union([Type.Literal("digest"), Type.Literal("turns")], {
			description:
				'Leave unset for the cheaper of the two (digest for long sessions, raw tail for short ones). digest = what the learner asked, the plan nodes, the last teacher line. turns = the raw recent messages.',
		}),
	),
});

/** Plain text of one native message (content may be a string or text parts). */
export function messageText(message: unknown): string {
	const content = (message as { content?: unknown } | null)?.content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((part) => (part && (part as { type?: string }).type === "text" ? String((part as { text?: string }).text ?? "") : ""))
		.filter(Boolean)
		.join(" ")
		.trim();
}

function roleLabel(role: string): string | null {
	if (role === "user") return "learner";
	if (role === "assistant") return "teacher";
	return null;
}

function clip(text: string, max = MAX_CHARS): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/**
 * A free digest of one session — no model call, no API spend. This is the
 * default read: a teacher needing "where did we get to" pays ~150 tokens
 * instead of 1–3k for the raw tail.
 */
export function digestSession(record: ChatRecordLike): string {
	const learnerTurns = record.messages.filter((m) => (m as { role?: string } | null)?.role === "user");
	const asks = learnerTurns.slice(-2).map((m) => clip(messageText(m), 70)).filter(Boolean);
	const nodes = (record.tree?.nodes ?? [])
		.map((node) => String(node.title ?? node.label ?? node.id ?? "").trim())
		.filter(Boolean)
		.slice(0, 10);
	const lastTeacher = [...record.messages]
		.reverse()
		.find((m) => (m as { role?: string } | null)?.role === "assistant");
	const parts = [
		`Session "${record.title}" · updated ${record.updatedAt} · ${learnerTurns.length} learner turns`,
		asks.length ? `Learner asked, most recent last: ${asks.map((a) => `“${a}”`).join(" · ")}` : "",
		nodes.length ? `Plan nodes: ${nodes.join(", ")}` : "",
		lastTeacher ? `Last teacher line: ${clip(messageText(lastTeacher), 140)}` : "",
	];
	return parts.filter(Boolean).join("\n");
}

/** Recent learner/teacher lines of one record (newest MAX_TURNS), or "" when empty. */
export function recentTranscript(messages: readonly unknown[]): string {
	const lines: string[] = [];
	for (const message of messages) {
		const role = roleLabel(String((message as { role?: string } | null)?.role ?? ""));
		if (!role) continue;
		const text = messageText(message);
		if (!text) continue;
		lines.push(`[${role}] ${clip(text)}`);
	}
	return lines.slice(-MAX_TURNS).join("\n");
}

export function summariseSession(record: {
	id: string;
	title: string;
	updatedAt: string;
	messages: readonly unknown[];
}): CourseSessionSummary {
	const learnerTurns = record.messages.filter((m) => (m as { role?: string } | null)?.role === "user").length;
	const lastLearner = [...record.messages].reverse().find((m) => (m as { role?: string } | null)?.role === "user");
	return {
		id: record.id,
		title: record.title,
		updatedAt: record.updatedAt,
		turns: learnerTurns,
		excerpt: lastLearner ? clip(messageText(lastLearner), 120) : "",
	};
}

/**
 * Build the catalog for one session: every sibling in the same course, the
 * current session excluded, newest first. Read access re-checks the course on
 * the record it is about to return, so a stale id can never leak another
 * course's transcript.
 */
interface ChatRecordLike {
	id: string;
	title: string;
	updatedAt: string;
	courseId?: string;
	messages: readonly unknown[];
	tree?: { nodes?: Array<{ id?: string; title?: string; label?: string }> };
}

export function buildCourseCatalog(
	chatStore: {
		listChats: () => Array<{ id: string; title: string; updatedAt: string; courseId?: string }>;
		getChat: (id: string) => ChatRecordLike | null;
	},
	options: { currentChatId: string; courseId: string },
): CourseCatalogContext {
	const { currentChatId, courseId } = options;
	return {
		list: () =>
			chatStore
				.listChats()
				.filter((chat) => chat.courseId === courseId && chat.id !== currentChatId)
				// listChats carries no messages: hydrate the candidates (≤ MAX_SESSIONS)
				// so turns/excerpt come from the real record rather than a guess.
				.map((chat) => chatStore.getChat(chat.id))
				.filter((chat): chat is ChatRecordLike => chat !== null && chat.courseId === courseId)
				.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
				.slice(0, MAX_SESSIONS)
				.map((chat) => summariseSession(chat)),
		digest: (sessionId: string) => {
			if (!sessionId || sessionId === currentChatId) return null;
			const chat = chatStore.getChat(sessionId);
			if (!chat || chat.courseId !== courseId) return null;
			const digest = digestSession(chat);
			return digest || null;
		},
		read: (sessionId: string) => {
			if (!sessionId || sessionId === currentChatId) return null;
			const chat = chatStore.getChat(sessionId);
			if (!chat || chat.courseId !== courseId) return null;
			const transcript = recentTranscript(chat.messages);
			return transcript || null;
		},
	};
}

/** The tool's whole answer, pure (exported for tests). */
export function courseHistoryResult(
	ctx: CourseCatalogContext,
	{ action, sessionId, detail }: { action: "list" | "read"; sessionId?: string; detail?: "digest" | "turns" },
): string {
	if (action === "list") {
		const rows = ctx.list();
		if (rows.length === 0) return "This course has no other sessions yet.";
		const lines = rows.map(
			(row) =>
				`${row.id} · "${row.title}" · updated ${row.updatedAt} · ${row.turns} learner turns${row.excerpt ? ` · starts: ${row.excerpt}` : ""}`,
		);
		const hint = rows.length > 1 ? '\n(Read one with action:"read" — digest by default, detail:"turns" for the raw tail.)' : "";
		return [`Course catalog (${rows.length} other session${rows.length === 1 ? "" : "s"}):`, ...lines].join("\n") + hint;
	}
	if (!sessionId) throw new Error('action:"read" needs a sessionId from action:"list".');
	const transcript = ctx.read(sessionId);
	const digest = ctx.digest(sessionId);
	if (!digest || !transcript) {
		throw new Error(`Session "${sessionId}" is not another session in this course. Call action:"list" for the ids you may read.`);
	}
	if (detail === "turns") {
		return `Recent turns of ${sessionId}:\n${transcript}`;
	}
	// Adaptive: a two-message session is cheaper as raw text than as a digest,
	// so the default read always hands back the smaller of the two.
	if (transcript.length <= digest.length) {
		return `Recent turns of ${sessionId} (short session — cheaper than a digest):\n${transcript}\n(For a digest, call action:"read" with detail:"digest".)`;
	}
	return `Digest of ${sessionId}:\n${digest}\n(For the raw tail, call action:"read" with detail:"turns".)`;
}

export function courseHistoryTool(ctx: CourseCatalogContext): AgentTool<any> {
	return {
		name: "course_history",
		label: "course_history",
		description: `Read the learner's OTHER sessions that sit in this same course. This course is a shelf of parallel sessions, not a timeline: the learner may jump between courses in any order, so never assume "the previous lesson".

- action:"list" → the course catalog: session id, title, when it was last touched, how many learner turns, and the beginning of the learner's last message.
- action:"read" with a sessionId from that list → a compact DIGEST by default (what the learner asked, the plan nodes, the last teacher line) — cheap. Add detail:"turns" only when the digest is not enough, for the raw recent messages.

Use it when continuity actually matters — what was covered, where the learner got stuck, what was promised and never delivered — and then say what you found. Sessions in other courses, and this session itself, are not readable through this tool. Calling it is optional and costs a turn: skip it when this step does not depend on the learner's other sessions, and never claim to remember a session you did not read.`,
		parameters: input,
		execute: serverExecute("course_history", input, async (args) => courseHistoryResult(ctx, args)),
	};
}
