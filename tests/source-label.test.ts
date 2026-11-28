/**
 * Editorial source reference classification & domain formatting tests (salt 0.7.9).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isSourceLikeLink, sourceDomain } from "../lib/source-label.ts";

describe("sourceDomain", () => {
	it("extracts hostname and strips leading www.", () => {
		assert.equal(sourceDomain("https://www.wikipedia.org/wiki/Eigenvalue"), "wikipedia.org");
		assert.equal(sourceDomain("https://docs.python.org/3/library/math.html"), "docs.python.org");
	});

	it("handles malformed URLs gracefully", () => {
		assert.equal(sourceDomain("not-a-url"), "not-a-url");
	});
});

describe("isSourceLikeLink", () => {
	it("detects generic source labels in English and Chinese", () => {
		assert.equal(isSourceLikeLink("Source", "https://example.com/a"), true);
		assert.equal(isSourceLikeLink("来源", "https://example.com/a"), true);
		assert.equal(isSourceLikeLink("出处", "https://example.com/a"), true);
	});

	it("detects raw URLs, bare domains, and numeric footnote tags", () => {
		assert.equal(isSourceLikeLink("https://en.wikipedia.org/wiki/Matrix", "https://en.wikipedia.org/wiki/Matrix"), true);
		assert.equal(isSourceLikeLink("en.wikipedia.org", "https://en.wikipedia.org/wiki/Matrix"), true);
		assert.equal(isSourceLikeLink("[1]", "https://example.com/a"), true);
		assert.equal(isSourceLikeLink("2", "https://example.com/a"), true);
	});

	it("leaves ordinary prose anchor text untouched", () => {
		assert.equal(isSourceLikeLink("the spectral theorem", "https://en.wikipedia.org/wiki/Spectral_theorem"), false);
		assert.equal(isSourceLikeLink("线性变换的几何意义", "https://example.com/linear"), false);
	});
});
