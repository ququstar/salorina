/**
 * One course (salt fork, contract 2, 2026-11-25).
 *
 *   GET    /api/courses/:id   → { course }
 *   PATCH  /api/courses/:id   → { course }   body { name?, teacher? | null }
 *   DELETE /api/courses/:id   → { ok: true } — the course record only.
 *
 * Deleting a course NEVER deletes its sections: the chats stay on disk and
 * fall back to 未归类 in the rail. Losing class notes because a grouping was
 * removed is exactly the kind of destructive surprise the design forbids.
 */
import { deleteCourse, getCourse, updateCourse } from "@/src/server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Params) {
	const { id } = await ctx.params;
	const course = getCourse(id);
	if (!course) return Response.json({ error: "没有这门课" }, { status: 404 });
	return Response.json({ course });
}

export async function PATCH(request: Request, ctx: Params) {
	const { id } = await ctx.params;
	if (!getCourse(id)) return Response.json({ error: "没有这门课" }, { status: 404 });
	const body = (await request.json().catch(() => null)) as { name?: unknown; teacher?: unknown } | null;
	if (!body || typeof body !== "object") {
		return Response.json({ error: "Invalid JSON body" }, { status: 400 });
	}
	const patch: { name?: string; teacher?: string | null } = {};
	if (body.name !== undefined) {
		if (typeof body.name !== "string" || !body.name.trim()) {
			return Response.json({ error: "课程名字不能为空" }, { status: 400 });
		}
		if (body.name.trim().length > 80) {
			return Response.json({ error: "课程名字太长了（最多 80 字）" }, { status: 400 });
		}
		patch.name = body.name;
	}
	if (body.teacher !== undefined) {
		if (body.teacher !== null && typeof body.teacher !== "string") {
			return Response.json({ error: "teacher 必须是字符串或 null" }, { status: 400 });
		}
		patch.teacher = body.teacher === null ? null : (body.teacher as string);
	}
	const course = updateCourse(id, patch);
	if (!course) return Response.json({ error: "没有这门课" }, { status: 404 });
	return Response.json({ course });
}

export async function DELETE(_request: Request, ctx: Params) {
	const { id } = await ctx.params;
	if (!getCourse(id)) return Response.json({ error: "没有这门课" }, { status: 404 });
	deleteCourse(id);
	return Response.json({ ok: true });
}
