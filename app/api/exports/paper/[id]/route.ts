/**
 * One paper export's print document (2026-11-30).
 *
 *   GET /api/exports/paper/<id>  → the HTML the shell loads in its hidden window
 *                                  before webContents.printToPDF.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "@/config";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
	const { id } = await context.params;
	if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return Response.json({ error: "编号不合法" }, { status: 400 });
	const root = path.join(PATHS.data, "exports", "paper");
	let entries: string[] = [];
	try {
		entries = fs.readdirSync(root);
	} catch {
		return Response.json({ error: "没有这份稿子" }, { status: 404 });
	}
	for (const entry of entries) {
		const file = path.join(root, entry, `${id}.html`);
		if (!fs.existsSync(file)) continue;
		return new Response(fs.readFileSync(file, "utf8"), {
			headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
		});
	}
	return Response.json({ error: "没有这份稿子" }, { status: 404 });
}
