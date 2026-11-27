/**
 * The shelf index (salt fork, 2026-11-28).
 *
 * WHAT THIS IS FOR, exactly: the shelf has to answer "what is on it", "what
 * matches this word", "how much is there" in a time that does not grow with
 * the number of assets. The records themselves live as one JSON file each
 * (src/store/assets.ts) and that stays true — this database is a CACHE, not a
 * second copy of the truth:
 *
 *   - every row mirrors one data/assets/<id>.json file (id, metadata, byte
 *     count, and the first few hundred characters for text search);
 *   - the file is written FIRST, the row second, so a crash between the two
 *     leaves a file the next reconcile picks up, never a row without a file;
 *   - if the database is missing, corrupt, or the runtime has no node:sqlite,
 *     every caller falls back to scanning the directory and nothing is lost;
 *   - the file's mtime+size decide when a row is re-read, so an honest full
 *     reconcile costs one stat per asset instead of one parse per asset.
 *
 * Why not put the content here too: the JSON file is what the learner's
 * backup, the folder drawer, and hand-editing all see. Duplicating megabytes
 * into SQLite would buy speed the product does not need and cost a split
 * brain the first time one side is edited.
 *
 * Search is LIKE over title + tags + head on purpose. FTS5 tokenizers either
 * split Chinese into nothing useful (unicode61) or demand 3-character queries
 * (trigram); a substring match is what a Chinese learner actually types.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import { PATHS } from "../../config.ts";
import type { Asset, AssetFormat, AssetKind, AssetListItem } from "../core/assets.ts";
import type { CourseType } from "../core/courses.ts";

const ASSET_FILE = /^[0-9a-f-]{36}\.json$/i;
/** Characters of content kept for search — enough to hit a phrase, not a copy. */
const HEAD_CHARS = 400;
/** An honest reconcile is one stat per asset; this keeps that off the hot path. */
const SYNC_TTL_MS = 5 * 60_000;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS assets (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	format TEXT NOT NULL,
	title TEXT NOT NULL,
	course_id TEXT,
	source_chat_id TEXT,
	course_type TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	tags TEXT,
	bytes INTEGER NOT NULL DEFAULT 0,
	head TEXT NOT NULL DEFAULT '',
	mtime_ms REAL NOT NULL DEFAULT 0,
	size INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS assets_created ON assets(created_at);
CREATE INDEX IF NOT EXISTS assets_course ON assets(course_id, created_at);
CREATE INDEX IF NOT EXISTS assets_kind ON assets(kind, created_at);
`;

/** The slice of node:sqlite used here (typed locally: the module is optional). */
interface Statement {
	run(...params: unknown[]): unknown;
	get(...params: unknown[]): Record<string, unknown> | undefined;
	all(...params: unknown[]): Array<Record<string, unknown>>;
}
interface Database {
	exec(sql: string): void;
	prepare(sql: string): Statement;
	close(): void;
}

let conn: Database | null | undefined;
let lastSyncAt = 0;

/**
 * Load node:sqlite without giving a bundler the chance to stub it out.
 *
 * `process.getBuiltinModule` (Node ≥ 22.3) is the only door that survives
 * Next's compilation: a literal `require("node:sqlite")` is rewritten into a
 * stub that throws "Unsupported external type" long before this file runs,
 * which would silently demote every query to a folder scan forever. The
 * createRequire fallback keeps older dev runtimes working.
 */
function loadSqlite(): { DatabaseSync: new (file: string) => Database } | null {
	try {
		const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
		if (typeof getBuiltin === "function") {
			const mod = getBuiltin.call(process, "node:sqlite") as { DatabaseSync?: new (file: string) => Database } | undefined;
			if (mod?.DatabaseSync) return mod as { DatabaseSync: new (file: string) => Database };
		}
	} catch {
		// Fall through to the CJS door.
	}
	try {
		// createRequire off a plain path, not import.meta: Next emits this file
		// as CJS in places where import.meta is not a thing.
		return createRequire(process.execPath)("node:sqlite") as { DatabaseSync: new (file: string) => Database };
	} catch {
		return null;
	}
}

function connect(): Database | null {
	if (conn !== undefined) return conn;
	try {
		const sqlite = loadSqlite();
		if (!sqlite) throw new Error("node:sqlite is not available in this runtime");
		fs.mkdirSync(path.dirname(PATHS.assetIndex), { recursive: true });
		const db = new sqlite.DatabaseSync(PATHS.assetIndex);
		db.exec("PRAGMA journal_mode = WAL");
		db.exec("PRAGMA synchronous = NORMAL");
		db.exec(SCHEMA);
		conn = db;
	} catch (error) {
		conn = null;
		console.warn(
			`[assets] shelf index unavailable, reading the folder instead: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	return conn;
}

/** True when queries are served by the index rather than a directory scan. */
export function indexAvailable(): boolean {
	return connect() !== null;
}

/** Close the handle (tests swap data dirs; the app never calls this). */
export function closeIndex(): void {
	if (conn) {
		try {
			conn.close();
		} catch {
			// A closed database is the goal; a throw here changes nothing.
		}
	}
	conn = undefined;
	lastSyncAt = 0;
}

/** Force the next query to reconcile against the folder. */
export function invalidateIndex(): void {
	lastSyncAt = 0;
}

function assetFile(id: string): string {
	return path.join(PATHS.assets, `${id}.json`);
}

/** Parse one record file, tolerating a half-written or foreign file. */
function readAssetFile(id: string): Asset | null {
	try {
		const parsed = JSON.parse(fs.readFileSync(assetFile(id), "utf8")) as Asset;
		if (!parsed || typeof parsed.id !== "string" || typeof parsed.title !== "string") return null;
		return parsed;
	} catch {
		return null;
	}
}

function headOf(asset: Asset): string {
	const content = typeof asset.content === "string" ? asset.content : "";
	// A base64 data URL is noise to search; its bytes are what matter.
	if (asset.format === "png") return "";
	return content.slice(0, HEAD_CHARS);
}

function byteCount(asset: Asset): number {
	return Buffer.byteLength(typeof asset.content === "string" ? asset.content : "", "utf8");
}

function params(asset: Asset, file: { mtimeMs: number; size: number }): unknown[] {
	return [
		asset.id,
		String(asset.kind ?? ""),
		String(asset.format ?? ""),
		asset.title,
		asset.courseId ?? null,
		asset.sourceChatId ?? null,
		asset.courseType ?? null,
		String(asset.createdAt ?? ""),
		String(asset.updatedAt ?? ""),
		asset.tags && asset.tags.length ? JSON.stringify(asset.tags) : null,
		byteCount(asset),
		headOf(asset),
		file.mtimeMs,
		file.size,
	];
}

const UPSERT = `INSERT INTO assets
	(id, kind, format, title, course_id, source_chat_id, course_type, created_at, updated_at, tags, bytes, head, mtime_ms, size)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	ON CONFLICT(id) DO UPDATE SET
		kind = excluded.kind, format = excluded.format, title = excluded.title,
		course_id = excluded.course_id, source_chat_id = excluded.source_chat_id,
		course_type = excluded.course_type, created_at = excluded.created_at,
		updated_at = excluded.updated_at, tags = excluded.tags, bytes = excluded.bytes,
		head = excluded.head, mtime_ms = excluded.mtime_ms, size = excluded.size`;

/**
 * Reconcile rows with the folder: a row is re-read only when the file's
 * mtime or size moved, and a row whose file vanished is dropped. Returns how
 * many assets the folder holds (0 when the index is unavailable).
 */
export function syncIndex(force = false): number {
	const db = connect();
	if (!db) return 0;
	const now = Date.now();
	if (!force && now - lastSyncAt < SYNC_TTL_MS) return 0;
	lastSyncAt = now;

	const files = new Map<string, { mtimeMs: number; size: number }>();
	let names: string[] = [];
	try {
		names = fs.readdirSync(PATHS.assets);
	} catch {
		names = [];
	}
	for (const name of names) {
		if (!ASSET_FILE.test(name)) continue;
		try {
			const stat = fs.statSync(path.join(PATHS.assets, name));
			files.set(name.slice(0, -5).toLowerCase(), { mtimeMs: stat.mtimeMs, size: stat.size });
		} catch {
			// A file removed mid-scan is simply not on the shelf.
		}
	}

	const known = new Map<string, { mtimeMs: number; size: number }>();
	for (const row of db.prepare("SELECT id, mtime_ms, size FROM assets").all()) {
		known.set(String(row.id), { mtimeMs: Number(row.mtime_ms ?? 0), size: Number(row.size ?? 0) });
	}

	const upsert = db.prepare(UPSERT);
	const remove = db.prepare("DELETE FROM assets WHERE id = ?");
	db.exec("BEGIN");
	try {
		for (const [id, file] of files) {
			const prev = known.get(id);
			if (prev && Math.abs(prev.mtimeMs - file.mtimeMs) < 1 && prev.size === file.size) continue;
			const asset = readAssetFile(id);
			if (!asset) {
				remove.run(id);
				continue;
			}
			upsert.run(...params(asset, file));
		}
		for (const id of known.keys()) if (!files.has(id)) remove.run(id);
		db.exec("COMMIT");
	} catch (error) {
		try {
			db.exec("ROLLBACK");
		} catch {
			// Rollback on a dead handle is moot.
		}
		throw error;
	}
	return files.size;
}

/** Mirror one record after the store wrote it (idempotent, cheap). */
export function indexAsset(asset: Asset): void {
	const db = connect();
	if (!db) return;
	try {
		const stat = fs.statSync(assetFile(asset.id));
		db.prepare(UPSERT).run(...params(asset, { mtimeMs: stat.mtimeMs, size: stat.size }));
	} catch {
		// The row stays stale for at most one TTL; the file is the truth.
	}
}

/** Drop one record (idempotent). */
export function forgetAsset(id: string): void {
	const db = connect();
	if (!db) return;
	try {
		db.prepare("DELETE FROM assets WHERE id = ?").run(id);
	} catch {
		// Same self-healing path as indexAsset.
	}
}

export interface ShelfQuery {
	kind?: AssetKind;
	format?: AssetFormat;
	/** "" means the unclassified pile; undefined means every course. */
	courseId?: string;
	/** Substring, case-folded for Latin text; Chinese matches glyphs. */
	query?: string;
	/** ISO date; rows created at or after it. */
	since?: string;
	order?: "newest" | "oldest";
	limit?: number;
	offset?: number;
}

export interface ShelfPage {
	rows: AssetListItem[];
	/** How many rows the filter matches in total — the count, not the page. */
	total: number;
}

function escapeLike(text: string): string {
	return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function whereFor(options: ShelfQuery): { sql: string; values: unknown[] } {
	const clauses: string[] = [];
	const values: unknown[] = [];
	if (options.kind) {
		clauses.push("kind = ?");
		values.push(options.kind);
	}
	if (options.format) {
		clauses.push("format = ?");
		values.push(options.format);
	}
	if (options.courseId !== undefined) {
		if (options.courseId === "") clauses.push("(course_id IS NULL OR course_id = '')");
		else {
			clauses.push("course_id = ?");
			values.push(options.courseId);
		}
	}
	if (options.since) {
		clauses.push("created_at >= ?");
		values.push(options.since);
	}
	const query = options.query?.trim().toLowerCase();
	if (query) {
		const like = `%${escapeLike(query)}%`;
		clauses.push(
			"(lower(title) LIKE ? ESCAPE '\\' OR lower(head) LIKE ? ESCAPE '\\' OR lower(tags) LIKE ? ESCAPE '\\')",
		);
		values.push(like, like, like);
	}
	return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", values };
}

function rowToItem(row: Record<string, unknown>): AssetListItem {
	let tags: string[] | undefined;
	if (typeof row.tags === "string" && row.tags) {
		try {
			const parsed = JSON.parse(row.tags) as unknown;
			if (Array.isArray(parsed) && parsed.length) tags = parsed.map(String);
		} catch {
			// A malformed tag list is not worth failing the shelf over.
		}
	}
	return {
		id: String(row.id),
		kind: String(row.kind) as AssetKind,
		format: String(row.format) as AssetFormat,
		title: String(row.title),
		...(row.course_id ? { courseId: String(row.course_id) } : {}),
		...(row.source_chat_id ? { sourceChatId: String(row.source_chat_id) } : {}),
		...(row.course_type ? { courseType: String(row.course_type) as CourseType } : {}),
		createdAt: String(row.created_at ?? ""),
		updatedAt: String(row.updated_at ?? ""),
		...(tags ? { tags } : {}),
		bytes: Number(row.bytes ?? 0),
	};
}

/** Paged metadata rows, or null when the index cannot serve them. */
export function queryShelf(options: ShelfQuery = {}): ShelfPage | null {
	const db = connect();
	if (!db) return null;
	syncIndex(false);
	const where = whereFor(options);
	const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 20)));
	const offset = Math.max(0, Math.floor(options.offset ?? 0));
	const direction = options.order === "oldest" ? "ASC" : "DESC";
	try {
		const rows = db
			.prepare(`SELECT * FROM assets ${where.sql} ORDER BY created_at ${direction}, id ${direction} LIMIT ? OFFSET ?`)
			.all(...where.values, limit, offset)
			.map(rowToItem);
		const counted = db.prepare(`SELECT COUNT(*) AS c FROM assets ${where.sql}`).get(...where.values);
		return { rows, total: Number(counted?.c ?? rows.length) };
	} catch (error) {
		console.warn(`[assets] shelf query failed, falling back to the folder: ${String(error)}`);
		return null;
	}
}

export interface ShelfStats {
	total: number;
	bytes: number;
	courses: number;
	kinds: Array<{ kind: string; count: number }>;
	formats: Array<{ format: string; count: number }>;
	/** Per-course tallies, largest shelf first (the shelf tool names them). */
	courseTallies: Array<{ courseId: string; count: number }>;
	unclassified: number;
	newest?: string;
	oldest?: string;
}

/** Fixed-shape aggregates — the same handful of numbers whether the shelf
 *  holds one asset or a hundred thousand. */
export function shelfStats(): ShelfStats | null {
	const db = connect();
	if (!db) return null;
	syncIndex(false);
	try {
		const total = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(bytes), 0) AS b FROM assets").get();
		const courses = db.prepare("SELECT COUNT(DISTINCT course_id) AS c FROM assets WHERE course_id IS NOT NULL AND course_id <> ''").get();
		const kinds = db
			.prepare("SELECT kind, COUNT(*) AS c FROM assets GROUP BY kind ORDER BY c DESC")
			.all()
			.map((row) => ({ kind: String(row.kind), count: Number(row.c ?? 0) }));
		const formats = db
			.prepare("SELECT format, COUNT(*) AS c FROM assets GROUP BY format ORDER BY c DESC")
			.all()
			.map((row) => ({ format: String(row.format), count: Number(row.c ?? 0) }));
		// Only the head of the list: a shelf with 500 courses must not print 500 lines.
		const courseTallies = db
			.prepare(
				"SELECT course_id, COUNT(*) AS c FROM assets WHERE course_id IS NOT NULL AND course_id <> '' GROUP BY course_id ORDER BY c DESC LIMIT 5",
			)
			.all()
			.map((row) => ({ courseId: String(row.course_id), count: Number(row.c ?? 0) }));
		const loose = db.prepare("SELECT COUNT(*) AS c FROM assets WHERE course_id IS NULL OR course_id = ''").get();
		const bounds = db.prepare("SELECT MIN(created_at) AS oldest, MAX(created_at) AS newest FROM assets").get();
		return {
			total: Number(total?.c ?? 0),
			bytes: Number(total?.b ?? 0),
			courses: Number(courses?.c ?? 0),
			kinds,
			formats,
			courseTallies,
			unclassified: Number(loose?.c ?? 0),
			...(bounds?.newest ? { newest: String(bounds.newest) } : {}),
			...(bounds?.oldest ? { oldest: String(bounds.oldest) } : {}),
		};
	} catch (error) {
		console.warn(`[assets] shelf stats failed, falling back to the folder: ${String(error)}`);
		return null;
	}
}
