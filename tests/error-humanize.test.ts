import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humanizeChatError } from "../lib/error-humanize.ts";

describe("humanizeChatError", () => {
	it("maps 503 and overloaded errors to calm Chinese and English copy with raw detail kept", () => {
		const zh = humanizeChatError("HTTP 503 Service Unavailable: upstream overloaded", "zh-CN");
		assert.equal(zh.headline, "老师这会儿累了，稍后再试");
		assert.equal(zh.detail, "HTTP 503 Service Unavailable: upstream overloaded");

		const en = humanizeChatError("model overloaded", "en");
		assert.match(en.headline, /busy right now/i);
	});

	it("maps 429 rate-limit errors", () => {
		const zh = humanizeChatError("429 Too Many Requests", "zh-CN");
		assert.equal(zh.headline, "提问太快啦，歇几秒再试");
	});

	it("maps network fetch failures", () => {
		const zh = humanizeChatError("TypeError: Failed to fetch", "zh-CN");
		assert.equal(zh.headline, "连不上老师了，检查一下网络或稍后重试");
	});

	it("falls back gently for unknown errors without dropping detail", () => {
		const zh = humanizeChatError("unexpected token in stream", "zh-CN");
		assert.equal(zh.headline, "这一步出了点小状况，可以点重试再试一次");
		assert.equal(zh.detail, "unexpected token in stream");
	});
});
