/**
 * Courses API (salt fork, contract 2, 2026-11-25).
 *
 *   GET  /api/courses        → { courses: CourseListItem[] }   (with live
 *                              section counts — the join lives in server/courses)
 *   POST /api/courses        → { course }   body { name, teacher? }
 *
 * The course is a GROUPING, nothing more: no semester/chapter/credit fields.
 * Turning the whole course library off is a features switch, not the absence
 * of this route — the rail falls back to the flat session list and these
 * records stay on disk untouched.
 */
import { createCourse, listCoursesWithSections } from "@/src/server";

export const dynamic = "force-dynamic";

export async function GET() {
	return Response.json({ courses: listCoursesWithSections() });
}

export async function POST(request: Request) {
	const body = (await request.json().catch(() => null)) as { name?: unknown; teacher?: unknown } | null;
	if (!body || typeof body !== "object") {
		return Response.json({ error: "Invalid JSON body" }, { status: 400 });
	}
	const name = typeof body.name === "string" ? body.name.trim() : "";
	if (!name) {
		return Response.json({ error: "课程需要一个名字" }, { status: 400 });
	}
	if (name.length > 80) {
		return Response.json({ error: "课程名字太长了（最多 80 字）" }, { status: 400 });
	}
	const teacher = typeof body.teacher === "string" && body.teacher.trim() ? body.teacher.trim() : undefined;
	const course = createCourse({ name, teacher });
	return Response.json({ course }, { status: 201 });
}
