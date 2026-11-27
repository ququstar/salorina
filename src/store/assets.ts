/**
 * The asset store (salt fork, contract 3, 2026-11-25).
 *
 * One JSON record per asset under data/assets/<id>.json — same discipline as
 * courses and chats: the file IS the record, reads tolerate absent optional
 * fields, writes are atomic and version-stamped.
 *
 * Reads are list-oriented: openAsset returns the full record (content
 * included), listAssets returns metadata only. A shelf with a hundred demos
 * must not ship a hundred HTML documents to draw a grid.
 *
 * The listing half is served by the SQLite index in asset-index.ts (salt
 * fork, 2026-11-28): the JSON file is still the record and still written
 * first, the index only answers "which ones" and "how many". Without a
 * usable index every function here still works, one folder scan slower.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";
import { writeFileAtomicSync } from "./atomic-write.ts";
import {
	forgetAsset,
	indexAsset,
	queryShelf,
	shelfStats,
	type ShelfPage,
	type ShelfQuery,
	type ShelfStats,
} from "./asset-index.ts";
import {
	ASSET_MAX_CONTENT_BYTES,
	CURRENT_ASSET_VERSION,
	toAssetListItem,
	type Asset,
	type AssetFormat,
	type AssetKind,
	type AssetListItem,
} from "../core/assets.ts";
import type { CourseType } from "../core/courses.ts";

const ASSET_FILE = /^[0-9a-f-]{36}\.json$/i;

function ensureDir() {
	fs.mkdirSync(PATHS.assets, { recursive: true });
}

function assetPath(id: string) {
	return path.join(PATHS.assets, `${id}.json`);
}

export function isAssetId(id: unknown): id is string {
	return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
}

export function openAsset(id: string): Asset | null {
	if (!isAssetId(id)) return null;
	try {
		const parsed = JSON.parse(fs.readFileSync(assetPath(id), "utf8")) as Asset;
		if (!parsed || typeof parsed.id !== "string") return null;
		return parsed;
	} catch {
		return null;
	}
}

export interface AssetFilter {
	courseId?: string;
	kind?: AssetKind;
}

/** Metadata rows, newest first. An empty string courseId means "unclassified".
 *
 *  Two paths, one answer: the SQLite index when the runtime has it, a folder
 *  scan when it does not. The scan stays because it is the reference
 *  behaviour — if the index ever disagrees with the folder, the folder wins
 *  (the index is rebuilt from it). */
export function listAssets(filter: AssetFilter = {}): AssetListItem[] {
	const indexed = queryShelf({ courseId: filter.courseId, kind: filter.kind, limit: 500 });
	if (indexed) return indexed.rows;
	let names: string[];
	try {
		names = fs.readdirSync(PATHS.assets);
	} catch {
		return [];
	}
	const out: AssetListItem[] = [];
	for (const name of names) {
		if (!ASSET_FILE.test(name)) continue;
		const asset = openAsset(name.slice(0, -5));
		if (!asset) continue;
		if (filter.courseId !== undefined) {
			const id = asset.courseId ?? "";
			if (id !== filter.courseId) continue;
		}
		if (filter.kind !== undefined && asset.kind !== filter.kind) continue;
		out.push(toAssetListItem(asset));
	}
	return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * One page of the shelf for a caller that asks questions rather than lists:
 * a bounded page plus the true total, so "3 of 412" costs the same as
 * "1 of 1". Falls back to filtering a full scan when there is no index.
 */
export function pageAssets(options: ShelfQuery): ShelfPage {
	const indexed = queryShelf(options);
	if (indexed) return indexed;
	const all = listAssets({ courseId: options.courseId, kind: options.kind }).filter((row) => {
		if (options.format && row.format !== options.format) return false;
		if (options.since && row.createdAt < options.since) return false;
		const query = options.query?.trim().toLowerCase();
		if (!query) return true;
		const asset = openAsset(row.id);
		const haystack = `${row.title}\n${(row.tags ?? []).join(" ")}\n${asset?.format === "png" ? "" : (asset?.content ?? "").slice(0, 400)}`;
		return haystack.toLowerCase().includes(query);
	});
	if (options.order === "oldest") all.reverse();
	const offset = Math.max(0, Math.floor(options.offset ?? 0));
	const limit = Math.max(1, Math.floor(options.limit ?? 20));
	return { rows: all.slice(offset, offset + limit), total: all.length };
}

/** Fixed-shape shelf aggregates (see asset-index.ts); null without an index. */
export function getShelfStats(): ShelfStats | null {
	return shelfStats();
}

/** The raw bytes behind a png asset's data URL, or null. */
export function assetImageBytes(asset: Asset): Buffer | null {
	if (asset.format !== "png") return null;
	const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec((asset.content ?? "").trim());
	const payload = match?.[1];
	if (!payload) return null;
	try {
		return Buffer.from(payload, "base64");
	} catch {
		return null;
	}
}

export interface CreateAssetInput {
	kind: AssetKind;
	format: AssetFormat;
	title: string;
	content: string;
	courseId?: string;
	sourceChatId?: string;
	courseType?: CourseType;
	tags?: string[];
}

export type CreateAssetResult = { ok: true; asset: Asset } | { ok: false; error: string };

export function createAsset(input: CreateAssetInput): CreateAssetResult {
	const title = input.title.trim();
	if (!title) return { ok: false, error: "产出物需要一个标题" };
	const bytes = Buffer.byteLength(input.content, "utf8");
	if (bytes > ASSET_MAX_CONTENT_BYTES) {
		return { ok: false, error: `产出物太大了（${bytes} 字节，上限 ${ASSET_MAX_CONTENT_BYTES}）` };
	}
	ensureDir();
	const now = new Date().toISOString();
	const asset: Asset = {
		id: randomUUID(),
		kind: input.kind,
		format: input.format,
		title,
		content: input.content,
		createdAt: now,
		updatedAt: now,
		version: CURRENT_ASSET_VERSION,
		...(input.courseId ? { courseId: input.courseId } : {}),
		...(input.sourceChatId ? { sourceChatId: input.sourceChatId } : {}),
		...(input.courseType ? { courseType: input.courseType } : {}),
		...(input.tags && input.tags.length ? { tags: input.tags.slice(0, 24) } : {}),
	};
	writeFileAtomicSync(assetPath(asset.id), JSON.stringify(asset));
	indexAsset(asset);
	return { ok: true, asset };
}

export function updateAsset(
	id: string,
	patch: { title?: string; courseId?: string | null; tags?: string[] },
): Asset | null {
	const current = openAsset(id);
	if (!current) return null;
	const next: Asset = { ...current, updatedAt: new Date().toISOString(), version: current.version ?? CURRENT_ASSET_VERSION };
	if (patch.title !== undefined) next.title = patch.title.trim();
	if (patch.courseId !== undefined) {
		if (patch.courseId === null || patch.courseId === "") delete next.courseId;
		else next.courseId = patch.courseId;
	}
	if (patch.tags !== undefined) next.tags = patch.tags.slice(0, 24);
	writeFileAtomicSync(assetPath(id), JSON.stringify(next));
	indexAsset(next);
	return next;
}

export function deleteAsset(id: string): boolean {
	if (!isAssetId(id)) return false;
	try {
		fs.unlinkSync(assetPath(id));
		forgetAsset(id);
		return true;
	} catch {
		return false;
	}
}
