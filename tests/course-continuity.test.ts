import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCourseContinuityContext, type ContinuityChatSnapshot } from "@/src/server/continuity.ts";
import type { LhMessage } from "@/src/core/native-messages.ts";

function assistantMsg(text: string): LhMessage {
	return {
		id: "a1",
		role: "assistant",
		content: [{ type: "text", text }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "test",
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: "stop",
		timestamp: 1,
	} as LhMessage;
}

describe("buildCourseContinuityContext", () => {
	const chats: ContinuityChatSnapshot[] = [
		{ id: "c1", title: "特征值定义", courseId: "la", courseType: "teach", updatedAt: "2026-11-24T10:00:00Z", messages: [assistantMsg("本节推导了 Av = λv 的几何意义。")] },
		{ id: "c2", title: "对角化条件", courseId: "la", courseType: "feynman", updatedAt: "2026-11-25T09:00:00Z", messages: [assistantMsg("你已经清晰复述了 n 个线性无关特征向量的充要条件。")] },
		{ id: "c3", title: "当前新节", courseId: "la", courseType: "review", updatedAt: "2026-11-25T10:00:00Z", messages: [] },
		{ id: "other", title: "概率论", courseId: "prob", courseType: "teach", updatedAt: "2026-11-25T11:00:00Z", messages: [assistantMsg("不应串课")] },
	];

	it("returns undefined when disabled or without courseId", () => {
		assert.equal(buildCourseContinuityContext(chats, { currentChatId: "c3", courseId: "la", enabled: false }), undefined);
		assert.equal(buildCourseContinuityContext(chats, { currentChatId: "c3", enabled: true }), undefined);
	});

	it("injects recent prior sections from the same course only, excluding current and other courses", () => {
		const ctx = buildCourseContinuityContext(chats, { currentChatId: "c3", courseId: "la", courseName: "线性代数", enabled: true });
		assert.ok(ctx);
		assert.ok(ctx.includes("线性代数"));
		assert.ok(ctx.includes("对角化条件"));
		assert.ok(ctx.includes("特征值定义"));
		assert.ok(!ctx.includes("当前新节"));
		assert.ok(!ctx.includes("概率论"));
	});
});
