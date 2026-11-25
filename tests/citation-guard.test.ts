import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decideCitationAction, isHttpExternalUrl, isSameOriginUrl } from "../lib/citation-guard.ts";

describe("citation-guard", () => {
	it("rejects localhost and non-http protocols as external URLs", () => {
		assert.equal(isHttpExternalUrl("https://ocw.mit.edu/courses/18-06/"), true);
		assert.equal(isHttpExternalUrl("http://localhost:3123/chat/1"), false);
		assert.equal(isHttpExternalUrl("http://127.0.0.1:47811"), false);
		assert.equal(isHttpExternalUrl("javascript:alert(1)"), false);
	});

	it("matches same-origin URLs accurately", () => {
		assert.equal(
			isSameOriginUrl("https://example.com/a", "https://example.com/b/c?x=1"),
			true,
		);
		assert.equal(
			isSameOriginUrl("https://example.com/a", "https://other.example.org/a"),
			false,
		);
	});

	it("allows embedding when embeddable and same-origin, isolates cross-origin or blocked hosts", () => {
		const ok = decideCitationAction("https://example.com/start", {
			embeddable: true,
			finalUrl: "https://example.com/final",
		});
		assert.equal(ok.mode, "embed");

		const blocked = decideCitationAction("https://github.com/org/repo", {
			embeddable: false,
			finalUrl: "https://github.com/org/repo",
			reason: "这个站点禁止被嵌进任何页面",
		});
		assert.equal(blocked.mode, "isolate");
		assert.equal(blocked.reason, "这个站点禁止被嵌进任何页面");

		const crossOrigin = decideCitationAction("https://example.com/go", {
			embeddable: true,
			finalUrl: "https://redirected.org/landing",
		});
		assert.equal(crossOrigin.mode, "isolate");
	});
});
