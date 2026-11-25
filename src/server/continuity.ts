import { stores } from "./stores.ts";
import { getCourse } from "./courses.ts";
import type { LhMessage } from "../core/native-messages.ts";
import type { CourseType } from "../core/courses.ts";

export interface ContinuityChatSnapshot {
	id: string;
	title: string;
	courseId?: string;
	courseType?: CourseType;
	updatedAt: string;
	messages: readonly LhMessage[];
}

function clip(text: string, max: number): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function lastAssistantSummary(messages: readonly LhMessage[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (!m || m.role !== "assistant" || !Array.isArray(m.content)) continue;
		const texts = m.content
			.filter((b): b is { type: "text"; text: string } => Boolean(b && typeof b === "object" && b.type === "text" && typeof (b as { text?: unknown }).text === "string"))
			.map((b) => b.text.trim())
			.filter(Boolean);
		if (texts.length > 0) return clip(texts.join(" "), 220);
	}
	return "";
}

/**
 * Pure builder for cross-session continuity within the same course.
 * Returns undefined when disabled, unassigned to a course, or no prior sections exist.
 */
export function buildCourseContinuityContext(
	chats: readonly ContinuityChatSnapshot[],
	opts: {
		currentChatId: string;
		courseId?: string;
		courseName?: string;
		enabled: boolean;
		maxPriorSessions?: number;
	},
): string | undefined {
	if (!opts.enabled || !opts.courseId) return undefined;
	const maxPrior = opts.maxPriorSessions ?? 2;

	const priors = chats
		.filter((c) => c.id !== opts.currentChatId && c.courseId === opts.courseId && c.messages.length > 0)
		.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
		.slice(0, maxPrior);

	if (priors.length === 0) return undefined;

	const lines = [
		`## Prior sections in this course${opts.courseName ? ` (${opts.courseName})` : ""}`,
		"The learner is continuing the same course. Build smoothly on what was covered below without re-lecturing from scratch unless asked:",
	];

	for (const p of priors) {
		const summary = lastAssistantSummary(p.messages);
		const tag = p.courseType ? ` [${p.courseType}]` : "";
		lines.push(summary ? `- "${p.title}"${tag}: ${summary}` : `- "${p.title}"${tag}`);
	}

	const joined = lines.join("\n");
	return joined.length > 900 ? `${joined.slice(0, 899)}…` : joined;
}

export function courseContinuityForChat(opts: {
	currentChatId: string;
	courseId?: string;
	enabled: boolean;
}): string | undefined {
	if (!opts.enabled || !opts.courseId) return undefined;
	const course = getCourse(opts.courseId);
	const summaries = stores.chatStore.listChats().filter((c) => c.id !== opts.currentChatId && c.courseId === opts.courseId);
	if (summaries.length === 0) return undefined;

	const snapshots: ContinuityChatSnapshot[] = [];
	for (const s of summaries.slice(0, 4)) {
		const full = stores.chatStore.getChat(s.id);
		if (!full || full.messages.length === 0) continue;
		snapshots.push({
			id: full.id,
			title: full.title,
			courseId: full.courseId,
			courseType: full.courseType,
			updatedAt: full.updatedAt,
			messages: full.messages,
		});
	}

	return buildCourseContinuityContext(snapshots, {
		currentChatId: opts.currentChatId,
		courseId: opts.courseId,
		courseName: course?.name,
		enabled: opts.enabled,
	});
}
