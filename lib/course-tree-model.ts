/**
 * Pure grouping, filtering, and search model for the left-rail 2-level course tree.
 *
 * Uses relative imports into src/core so tsx unit tests run without path-alias setup.
 */
import {
	fuzzyScore,
	type ChatListItem,
	type CourseListItem,
	type StudyPreset,
} from "../src/core/index.ts";
import { partitionByPreset } from "./course-modes.ts";

export interface CourseTreeGroup {
	course: CourseListItem;
	sections: ChatListItem[];
}

export interface CourseTreeModel {
	groups: CourseTreeGroup[];
	unclassified: ChatListItem[];
	otherPreset: ChatListItem[];
}

export function buildCourseTreeModel(
	courses: readonly CourseListItem[],
	chats: readonly ChatListItem[],
	preset: StudyPreset,
	query: string,
): CourseTreeModel {
	const q = query.trim();
	const courseById = new Map<string, CourseListItem>();
	const courseMatches = new Map<string, number>();

	for (const course of courses) {
		courseById.set(course.id, course);
		if (q) {
			const score = fuzzyScore(q, course.name);
			if (score !== null) courseMatches.set(course.id, score);
		}
	}

	let matchedChats: ChatListItem[];
	if (!q) {
		matchedChats = [...chats];
	} else {
		const scored: Array<{ chat: ChatListItem; score: number }> = [];
		for (const chat of chats) {
			const titleScore = fuzzyScore(q, chat.title);
			const courseScore = chat.courseId ? courseMatches.get(chat.courseId) ?? null : null;
			if (titleScore !== null || courseScore !== null) {
				scored.push({
					chat,
					score: Math.max(titleScore ?? -Infinity, courseScore ?? -Infinity),
				});
			}
		}
		scored.sort((a, b) => b.score - a.score);
		matchedChats = scored.map((entry) => entry.chat);
	}

	const { visible, hidden: otherPreset } = partitionByPreset(matchedChats, preset);

	const grouped = new Map<string, ChatListItem[]>();
	for (const course of courses) {
		grouped.set(course.id, []);
	}

	const unclassified: ChatListItem[] = [];
	for (const chat of visible) {
		if (chat.courseId && courseById.has(chat.courseId)) {
			grouped.get(chat.courseId)!.push(chat);
		} else {
			unclassified.push(chat);
		}
	}

	const groups: CourseTreeGroup[] = [];
	for (const course of courses) {
		const sections = grouped.get(course.id) ?? [];
		if (!q || sections.length > 0 || courseMatches.has(course.id)) {
			groups.push({ course, sections });
		}
	}

	return { groups, unclassified, otherPreset };
}
