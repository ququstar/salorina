import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { collectReviewItemsFromChats, type ReviewChatSnapshot } from "@/src/server/review.ts";
import type { LhMessage } from "@/src/core/native-messages.ts";

describe("collectReviewItemsFromChats", () => {
	const chats: ReviewChatSnapshot[] = [
		{
			id: "chat-1",
			title: "线性代数 · 第一节",
			courseId: "course-a",
			updatedAt: "2026-11-25T10:00:00.000Z",
			messages: [
				{
					id: "m1",
					role: "assistant",
					content: [
						{ type: "toolCall", id: "tc-p1", name: "problem", arguments: { statement: "求矩阵 A 的特征值" } },
						{
							type: "toolCall",
							id: "tc-c1",
							name: "conclude",
							arguments: { outcome: "surrendered", verdict: "行列式展开算错符号", rung: "R3", missClass: "execution", retest: true },
						},
					],
					api: "anthropic-messages",
					provider: "anthropic",
					model: "test",
					usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
					stopReason: "toolUse",
					timestamp: 1,
				} as LhMessage,
				{
					id: "m2",
					role: "toolResult",
					toolCallId: "tc-q1",
					toolName: "quiz",
					content: [{ type: "text", text: "{}" }],
					details: { kind: "quiz", questionText: "实对称矩阵特征值必为实数？", correct: false, dontKnow: false, explanation: "由共轭转置内积可证", answers: [], answeredAt: "2026-11-25T10:00:00.000Z" },
					isError: false,
					timestamp: 2,
				} as unknown as LhMessage,
			],
		},
		{
			id: "chat-2",
			title: "概率论 · 复盘",
			courseId: "course-b",
			updatedAt: "2026-11-25T11:00:00.000Z",
			messages: [
				{
					id: "m3",
					role: "user",
					content: 'Review deck completed.\n[[LH_REVIEW_SUMMARY:{"toolCallId":"rd1","title":"贝叶斯","results":[{"id":"c1","front":"全概率公式条件？","back":"完备事件组","rating":"forgot","ms":5000}]}]]',
					timestamp: 3,
				} as LhMessage,
			],
		},
	];

	it("aggregates practice, quiz, and review_deck misses with urgent items prioritized", () => {
		const all = collectReviewItemsFromChats(chats);
		assert.equal(all.total, 3);
		assert.equal(all.urgentCount, 2);
		assert.equal(all.items[0]?.source, "deck");
		assert.equal(all.items[1]?.source, "practice");
		assert.equal(all.items[2]?.source, "quiz");
	});

	it("filters by courseId accurately", () => {
		const courseA = collectReviewItemsFromChats(chats, { courseId: "course-a" });
		assert.equal(courseA.total, 2);
		assert.ok(courseA.items.every((item) => item.courseId === "course-a"));
	});
});
