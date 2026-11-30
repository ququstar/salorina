/**
 * Document conversion (2026-11-30, owner: "老师看 doc 都看不了" + many student
 * file types). The `read` tool handles text and images natively; everything
 * else a student might upload (Word, Excel, PowerPoint, ODT, RTF) is turned
 * into Markdown/TEXT here, BEFORE the existing 2000-line / 50KB slicing runs.
 *
 * Design rules:
 * - No new model-facing tool: conversion hides inside `read`, so the tool
 *   schema budget does not grow (the owner's cost constraint).
 * - Never silently drop the fact of conversion: every result carries a
 *   `>>> converted from <ext>` banner the model can see.
 * - Legacy binary formats (.doc/.xls/.ppt) cannot be parsed without Office
 *   automation; we return an actionable message instead of failing mute.
 * - Vendor libs stay isolated in this folder so the bundler's trace edges
 *   are one module wide.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import AdmZip from "adm-zip";
import mammoth from "mammoth";
import * as XLSX from "xlsx";

/** Extensions this module can turn into text. */
const CONVERTIBLE = new Set([
	".docx",
	".xlsx",
	".xlsm",
	".pptx",
	".odt",
	".rtf",
	".csv",
	".tsv",
]);

/** Legacy binary Office formats we know how to explain but not parse. */
const LEGACY = new Set([".doc", ".xls", ".ppt"]);

const MAX_ROWS = 200;
const MAX_COLS = 60;

export function convertibleExtension(filePath: string): boolean {
	return CONVERTIBLE.has(path.extname(filePath).toLowerCase());
}

export function legacyOfficeExtension(filePath: string): boolean {
	return LEGACY.has(path.extname(filePath).toLowerCase());
}

function banner(ext: string, detail: string): string {
	return `>>> converted from ${ext}${detail ? ` — ${detail}` : ""}\n\n`;
}

/** Minimal HTML → Markdown: headings, list items, paragraphs. Enough for
 *  mammoth's output shape, and deliberately not a general HTML parser. */
function htmlToMarkdown(html: string): string {
	const withStructure = html
		.replace(/<h([1-6])[^>]*>/gi, (_m, n: string) => `\n\n${"#".repeat(Number(n))} `)
		.replace(/<\/h[1-6]>/gi, "\n")
		.replace(/<li[^>]*>/gi, "\n- ")
		.replace(/<\/li>/gi, "")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/p>/gi, "\n\n")
		.replace(/<p[^>]*>/gi, "")
		.replace(/<strong[^>]*>|<\/strong>|<b>|<\/b>/gi, "**")
		.replace(/<em[^>]*>|<\/em>|<i>|<\/i>/gi, "*")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'");
	return withStructure.replace(/\n{3,}/g, "\n\n").trim();
}

async function convertDocx(file: string): Promise<{ text: string; detail: string }> {
	const result = await mammoth.convertToHtml({ path: file });
	const text = htmlToMarkdown(result.value ?? "");
	const warnings = result.messages?.length ? `${result.messages.length} warning(s)` : "";
	return { text, detail: warnings };
}

async function convertWorkbook(file: string): Promise<{ text: string; detail: string }> {
	const buffer = await fs.readFile(file);
	const book = XLSX.read(buffer, { type: "buffer" });
	const chunks: string[] = [];
	for (const name of book.SheetNames) {
		const sheet = book.Sheets[name];
		if (!sheet) continue;
		const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false, raw: false });
		const capped = rows.slice(0, MAX_ROWS).map((row) => (row ?? []).slice(0, MAX_COLS));
		chunks.push(`## ${name}${rows.length > MAX_ROWS ? ` (first ${MAX_ROWS} rows of ${rows.length})` : ""}`);
		chunks.push(capped.map((row) => row.map((cell) => String(cell ?? "").replace(/\|/g, "\\|")).join(" | ")).join("\n"));
		chunks.push("");
	}
	return { text: chunks.join("\n").trim(), detail: `${book.SheetNames.length} sheet(s)` };
}

function xmlText(xml: string): string {
	// <a:t>text</a:t> runs; </a:p> ends a paragraph.
	const paragraphs: string[] = [];
	for (const chunk of xml.split(/<\/a:p>/)) {
		const runs = [...chunk.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1] ?? "");
		if (runs.length) paragraphs.push(runs.join(""));
	}
	return paragraphs.map((p) => p.replace(/<[^>]+>/g, "")).join("\n");
}

async function convertPptx(file: string): Promise<{ text: string; detail: string }> {
	const zip = new AdmZip(file);
	const slides = zip
		.getEntries()
		.filter((entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry.entryName))
		.sort((a, b) => Number(a.entryName.match(/(\d+)/)?.[1] ?? 0) - Number(b.entryName.match(/(\d+)/)?.[1] ?? 0));
	const notes = new Map<string, string>();
	for (const entry of zip.getEntries()) {
		const hit = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/.exec(entry.entryName);
		if (hit) notes.set(hit[1]!, xmlText(entry.getData().toString("utf-8")));
	}
	const chunks: string[] = [];
	slides.forEach((entry, index) => {
		const number = String(index + 1);
		chunks.push(`## Slide ${number}`);
		chunks.push(xmlText(entry.getData().toString("utf-8")));
		const note = notes.get(number);
		if (note?.trim()) chunks.push(`> notes: ${note.replace(/\n/g, " ")}`);
		chunks.push("");
	});
	return { text: chunks.join("\n").trim(), detail: `${slides.length} slide(s)` };
}

async function convertOdt(file: string): Promise<{ text: string; detail: string }> {
	const zip = new AdmZip(file);
	const entry = zip.getEntry("content.xml");
	if (!entry) return { text: "", detail: "content.xml missing" };
	const xml = entry.getData().toString("utf-8");
	const paragraphs = [...xml.matchAll(/<text:p[^>]*>([\s\S]*?)<\/text:p>/g)].map((m) => (m[1] ?? "").replace(/<[^>]+>/g, ""));
	return { text: paragraphs.join("\n").trim(), detail: `${paragraphs.length} paragraph(s)` };
}

function stripRtf(raw: string): string {
	return raw
		.replace(/\\par[d]?\s?/g, "\n")
		.replace(/\{\\\*?[^{}]*\}/g, "")
		.replace(/\\[a-z]+-?\d*\s?/gi, "")
		.replace(/[{}]/g, "")
		.trim();
}

function convertDelimited(raw: string, ext: string): string {
	const separator = ext === ".tsv" ? "\t" : ",";
	const lines = raw.split(/\r?\n/).slice(0, MAX_ROWS * 2);
	return lines
		.map((line) => line.split(separator).slice(0, MAX_COLS).join(" | "))
		.join("\n")
		.trim();
}

export interface ConvertedDocument {
	text: string;
}

/**
 * Convert one file to text, or return null when this module does not own the
 * extension. Throws a readable error for unparseable files so `read` can turn
 * it into an error tool result the model recovers from.
 */
export async function convertToText(absolutePath: string): Promise<ConvertedDocument | null> {
	const ext = path.extname(absolutePath).toLowerCase();
	if (LEGACY.has(ext)) {
		throw new Error(
			`Legacy ${ext} binary format: cannot be parsed directly. Ask the learner to save it as ` +
				`${ext === ".doc" ? ".docx" : ext === ".xls" ? ".xlsx" : ".pptx"} (Word/Excel/PowerPoint → 另存为), then retry.`,
		);
	}
	if (!CONVERTIBLE.has(ext)) return null;

	if (ext === ".docx") {
		const { text, detail } = await convertDocx(absolutePath);
		return { text: banner(ext, detail) + text };
	}
	if (ext === ".xlsx" || ext === ".xlsm") {
		const { text, detail } = await convertWorkbook(absolutePath);
		return { text: banner(ext, detail) + text };
	}
	if (ext === ".pptx") {
		const { text, detail } = await convertPptx(absolutePath);
		return { text: banner(ext, detail) + text };
	}
	if (ext === ".odt") {
		const { text, detail } = await convertOdt(absolutePath);
		return { text: banner(ext, detail) + text };
	}
	if (ext === ".rtf") {
		const raw = await fs.readFile(absolutePath, "utf-8");
		return { text: banner(ext, "") + stripRtf(raw) };
	}
	const raw = await fs.readFile(absolutePath, "utf-8");
	return { text: banner(ext, "rows/cells flattened to `a | b | c`") + convertDelimited(raw, ext) };
}
