/**
 * Pure ranking and grouping model for the Command Palette (salt 0.7.9).
 *
 * Keeps filtering, fuzzy scoring, group order, and item caps deterministic and
 * unit-testable without DOM or React dependencies.
 */

import { fuzzyScore } from "./fuzzy.ts";
import type { ChatListItem } from "./contracts/chat.ts";
import type { CourseListItem } from "./courses.ts";
import type { KeyAction } from "./keyboard.ts";

export type PaletteGroupId = "sessions" | "courses" | "assets" | "actions";

export interface PaletteAssetInput {
	id: string;
	title: string;
	kind: string;
	createdAt?: string;
}

export interface PaletteActionInput {
	id: KeyAction | "toggle-theme-mode";
	label: string;
	keywords?: string;
	shortcut?: string;
}

export interface PaletteItem {
	key: string;
	group: PaletteGroupId;
	title: string;
	meta?: string;
	shortcut?: string;
	/** Target payload for execution. */
	payload:
		| { type: "session"; id: string }
		| { type: "course"; id: string }
		| { type: "asset"; id: string }
		| { type: "action"; id: KeyAction | "toggle-theme-mode" };
}

export interface PaletteGroup {
	id: PaletteGroupId;
	items: PaletteItem[];
}

export interface BuildPaletteInput {
	query: string;
	chats: readonly ChatListItem[];
	courses: readonly CourseListItem[];
	assets: readonly PaletteAssetInput[];
	actions: readonly PaletteActionInput[];
	/** Optional formatter for session metadata (e.g. course name + timeAgo). */
	formatSessionMeta?: (chat: ChatListItem) => string;
	/** Optional formatter for asset metadata (e.g. kind + date). */
	formatAssetMeta?: (asset: PaletteAssetInput) => string;
}

const LIMITS = {
	emptySessions: 5,
	querySessions: 6,
	queryCourses: 4,
	queryAssets: 5,
	queryActions: 6,
} as const;

function rankItems<T>(
	items: readonly T[],
	query: string,
	fieldsOf: (item: T) => string[],
	tieBreak?: (a: T, b: T) => number,
): T[] {
	const scored: Array<{ item: T; score: number }> = [];
	for (const item of items) {
		const score = fuzzyScore(query, ...fieldsOf(item));
		if (score !== null) scored.push({ item, score });
	}
	scored.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		return tieBreak ? tieBreak(a.item, b.item) : 0;
	});
	return scored.map((entry) => entry.item);
}

/** Build ordered palette groups for the current query. */
export function buildPaletteGroups(input: BuildPaletteInput): PaletteGroup[] {
	const trimmed = input.query.trim();
	const courseNames = new Map(input.courses.map((c) => [c.id, c.name]));

	const byRecent = (a: ChatListItem, b: ChatListItem) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0);

	if (!trimmed) {
		const groups: PaletteGroup[] = [];
		const recentSessions = [...input.chats]
			.sort(byRecent)
			.slice(0, LIMITS.emptySessions)
			.map<PaletteItem>((chat) => ({
				key: `session:${chat.id}`,
				group: "sessions",
				title: chat.title,
				meta: input.formatSessionMeta
					? input.formatSessionMeta(chat)
					: chat.courseId
						? courseNames.get(chat.courseId)
						: undefined,
				payload: { type: "session", id: chat.id },
			}));
		if (recentSessions.length > 0) {
			groups.push({ id: "sessions", items: recentSessions });
		}
		if (input.actions.length > 0) {
			groups.push({
				id: "actions",
				items: input.actions.map((action) => ({
					key: `action:${action.id}`,
					group: "actions",
					title: action.label,
					shortcut: action.shortcut,
					payload: { type: "action", id: action.id },
				})),
			});
		}
		return groups;
	}

	const groups: PaletteGroup[] = [];

	const sessions = rankItems(
		input.chats,
		trimmed,
		(chat) => [chat.title, chat.courseId ? (courseNames.get(chat.courseId) ?? "") : ""],
		byRecent,
	)
		.slice(0, LIMITS.querySessions)
		.map<PaletteItem>((chat) => ({
			key: `session:${chat.id}`,
			group: "sessions",
			title: chat.title,
			meta: input.formatSessionMeta
				? input.formatSessionMeta(chat)
				: chat.courseId
					? courseNames.get(chat.courseId)
					: undefined,
			payload: { type: "session", id: chat.id },
		}));
	if (sessions.length > 0) groups.push({ id: "sessions", items: sessions });

	const courses = rankItems(input.courses, trimmed, (course) => [course.name])
		.slice(0, LIMITS.queryCourses)
		.map<PaletteItem>((course) => ({
			key: `course:${course.id}`,
			group: "courses",
			title: course.name,
			payload: { type: "course", id: course.id },
		}));
	if (courses.length > 0) groups.push({ id: "courses", items: courses });

	const assets = input.assets.slice(0, LIMITS.queryAssets).map<PaletteItem>((asset) => ({
		key: `asset:${asset.id}`,
		group: "assets",
		title: asset.title,
		meta: input.formatAssetMeta ? input.formatAssetMeta(asset) : asset.kind,
		payload: { type: "asset", id: asset.id },
	}));
	if (assets.length > 0) groups.push({ id: "assets", items: assets });

	const actions = rankItems(input.actions, trimmed, (action) => [action.label, action.keywords ?? "", action.id])
		.slice(0, LIMITS.queryActions)
		.map<PaletteItem>((action) => ({
			key: `action:${action.id}`,
			group: "actions",
			title: action.label,
			shortcut: action.shortcut,
			payload: { type: "action", id: action.id },
		}));
	if (actions.length > 0) groups.push({ id: "actions", items: actions });

	return groups;
}
