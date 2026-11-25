/**
 * Course assets (salt fork, contract 3, 2026-11-25).
 *
 * One produced thing — a demo, a figure, a note, a brief — stored with the
 * metadata that makes it findable and the content that makes it openable.
 *
 * Content is INLINE in the record, capped. The alternative (metadata row +
 * blob file) buys nothing at the sizes this product produces (a demo is tens
 * of KB, not hundreds of MB) and costs a second failure mode: an orphaned
 * blob or a dangling reference. When something genuinely large arrives, it
 * gets a fileRef and a migration — not speculative machinery now.
 *
 * `kind` is the rail's filter axis; `courseId`/`sourceChatId` are how the
 * shelf answers "which section made this".
 */
import type { CourseType } from "./courses.ts";

export type AssetKind = "demo" | "image" | "visual" | "brief" | "note" | "feynman" | "mistake";

export const ASSET_KINDS: readonly AssetKind[] = [
	"demo",
	"image",
	"visual",
	"brief",
	"note",
	"feynman",
	"mistake",
] as const;

export function isAssetKind(value: unknown): value is AssetKind {
	return typeof value === "string" && (ASSET_KINDS as readonly string[]).includes(value);
}

export type AssetFormat = "svg" | "mermaid" | "html" | "md" | "png" | "text";

export const ASSET_FORMATS: readonly AssetFormat[] = ["svg", "mermaid", "html", "md", "png", "text"] as const;

export function isAssetFormat(value: unknown): value is AssetFormat {
	return typeof value === "string" && (ASSET_FORMATS as readonly string[]).includes(value);
}

/** Content cap for v1 (inline storage). 1 MiB is far beyond any teaching
 *  demo; a larger artifact earns a blob store, not a silent truncation. */
export const ASSET_MAX_CONTENT_BYTES = 1024 * 1024;

/** One stored asset under data/assets/<id>.json. */
export interface Asset {
	id: string;
	kind: AssetKind;
	format: AssetFormat;
	title: string;
	/** Which course it belongs to (absent = unclassified shelf). */
	courseId?: string;
	/** Which section produced it. */
	sourceChatId?: string;
	/** The class kind of the producing section — lets the shelf group by
	 *  课型 without loading every chat record. */
	courseType?: CourseType;
	createdAt: string;
	updatedAt: string;
	tags?: string[];
	/** The content itself (inline, ≤ ASSET_MAX_CONTENT_BYTES). */
	content: string;
	version?: number;
}

export const CURRENT_ASSET_VERSION = 1;

/** The list row (metadata only — content stays out of list payloads so a
 *  shelf with a hundred demos does not ship a hundred HTML documents). */
export interface AssetListItem {
	id: string;
	kind: AssetKind;
	format: AssetFormat;
	title: string;
	courseId?: string;
	sourceChatId?: string;
	courseType?: CourseType;
	createdAt: string;
	updatedAt: string;
	tags?: string[];
	bytes: number;
}

export function toAssetListItem(asset: Asset): AssetListItem {
	return {
		id: asset.id,
		kind: asset.kind,
		format: asset.format,
		title: asset.title,
		...(asset.courseId ? { courseId: asset.courseId } : {}),
		...(asset.sourceChatId ? { sourceChatId: asset.sourceChatId } : {}),
		...(asset.courseType ? { courseType: asset.courseType } : {}),
		createdAt: asset.createdAt,
		updatedAt: asset.updatedAt,
		...(asset.tags ? { tags: asset.tags } : {}),
		bytes: Buffer.byteLength(asset.content, "utf8"),
	};
}
