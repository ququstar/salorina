import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPaper, parseBlocks } from "../src/core/paper.ts";
import { renderPaperHtml } from "../src/core/paper-html.ts";

describe("paper spec (organize final draft → print layout)", () => {
	it("parses headings, bullets, callouts and rules into blocks", () => {
		const blocks = parseBlocks(
			[
				"# 特征值整理",
				"",
				"## 核心",
				"特征值是**方向不变**的伸缩因子。",
				"",
				"- 特征值 λ",
				"- 特征向量 v",
				"",
				"> 易错：λ 可以是 0，v 不能是 0。",
				"",
				"---",
			].join("\n"),
		);
		assert.equal(blocks[0]?.kind, "heading");
		assert.equal(blocks.filter((b) => b.kind === "heading").length, 2);
		const list = blocks.find((b) => b.kind === "list");
		assert.ok(list && list.kind === "list" && !list.ordered);
		assert.deepEqual(list.kind === "list" ? list.items : [], ["特征值 λ", "特征向量 v"]);
		const callout = blocks.find((b) => b.kind === "callout");
		assert.ok(callout && callout.kind === "callout" && callout.text.startsWith("易错"));
		assert.ok(blocks.some((b) => b.kind === "rule"));
		// Inline emphasis is flattened: paper typography owns the styling.
		const paragraph = blocks.find((b) => b.kind === "paragraph");
		assert.ok(paragraph && paragraph.kind === "paragraph" && !paragraph.text.includes("**"));
	});

	it("uses the H1 as the title and keeps it out of the body", () => {
		const spec = buildPaper("# 二次函数\n\n开口方向由 a 决定。");
		assert.equal(spec.title, "二次函数");
		assert.equal(spec.mode, "one");
		assert.ok(!spec.blocks.some((b) => b.kind === "heading" && b.level === 1));
	});

	it("an explicit title wins over the heading", () => {
		const spec = buildPaper("# 旧标题\n\n正文", { title: "我起的名字" });
		assert.equal(spec.title, "我起的名字");
	});

	it("drops trailing detail for the one-page mode but never for a handout", () => {
		const body = Array.from({ length: 40 }, (_, i) => `## 第 ${i + 1} 节\n\n${"内容".repeat(80)}`).join("\n\n");
		const one = buildPaper(`# 长稿\n\n${body}`);
		assert.ok(one.dropped > 0, "the one-page mode sheds content");
		assert.ok(one.blocks.length > 3, "but never collapses to nothing");
		const handout = buildPaper(`# 长稿\n\n${body}`, { mode: "handout" });
		assert.equal(handout.dropped, 0);
		assert.ok(handout.blocks.length > one.blocks.length);
	});

	it("renders a self-contained A4 document with the title escaped", () => {
		const html = renderPaperHtml(buildPaper("# <script>坏标题</script>\n\n正文"));
		assert.match(html, /@page \{ size: A4/);
		assert.match(html, /Salorina/);
		assert.ok(!html.includes("<script>坏标题"), "markup in the draft cannot reach the document");
		assert.match(html, /&lt;script&gt;/);
	});
});
