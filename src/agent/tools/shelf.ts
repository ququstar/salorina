import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute, type ImageFileResult } from "../tool-execute.ts";
import type { Asset, AssetFormat, AssetKind, AssetListItem } from "../../core/assets.ts";

/**
 * shelf — the learner's produced things, as a lookup instead of a dump
 * (salt fork, owner request 2026-11-28).
 *
 * The learner builds demos, figures and notes that accumulate under
 * data/assets: one JSON file each, one row in the shelf panel. Until now the
 * teacher was blind to all of it — every lesson started as if the artefact
 * shelf did not exist, and "where is that diagram from last time" had no
 * answer inside the conversation.
 *
 * Why a tool and not an injected index: an injected list costs per turn and
 * grows forever. This shapes the answer to the QUESTION (stats / search /
 * recent / open), so the tokens spent are a function of the page size, never
 * of how much the learner owns:
 *
 *   - stats   → nine aggregate numbers, same size at 1 item or 100 000;
 *   - search  → at most `limit` rows (default 5, cap 20) plus the true total;
 *   - recent  → the same rows, newest first;
 *   - open    → one asset's content, capped, by id from a row.
 *
 * There is deliberately no "list everything": the shelf is not a document.
 *
 * An image asset is DISPLAYED rather than described (the show_image contract):
 * the teacher's result is one line, the learner gets the picture.
 */

export const SHELF_DEFAULT_LIMIT = 5;
export const SHELF_MAX_LIMIT = 20;
/** How much of an opened asset's text reaches the teacher. */
export const SHELF_MAX_OPEN_CHARS = 6000;
export const SHELF_MAX_ROW_TITLE = 80;

/** The index's aggregates, with course ids resolved to names. */
export function shelfSummaryFrom(
	raw: {
		total: number;
		bytes: number;
		kinds: Array<{ kind: string; count: number }>;
		formats: Array<{ format: string; count: number }>;
		courseTallies: Array<{ courseId: string; count: number }>;
		unclassified: number;
		newest?: string;
		oldest?: string;
	} | null,
	courseTitle: (courseId: string) => string | null,
): ShelfSummary | null {
	if (!raw) return null;
	return {
		total: raw.total,
		bytes: raw.bytes,
		kinds: raw.kinds,
		formats: raw.formats,
		courses: raw.courseTallies.map((course) => ({
			id: course.courseId,
			title: courseTitle(course.courseId) ?? course.courseId.slice(0, 8),
			count: course.count,
		})),
		unclassified: raw.unclassified,
		...(raw.newest ? { newest: raw.newest } : {}),
		...(raw.oldest ? { oldest: raw.oldest } : {}),
	};
}

export interface ShelfCourseTally {
	id: string;
	title: string;
	count: number;
}

export interface ShelfSummary {
	total: number;
	bytes: number;
	kinds: Array<{ kind: string; count: number }>;
	formats: Array<{ format: string; count: number }>;
	courses: ShelfCourseTally[];
	unclassified: number;
	newest?: string;
	oldest?: string;
}

export interface ShelfContext {
	/** Aggregates, or null when the shelf cannot be read at all. */
	stats: () => ShelfSummary | null;
	/** One bounded page; `total` is the size of the whole match, not the page. */
	page: (query: {
		kind?: AssetKind;
		format?: AssetFormat;
		courseId?: string;
		query?: string;
		since?: string;
		order?: "newest" | "oldest";
		limit?: number;
	}) => { rows: AssetListItem[]; total: number };
	open: (id: string) => Asset | null;
	/** Resolve a course id to its title for a readable row. */
	courseTitle?: (courseId: string) => string | null;
	/** Put a png asset into the lesson as an image (optional wiring). */
	showImage?: (asset: Asset) => Promise<ImageFileResult>;
}

const input = Type.Object({
	action: Type.Union([Type.Literal("stats"), Type.Literal("search"), Type.Literal("recent"), Type.Literal("open")], {
		description:
			'stats = what the shelf holds as aggregate counts; search = find assets by a word; recent = the newest ones; open = one asset by id (images are shown to the learner).',
	}),
	query: Type.Optional(
		Type.String({ minLength: 1, description: 'action:"search" only: a word or phrase from a title, tag, or the start of the content.' }),
	),
	kind: Type.Optional(
		Type.String({ description: 'Filter by asset kind: demo, image, visual, brief, note, feynman, mistake.' }),
	),
	courseId: Type.Optional(Type.String({ description: 'Filter to one course id (seen in action:"stats").' })),
	since: Type.Optional(Type.String({ description: "ISO date; only assets created on or after it." })),
	limit: Type.Optional(
		Type.Number({ description: `Rows to return for search/recent (default ${SHELF_DEFAULT_LIMIT}, max ${SHELF_MAX_LIMIT}).` }),
	),
	id: Type.Optional(Type.String({ minLength: 1, description: 'action:"open" only: the asset id from a row.' })),
});

export function shelfLimit(raw: unknown): number {
	const value = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : SHELF_DEFAULT_LIMIT;
	return Math.max(1, Math.min(SHELF_MAX_LIMIT, value));
}

function kb(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function day(iso: string | undefined): string {
	if (!iso) return "unknown";
	const at = iso.indexOf("T");
	return at > 0 ? iso.slice(0, at) : iso;
}

function clipTitle(title: string): string {
	const flat = title.replace(/\s+/g, " ").trim();
	return flat.length > SHELF_MAX_ROW_TITLE ? `${flat.slice(0, SHELF_MAX_ROW_TITLE)}…` : flat;
}

function tallyLine(label: string, values: Array<{ label: string; count: number }>): string {
	if (!values.length) return `${label}: none`;
	return `${label}: ${values.map((value) => `${value.label} ${value.count}`).join(" · ")}`;
}

function rowLine(row: AssetListItem, ctx: ShelfContext): string {
	const course = row.courseId
		? (() => {
				const title = ctx.courseTitle?.(row.courseId)?.trim();
				return title ? ` · course ${title}` : ` · course ${row.courseId.slice(0, 8)}`;
			})()
		: " · unclassified";
	return `${row.id} · ${row.kind}/${row.format} · "${clipTitle(row.title)}" · ${day(row.createdAt)} · ${kb(row.bytes)}${course}`;
}

export function shelfStatsText(summary: ShelfSummary | null): string {
	if (!summary) return "The shelf is not readable right now (its storage could not be opened).";
	if (summary.total === 0) {
		return "The shelf is empty — the learner has not saved a demo, figure, or note yet.";
	}
	return [
		`Shelf: ${summary.total} item${summary.total === 1 ? "" : "s"} · ${kb(summary.bytes)} · ${summary.courses.length} course${summary.courses.length === 1 ? "" : "s"}${summary.unclassified ? ` + ${summary.unclassified} unclassified` : ""}`,
		`Newest ${day(summary.newest)} · oldest ${day(summary.oldest)}`,
		tallyLine("By kind", summary.kinds.map((entry) => ({ label: entry.kind, count: entry.count }))),
		tallyLine("By format", summary.formats.map((entry) => ({ label: entry.format, count: entry.count }))),
		summary.courses.length
			? `By course: ${summary.courses.map((course) => `${course.title} (${course.count})`).join(" · ")}`
			: "",
		summary.total > 0 ? '(Search it with action:"search", or action:"recent" for the newest.)' : "",
	]
		.filter(Boolean)
		.join("\n");
}

/** The whole answer of one search/recent call (pure; exported for tests). */
export function shelfPageText(
	ctx: ShelfContext,
	args: { action: "search" | "recent"; query?: string; kind?: AssetKind; courseId?: string; since?: string; limit?: unknown },
): string {
	const limit = shelfLimit(args.limit);
	if (args.action === "search" && !args.query?.trim()) {
		throw new Error('action:"search" needs a query — a word from a title, tag, or the content.');
	}
	const page = ctx.page({
		...(args.query?.trim() ? { query: args.query.trim() } : {}),
		...(args.kind ? { kind: args.kind } : {}),
		...(args.courseId ? { courseId: args.courseId } : {}),
		...(args.since ? { since: args.since } : {}),
		order: "newest",
		limit,
	});
	if (page.total === 0) {
		const stats = ctx.stats();
		const of = stats ? ` The shelf holds ${stats.total} item${stats.total === 1 ? "" : "s"}.` : "";
		return args.action === "search"
			? `Nothing on the shelf matches "${args.query ?? ""}".${of}`
			: `The shelf is empty.${of}`;
	}
	const head =
		args.action === "search"
			? `Shelf match for "${args.query ?? ""}": showing ${page.rows.length} of ${page.total}, newest first.`
			: `Newest on the shelf: showing ${page.rows.length} of ${page.total}.`;
	const more = page.total > page.rows.length ? `\n(${page.total - page.rows.length} more not shown — narrow with kind, courseId, since, or a search query.)` : "";
	return [head, ...page.rows.map((row) => rowLine(row, ctx)), more, '(Open one with action:"open" and its id.)']
		.filter(Boolean)
		.join("\n");
}

/** The text answer of one open call (the image case is handled by the tool). */
export function shelfOpenText(ctx: ShelfContext, id: string): { text: string; asset: Asset } {
	const asset = ctx.open(id);
	if (!asset) {
		throw new Error(`No asset with id "${id}". Get a real id from action:"search", "recent", or "stats".`);
	}
	const course = asset.courseId ? (ctx.courseTitle?.(asset.courseId) ?? asset.courseId.slice(0, 8)) : "unclassified";
	const header = [
		`${asset.title} — ${asset.kind}/${asset.format} · created ${day(asset.createdAt)} · ${kb(Buffer.byteLength(asset.content ?? "", "utf8"))} · ${course}${asset.sourceChatId ? ` · from session ${asset.sourceChatId}` : ""}${asset.tags?.length ? ` · tags: ${asset.tags.join(", ")}` : ""}`,
	].join("");
	const content = asset.content ?? "";
	const clipped = content.length > SHELF_MAX_OPEN_CHARS;
	const body = clipped
		? `${content.slice(0, SHELF_MAX_OPEN_CHARS)}\n…(truncated: ${content.length} characters in total. You are seeing the beginning.)`
		: content;
	return { text: `${header}\n---\n${body}`, asset };
}

export function shelfTool(ctx: ShelfContext): AgentTool<any> {
	return {
		name: "shelf",
		label: "shelf",
		description: `The learner's own artefact shelf: the demos, figures, notes and briefs saved from earlier lessons, each with an id, a kind, a title, a date and the course it came from.

- action:"stats" → how much is on the shelf, by kind, by format, by course. Cheap, fixed size.
- action:"search" with a query (+ optional kind / courseId / since) → up to ${SHELF_DEFAULT_LIMIT} matching rows, newest first, plus how many matched in total.
- action:"recent" → the newest rows.
- action:"open" with an id from a row → the asset itself (text is capped; a PNG is shown to the learner instead of described).

Use it when the learner refers to something they made before ("the diagram from last time", "that demo"), or when you want to build on existing work instead of regenerating it. Only rows you asked for cost tokens, so ask narrowly: a word from the title beats a broad search. Never claim an asset exists without a row for it.`,
		parameters: input,
		execute: serverExecute("shelf", input, async (args): Promise<string | ImageFileResult> => {
			if (args.action === "stats") return shelfStatsText(ctx.stats());
			if (args.action === "search" || args.action === "recent") {
				return shelfPageText(ctx, {
					action: args.action,
					...(args.query ? { query: args.query } : {}),
					...(args.kind ? { kind: args.kind as AssetKind } : {}),
					...(args.courseId ? { courseId: args.courseId } : {}),
					...(args.since ? { since: args.since } : {}),
					...(args.limit !== undefined ? { limit: args.limit } : {}),
				});
			}
			if (!args.id) throw new Error('action:"open" needs an id from a shelf row.');
			const { text, asset } = shelfOpenText(ctx, args.id);
			if (asset.format === "png" && ctx.showImage) return ctx.showImage(asset);
			return text;
		}),
	};
}
