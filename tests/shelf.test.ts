/**
 * The shelf (salt fork, 2026-11-28): the artefact index, the tool's text
 * answers, and the promise that matters — asking about a hundred thousand
 * assets costs the same as asking about one.
 *
 * Runs under its own LH_DATA_DIR (set before any config-loading import).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { ShelfContext } from "../src/agent/tools/shelf.ts";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-shelf-"));
process.env.LH_DATA_DIR = TMP_DATA;
process.env.LH_AUTH_FILE = path.join(TMP_DATA, "auth.json");

const { createAsset, deleteAsset, getShelfStats, listAssets, openAsset, pageAssets, updateAsset } = await import(
	"../src/store/assets.ts"
);
const { closeIndex, invalidateIndex, syncIndex } = await import("../src/store/asset-index.ts");
const { shelfLimit, shelfOpenText, shelfPageText, shelfStatsText, shelfSummaryFrom, shelfTool } = await import(
	"../src/agent/tools/shelf.ts"
);
const { createTeacherTools } = await import("../src/agent/tools.ts");

const ASSETS = path.join(TMP_DATA, "assets");

after(() => {
	closeIndex();
	fs.rmSync(TMP_DATA, { recursive: true, force: true });
});

/** The composition root's context, minus the pieces that need a live server. */
function context(): ShelfContext {
	const titleOf = (courseId: string) => `Course ${courseId.slice(0, 4)}`;
	return {
		stats: () => shelfSummaryFrom(getShelfStats(), titleOf),
		page: (query) => pageAssets(query),
		open: (id) => openAsset(id),
		courseTitle: titleOf,
	};
}

function seedLegacy(id: string, overrides: Record<string, unknown> = {}): void {
	fs.mkdirSync(ASSETS, { recursive: true });
	const record = {
		id,
		kind: "note",
		format: "md",
		title: `Legacy ${id.slice(0, 4)}`,
		content: "老的记录，字段不全也应该能读。",
		createdAt: "2026-11-01T00:00:00.000Z",
		updatedAt: "2026-11-01T00:00:00.000Z",
		version: 1,
		...overrides,
	};
	fs.writeFileSync(path.join(ASSETS, `${id}.json`), JSON.stringify(record));
}

describe("legacy records keep working", () => {
	before(() => {
		seedLegacy("11111111-1111-1111-1111-111111111111");
		seedLegacy("22222222-2222-2222-2222-222222222222", { courseId: "course-a", tags: ["浮力", "实验"] });
		invalidateIndex();
	});

	it("a folder of plain JSON files fills the index on first read", () => {
		const rows = listAssets();
		const ids = rows.map((row) => row.id);
		assert.ok(ids.includes("11111111-1111-1111-1111-111111111111"), "unclassified legacy record is listed");
		assert.ok(ids.includes("22222222-2222-2222-2222-222222222222"), "course legacy record is listed");
		const tagged = rows.find((row) => row.id === "22222222-2222-2222-2222-222222222222")!;
		assert.deepEqual(tagged.tags, ["浮力", "实验"]);
		assert.equal(tagged.courseId, "course-a");
		assert.ok(tagged.bytes > 0, "byte count is derived from the content");
	});

	it("the old filters still mean what they meant", () => {
		assert.deepEqual(
			listAssets({ courseId: "" }).map((row) => row.id),
			["11111111-1111-1111-1111-111111111111"],
			'"" is the unclassified pile',
		);
		assert.deepEqual(
			listAssets({ courseId: "course-a" }).map((row) => row.id),
			["22222222-2222-2222-2222-222222222222"],
		);
		assert.deepEqual(listAssets({ kind: "demo" }), []);
	});

	it("reads a legacy record whole, content included", () => {
		const asset = openAsset("22222222-2222-2222-2222-222222222222");
		assert.ok(asset);
		assert.equal(asset.content, "老的记录，字段不全也应该能读。");
	});
});

describe("asking the shelf questions", () => {
	before(() => {
		createAsset({
			kind: "demo",
			format: "html",
			title: "密度与浮力的交互演示",
			content: "<html><body>拖动方块，看它何时浮起来。</body></html>",
			courseId: "course-a",
		});
		createAsset({
			kind: "image",
			format: "png",
			title: "受力分析图",
			content: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
			courseId: "course-b",
		});
		createAsset({ kind: "note", format: "md", title: "课堂随手记", content: "# 今天的三个问题\n1. 为什么冰块会浮？" });
	});

	it("search matches a title, content, or tag substring", () => {
		const byTitle = pageAssets({ query: "浮力" });
		assert.ok(byTitle.total >= 2, "both the demo title and the legacy tag match");
		const byContent = pageAssets({ query: "冰块" });
		assert.equal(byContent.total, 1);
		assert.equal(byContent.rows[0]!.kind, "note");
		assert.equal(pageAssets({ query: "不可能出现的词" }).total, 0);
	});

	it("stats are one fixed shape whatever is on the shelf", () => {
		const stats = getShelfStats();
		assert.ok(stats);
		assert.equal(stats.total, 5);
		assert.ok(stats.bytes > 0);
		assert.equal(stats.unclassified, 2, "the legacy unclassified record plus the untitled-course note");
		assert.deepEqual(
			stats.courseTallies.map((course) => course.courseId).sort(),
			["course-a", "course-b"],
		);
		const text = shelfStatsText(shelfSummaryFrom(stats, (id) => `Course ${id.slice(0, 4)}`));
		assert.match(text, /^Shelf: 5 items/);
		assert.match(text, /By kind:/);
		assert.match(text, /By course:/);
	});

	it("a page is bounded, and says how much it is not showing", () => {
		const page = pageAssets({ limit: 2 });
		assert.equal(page.rows.length, 2);
		assert.equal(page.total, 5);
		const text = shelfPageText(context(), { action: "recent", limit: 2 });
		assert.match(text, /showing 2 of 5/);
		assert.match(text, /3 more not shown/);
	});

	it("the cap holds even when the model asks for a thousand rows", () => {
		for (let index = 0; index < 26; index += 1) {
			createAsset({ kind: "brief", format: "md", title: `批量 ${index}`, content: "批量测试内容" });
		}
		assert.equal(shelfLimit(1000), 20);
		assert.equal(shelfLimit(undefined), 5);
		const text = shelfPageText(context(), { action: "search", query: "批量", limit: 1000 });
		const rows = text.split("\n").filter((line) => line.includes(" · "));
		assert.equal(rows.length, 20, "at most 20 rows reach the model");
		assert.match(text, /of 26/);
	});

	it('"search" without a query is refused instead of dumping the shelf', () => {
		assert.throws(() => shelfPageText(context(), { action: "search" }), /needs a query/);
	});

	it("open returns the content, capped, with an honest truncation note", () => {
		const long = createAsset({ kind: "note", format: "md", title: "很长的笔记", content: "字".repeat(20_000) });
		assert.ok(long.ok);
		const { text } = shelfOpenText(context(), long.asset.id);
		assert.match(text, /很长的笔记 — note\/md/);
		assert.match(text, /truncated: 20000 characters/);
		assert.ok(text.length < 7_000, "the cap keeps a huge asset from eating the context");
	});

	it("open refuses an id that is not on the shelf", () => {
		assert.throws(() => shelfOpenText(context(), "33333333-3333-3333-3333-333333333333"), /No asset with id/);
	});

	it("an update is visible on the shelf immediately", () => {
		const created = createAsset({ kind: "note", format: "md", title: "旧标题", content: "内容" });
		assert.ok(created.ok);
		updateAsset(created.asset.id, { title: "新标题" });
		assert.equal(pageAssets({ query: "新标题" }).total, 1);
		assert.equal(pageAssets({ query: "旧标题" }).total, 0);
	});

	it("a deletion leaves the shelf", () => {
		const created = createAsset({ kind: "note", format: "md", title: "待删除", content: "内容" });
		assert.ok(created.ok);
		const before = getShelfStats()!.total;
		assert.equal(deleteAsset(created.asset.id), true);
		assert.equal(getShelfStats()!.total, before - 1);
		assert.equal(pageAssets({ query: "待删除" }).total, 0);
		assert.equal(openAsset(created.asset.id), null);
	});
});

describe("the shelf is a tool, not a dump", () => {
	it("is registered only when the composition root wired it", () => {
		const ctx = {
			chatId: "chat_shelf_test",
			chatStore: {} as never,
			jobStore: {} as never,
			spawn: () => {},
		};
		assert.ok(!("shelf" in createTeacherTools(ctx)), "no shelf, no tool");
		const withShelf = createTeacherTools({ ...ctx, shelf: context() });
		assert.ok("shelf" in withShelf);
		assert.equal(withShelf.shelf!.name, "shelf");
	});

	it("the tool answers the same question with the same shape at any size", () => {
		const stats = shelfStatsText(context().stats());
		const lines = stats.split("\n");
		assert.ok(lines.length <= 7, `fixed-size answer, got ${lines.length} lines`);
	});

	it("syncIndex reports what the folder holds", () => {
		assert.ok(syncIndex(true) > 0);
	});
});
