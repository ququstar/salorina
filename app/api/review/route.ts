import { listReviewItems } from "@/src/server";

export async function GET(req: Request) {
	const url = new URL(req.url);
	const courseId = url.searchParams.get("courseId")?.trim() || null;
	const limitRaw = url.searchParams.get("limit");
	const limit = limitRaw ? Math.max(1, Math.min(100, Number.parseInt(limitRaw, 10) || 40)) : 40;
	return Response.json(listReviewItems({ courseId, limit }));
}
