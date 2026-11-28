/**
 * Fence usage counting: the tally is what tells us whether the router and the
 * doctrine are working, so the counting itself has to be boring and exact.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FENCE_LANGUAGES, countFences, countSession, messageTextForCounts } from "../src/core/fence-usage.ts";

describe("counting fences", () => {
	it("counts opening fences by language, not closings", () => {
		const text = [
			"Here is a curve:",
			"```chart",
			'{ "series": [{ "fn": "x" }] }',
			"```",
			"and then:",
			"```mermaid",
			"graph TD; A-->B",
			"```",
		].join("\n");
		assert.deepEqual(countFences(text), { chart: 1, mermaid: 1 });
	});

	it("ignores languages the product does not render", () => {
		assert.deepEqual(countFences("```python\nprint(1)\n```"), {});
	});

	it("counts a bare fence as nothing and keeps state straight after it", () => {
		const text = ["```", "plain code", "```", "```chart", "{}", "```"].join("\n");
		assert.deepEqual(countFences(text), { chart: 1 });
	});

	it("does not double-count inside a fence body", () => {
		const text = ["```surface3d", "{ \"surface\": {} }", "```", "tail ```chart"] .join("\n");
		assert.deepEqual(countFences(text), { surface3d: 1 }, "an unclosed fence swallows what follows, as markdown does");
	});

	it("knows every routed language", () => {
		for (const language of FENCE_LANGUAGES) {
			const counts = countFences("```" + language + "\nbody\n```");
			assert.equal(counts[language], 1, language);
		}
	});
});

describe("tallying one transcript", () => {
	const messages = [
		{ role: "user", content: "draw me a curve" },
		{ role: "assistant", content: [{ type: "text", text: "```chart\n{}\n```" }] },
		{ role: "assistant", content: "```chart\n{}\n```\nthen\n```geometry\n{}\n```" },
		{ role: "assistant", content: [{ type: "toolCall", name: "quiz" }] },
		{ role: "user", content: "thanks" },
	];

	it("counts the teacher's fences only", () => {
		const usage = countSession(messages);
		assert.deepEqual(usage.counts, { chart: 2, geometry: 1 });
		assert.equal(usage.messages, 2);
	});

	it("reads text parts and plain strings the same way", () => {
		assert.equal(messageTextForCounts({ content: "hello" }), "hello");
		assert.equal(messageTextForCounts({ content: [{ type: "text", text: "hi" }] }), "hi");
		assert.equal(messageTextForCounts({ content: [{ type: "toolCall" }] }), "");
		assert.equal(messageTextForCounts(null), "");
	});

	it("is empty for a session that never drew anything", () => {
		assert.deepEqual(countSession([{ role: "assistant", content: "just prose" }]), { counts: {}, messages: 1 });
	});
});
