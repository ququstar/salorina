/**
 * Assets API (salt fork, contract 3, 2026-11-25).
 *
 *   GET  /api/assets?courseId=&kind=   → { assets: AssetListItem[], total? }
 *        `courseId=` (empty) selects the unclassified shelf.
 *        The shelf and the folder drawer share this endpoint: they differ
 *        only in which filter they pass.
 *        Optional paging/search (salt fork, 2026-11-28): `q` matches a title,
 *        tag or the head of the content; `limit`/`offset` page the result and
 *        add `total` to the payload. Absent = the whole filtered list, which is
 *        what the panel draws and what every existing caller expects.
 *   POST /api/assets                   → { asset } (full record, content in)
 *        body { kind, format, title, content, courseId?, sourceChatId?,
 *               courseType?, tags? }
 *
 * List payloads carry metadata only (no content) — a shelf of a hundred
 * demos must not ship a hundred HTML documents to draw a grid.
 */
import { createAsset, listAssets, pageAssets } from "@/src/server";
import { isAssetFormat, isAssetKind, isCourseType, type AssetKind } from "@/src/core";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
	const params = new URL(request.url).searchParams;
	const rawCourse = params.get("courseId");
	const rawKind = params.get("kind");
	if (rawKind !== null && !isAssetKind(rawKind)) {
		return Response.json({ error: "kind 不合法" }, { status: 400 });
	}
	const filter: { courseId?: string; kind?: AssetKind } = {};
	if (rawCourse !== null) filter.courseId = rawCourse; // "" = unclassified
	if (rawKind !== null) filter.kind = rawKind;
	const query = params.get("q")?.trim() ?? "";
	const rawLimit = params.get("limit");
	const rawOffset = params.get("offset");
	if (!query && rawLimit === null && rawOffset === null) {
		return Response.json({ assets: listAssets(filter) });
	}
	const limit = rawLimit === null ? 100 : Number(rawLimit);
	const offset = rawOffset === null ? 0 : Number(rawOffset);
	const page = pageAssets({
		...filter,
		...(query ? { query } : {}),
		limit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 100,
		offset: Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0,
	});
	return Response.json({ assets: page.rows, total: page.total });
}

export async function POST(request: Request) {
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body !== "object") {
		return Response.json({ error: "Invalid JSON body" }, { status: 400 });
	}
	if (!isAssetKind(body.kind)) return Response.json({ error: "kind 不合法" }, { status: 400 });
	if (!isAssetFormat(body.format)) return Response.json({ error: "format 不合法" }, { status: 400 });
	if (typeof body.title !== "string") return Response.json({ error: "title 必填" }, { status: 400 });
	if (typeof body.content !== "string") return Response.json({ error: "content 必填" }, { status: 400 });

	const courseId =
		typeof body.courseId === "string" && /^[0-9a-f-]{36}$/i.test(body.courseId) ? body.courseId : undefined;
	const sourceChatId = typeof body.sourceChatId === "string" && body.sourceChatId ? body.sourceChatId : undefined;
	const courseType = isCourseType(body.courseType) ? body.courseType : undefined;
	const tags = Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === "string") : undefined;

	const result = createAsset({
		kind: body.kind,
		format: body.format,
		title: body.title,
		content: body.content,
		courseId,
		sourceChatId,
		courseType,
		tags,
	});
	if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
	return Response.json({ asset: result.asset }, { status: 201 });
}
