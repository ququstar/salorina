/**
 * The course store (salt fork, contract 2, 2026-11-25).
 *
 * One JSON record per course under data/courses/<id>.json — the same shape
 * discipline as data/chats: the file IS the record, reads tolerate absent
 * optional fields, writes are atomic and stamp the current version.
 *
 * Section counts are NEVER stored: they are computed from the chats on read
 * (data/chats is the single source of membership). A stored counter would be
 * a second truth that drifts the first time a chat is deleted.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";
import {
	CURRENT_COURSE_VERSION,
	type Course,
	type CourseListItem,
	type CourseType,
} from "../core/courses.ts";

const COURSE_FILE = /^[0-9a-f-]{36}\.json$/i;

function ensureDir() {
	fs.mkdirSync(PATHS.courses, { recursive: true });
}

function coursePath(id: string) {
	return path.join(PATHS.courses, `${id}.json`);
}

/** Record ids are opaque; anything that is not a plain uuid is not ours. */
export function isCourseId(id: unknown): id is string {
	return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
}

export function getCourse(id: string): Course | null {
	if (!isCourseId(id)) return null;
	try {
		const raw = fs.readFileSync(coursePath(id), "utf8");
		const parsed = JSON.parse(raw) as Course;
		if (!parsed || typeof parsed.id !== "string") return null;
		return parsed;
	} catch {
		return null;
	}
}

function readAll(): Course[] {
	let names: string[];
	try {
		names = fs.readdirSync(PATHS.courses);
	} catch {
		return [];
	}
	const out: Course[] = [];
	for (const name of names) {
		if (!COURSE_FILE.test(name)) continue;
		const course = getCourse(name.slice(0, -5));
		if (course) out.push(course);
	}
	return out;
}

/** Every course, newest-updated first. Section counts come from the caller's
 *  chat records (the store never reads chats itself — no cross-store import). */
export function listCourses(sectionsByCourse: (id: string) => number): CourseListItem[] {
	return readAll()
		.map((c) => ({
			id: c.id,
			name: c.name,
			createdAt: c.createdAt,
			updatedAt: c.updatedAt,
			teacher: c.teacher,
			sections: sectionsByCourse(c.id),
		}))
		.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function createCourse(input: { name: string; teacher?: string }): Course {
	ensureDir();
	const now = new Date().toISOString();
	const course: Course = {
		id: randomUUID(),
		name: input.name.trim(),
		createdAt: now,
		updatedAt: now,
		...(input.teacher ? { teacher: input.teacher } : {}),
		version: CURRENT_COURSE_VERSION,
	};
	writeFileAtomicSync(coursePath(course.id), JSON.stringify(course, null, 2));
	return course;
}

export function updateCourse(id: string, patch: { name?: string; teacher?: string | null }): Course | null {
	const current = getCourse(id);
	if (!current) return null;
	const next: Course = {
		...current,
		updatedAt: new Date().toISOString(),
		version: current.version ?? CURRENT_COURSE_VERSION,
	};
	if (patch.name !== undefined) next.name = patch.name.trim();
	if (patch.teacher !== undefined) {
		if (patch.teacher === null || patch.teacher === "") delete next.teacher;
		else next.teacher = patch.teacher;
	}
	writeFileAtomicSync(coursePath(id), JSON.stringify(next, null, 2));
	return next;
}

export function deleteCourse(id: string): boolean {
	if (!isCourseId(id)) return false;
	try {
		fs.unlinkSync(coursePath(id));
		return true;
	} catch {
		return false;
	}
}

/** The valid class kinds, re-exported so route handlers import one module. */
export type { CourseType };
