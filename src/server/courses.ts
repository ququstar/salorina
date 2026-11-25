/**
 * Course service (salt fork, contract 2, 2026-11-25).
 *
 * The store (store/courses.ts) never reads chats: membership lives in the
 * chat records, so this is the ONE place the join happens. Everything that
 * needs a section count asks here, not of the store.
 */
import { stores } from "./stores.ts";
import {
	createCourse,
	deleteCourse,
	getCourse,
	listCourses,
	updateCourse,
} from "../store/courses.ts";
import type { CourseListItem } from "../core/courses.ts";

/** Every course with its LIVE section count (never a stored counter). */
export function listCoursesWithSections(): CourseListItem[] {
	let chats: ReturnType<typeof stores.chatStore.listChats> = [];
	try {
		chats = stores.chatStore.listChats();
	} catch {
		chats = [];
	}
	const byCourse = new Map<string, number>();
	for (const chat of chats) {
		if (!chat.courseId) continue;
		byCourse.set(chat.courseId, (byCourse.get(chat.courseId) ?? 0) + 1);
	}
	return listCourses((id) => byCourse.get(id) ?? 0);
}

export { createCourse, deleteCourse, getCourse, updateCourse };
