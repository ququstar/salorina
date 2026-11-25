/**
 * One asset (salt fork, contract 3, 2026-11-25).
 *
 *   GET    /api/assets/:id   → { asset } (full record, content included)
 *   PATCH  /api/assets/:id   → { asset } body { title?, courseId? | null, tags? }
 *   DELETE /api/assets/:id   → { ok: true }
 *
 * Deleting an asset deletes exactly that produced thing — never its source
 * section and never its course.
 */
import { deleteAsset, openAsset, updateAsset } from "@/src/server";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Params) {
	const { id } = await ctx.params;
	const asset = openAsset(id);
	if (!asset) return Response.json({ error: "没有这个产出物" }, { status: 404 });
	return Response.json({ asset });
}

export async function PATCH(request: Request, ctx: Params) {
	const { id } = await ctx.params;
	if (!openAsset(id)) return Response.json({ error: "没有这个产出物" }, { status: 404 });
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body !== "object") {
		return Response.json({ error: "Invalid JSON body" }, { status: 400 });
	}
	const patch: { title?: string; courseId?: string | null; tags?: string[] } = {};
	if (body.title !== undefined) {
		if (typeof body.title !== "string" || !body.title.trim()) {
			return Response.json({ error: "标题不能为空" }, { status: 400 });
		}
		patch.title = body.title;
	}
	if (body.courseId !== undefined) {
		if (body.courseId === null) patch.courseId = null;
		else if (typeof body.courseId === "string" && /^[0-9a-f-]{36}$/i.test(body.courseId)) patch.courseId = body.courseId;
		else return Response.json({ error: "courseId 不合法" }, { status: 400 });
	}
	if (body.tags !== undefined) {
		if (!Array.isArray(body.tags)) return Response.json({ error: "tags 必须是数组" }, { status: 400 });
		patch.tags = body.tags.filter((t): t is string => typeof t === "string");
	}
	if (Object.keys(patch).length === 0) return Response.json({ error: "没有要改的字段" }, { status: 400 });
	const asset = updateAsset(id, patch);
	if (!asset) return Response.json({ error: "没有这个产出物" }, { status: 404 });
	return Response.json({ asset });
}

export async function DELETE(_request: Request, ctx: Params) {
	const { id } = await ctx.params;
	if (!openAsset(id)) return Response.json({ error: "没有这个产出物" }, { status: 404 });
	deleteAsset(id);
	return Response.json({ ok: true });
}
