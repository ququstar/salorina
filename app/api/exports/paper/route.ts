/**
 * Paper exports (2026-11-30).
 *
 *   POST /api/exports/paper        body { title?, markdown, mode?: "one"|"handout", chatId? }
 *        → { id, url, mode, dropped }   — writes data/exports/paper/<id>.json (spec)
 *          and <id>.html (the print document). `url` is what the shell loads in
 *          its hidden window before printToPDF.
 *   GET  /api/exports/paper/<id>   → the HTML document (what the print window loads)
 *
 * The draft arrives in the body because the organize workbench keeps it in the
 * client (localStorage) — moving that state server-side is a separate change.
 * The record keeps the spec only, never the PDF bytes: PDFs are files under
 * data/exports/paper/, produced by the Electron shell.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "@/config";
import { buildPaper, renderPaperHtml } from "@/src/core";

export const dynamic = "force-dynamic";

const MAX_MARKDOWN = 200_000;

interface PaperRecord {
	id: string;
	title: string;
	mode: "one" | "handout";
	chatId?: string;
	createdAt: string;
	dropped: number;
}

function paperDir(chatId?: string): string {
	const safe = chatId && /^[A-Za-z0-9_-]{1,80}$/.test(chatId) ? chatId : "shared";
	return path.join(PATHS.data, "exports", "paper", safe);
}

function findRecord(id: string): { dir: string; record: PaperRecord } | null {
	if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return null;
	const root = path.join(PATHS.data, "exports", "paper");
	let entries: string[] = [];
	try {
		entries = fs.readdirSync(root);
	} catch {
		return null;
	}
	for (const entry of entries) {
		const dir = path.join(root, entry);
		const file = path.join(dir, `${id}.json`);
		if (!fs.existsSync(file)) continue;
		try {
			return { dir, record: JSON.parse(fs.readFileSync(file, "utf8")) as PaperRecord };
		} catch {
			return null;
		}
	}
	return null;
}

export async function POST(request: Request) {
	let body: { title?: unknown; markdown?: unknown; mode?: unknown; chatId?: unknown };
	try {
		body = await request.json();
	} catch {
		return Response.json({ error: "JSON 解析失败" }, { status: 400 });
	}
	const markdown = typeof body.markdown === "string" ? body.markdown : "";
	if (!markdown.trim()) return Response.json({ error: "终稿是空的" }, { status: 400 });
	if (Buffer.byteLength(markdown, "utf8") > MAX_MARKDOWN) {
		return Response.json({ error: "终稿太大了（超过 200KB）" }, { status: 413 });
	}
	const mode = body.mode === "handout" ? "handout" : "one";
	const chatId = typeof body.chatId === "string" ? body.chatId : undefined;
	const title = typeof body.title === "string" ? body.title : undefined;

	const spec = buildPaper(markdown, { title, mode });
	const id = randomUUID();
	const dir = paperDir(chatId);
	fs.mkdirSync(dir, { recursive: true });
	const record: PaperRecord = {
		id,
		title: spec.title,
		mode: spec.mode,
		...(chatId ? { chatId } : {}),
		createdAt: new Date().toISOString(),
		dropped: spec.dropped,
	};
	fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...record, spec }, null, 2), "utf8");
	fs.writeFileSync(path.join(dir, `${id}.html`), renderPaperHtml(spec), "utf8");
	return Response.json({ id, url: `/api/exports/paper/${id}`, mode: spec.mode, dropped: spec.dropped, title: spec.title });
}

export async function GET(request: Request) {
	const id = new URL(request.url).pathname.split("/").pop() ?? "";
	const found = findRecord(id);
	if (!found) return Response.json({ error: "没有这份稿子" }, { status: 404 });
	try {
		const html = fs.readFileSync(path.join(found.dir, `${id}.html`), "utf8");
		return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
	} catch {
		return Response.json({ error: "稿子文件丢失" }, { status: 410 });
	}
}
