/**
 * Courses (salt fork, contract 2, 2026-11-25).
 *
 * The stock model has sessions (chats) and nothing above them. The teaching
 * design needs one level up: a course groups the sections of one subject, and
 * every section carries the kind of class it was — that pair is what lets the
 * left rail show 课程 → 节 and lets a lesson know its own rhythm.
 *
 * Deliberately minimal: a course is a name and an owner; there is no
 * semester, chapter, credit or schedule field. The design's expansion rule is
 * the reason — a course exists to group sessions, and every field beyond that
 * has to earn its place.
 *
 * `teacher` is a LABEL, not a foreign key: teachers are injected identities
 * (the teacher-switcher), not database rows. Storing the name keeps the
 * course self-describing without inventing an entity the rest of the app
 * would then have to join against.
 */

/** The six class kinds. Five are the teaching design's course types;
 *  `feynman` is the sixth — the retell dock's own lesson shape. */
export type CourseType = "teach" | "practice" | "review" | "organize" | "hands-on" | "feynman";

export const COURSE_TYPES: readonly CourseType[] = [
	"teach",
	"practice",
	"review",
	"organize",
	"hands-on",
	"feynman",
] as const;

export function isCourseType(value: unknown): value is CourseType {
	return typeof value === "string" && (COURSE_TYPES as readonly string[]).includes(value);
}

/** One course under data/courses/<id>.json. */
export interface Course {
	id: string;
	name: string;
	createdAt: string;
	updatedAt: string;
	/** The injected teacher's display name, if the course pins one. */
	teacher?: string;
	/** Schema version, same discipline as ChatRecord: absence = 1. */
	version?: number;
}

export const CURRENT_COURSE_VERSION = 1;

/** The list row the left rail renders. */
export interface CourseListItem {
	id: string;
	name: string;
	createdAt: string;
	updatedAt: string;
	teacher?: string;
	/** Section count (computed at read time, never stored twice). */
	sections: number;
}
