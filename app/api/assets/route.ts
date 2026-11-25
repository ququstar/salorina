/**
 * Assets API (salt fork, contract 3, 2026-11-25).
 *
 *   GET  /api/assets?courseId=&kind=   → { assets: AssetListItem[] }
 *        `courseId=` (empty) selects the unclassified shelf.
 *        The shelf and the folder drawer share this endpoint: they differ
 *        only in which filter they pass.
 *   POST /api/assets                   → { asset } (full record, content in)
 *        body { kind, format, title, content, courseId?, sourceChatId?,
 *               courseType?, tags? }
 *
 * List payloads carry metadata only (no content) — a shelf of a hundred
 * demos must not ship a hundred HTML documents to draw a grid.
 */
import { createAsset, listAssets } from "@/src/server";
import { isAssetFormat, isAssetKind, type AssetKind } from "@/src/core/assets.ts";
import { isCourseType } from "@/src/core/courses.ts";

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
	return Response.json({ assets: listAssets(filter) });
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
