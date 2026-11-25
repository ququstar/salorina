import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
	activeReviewDeckOf,
	formatReviewDeckSubmission,
	parseReviewDeckSubmission,
	type ReviewDeckMessageLike,
} from "@/lib/review-deck-state";

function deckCall(id: string, args: Record<string, unknown>): ReviewDeckMessageLike {
	return {
		role: "assistant",
		content: [{ type: "toolCall", id, name: "review_deck", arguments: args }],
	};
}

describe("review-deck-state (contract 7)", () => {
	it("extracts active review_deck and closes once learner submits", () => {
		const call = deckCall("rd-1", {
			title: "特征值复习",
			cards: [
				{ id: "c1", front: "相似矩阵的特征值关系？", back: "完全相同", mistakeHint: "特征向量会变" },
				{ id: "c2", front: "实对称矩阵不同特征值对应的特征向量？", back: "彼此正交" },
			],
		});
		const open = activeReviewDeckOf([call]);
		assert.ok(open);
		assert.equal(open.toolCallId, "rd-1");
		assert.equal(open.input.cards.length, 2);
		assert.equal(open.input.cards[0]?.mistakeHint, "特征向量会变");

		const closed = activeReviewDeckOf([call, { role: "user", content: "done" }]);
		assert.equal(closed, null);
	});

	it("round-trips compact review submission cleanly for both model and ReviewSummaryCard", () => {
		const raw = formatReviewDeckSubmission({
			toolCallId: "rd-1",
			title: "特征值复习",
			results: [
				{ id: "c1", front: "相似矩阵特征值", back: "相同", rating: "solid", ms: 4200 },
				{ id: "c2", front: "实对称正交性", back: "正交", mistakeHint: "易漏实对称条件", rating: "forgot", ms: 8100, note: "忘了前提" },
			],
		});
		assert.ok(raw.includes("1 solid, 0 fuzzy, 1 forgot"));
		const parsed = parseReviewDeckSubmission(raw);
		assert.ok(parsed);
		assert.equal(parsed.title, "特征值复习");
		assert.equal(parsed.results.length, 2);
		assert.equal(parsed.results[1]?.rating, "forgot");
		assert.equal(parsed.results[1]?.note, "忘了前提");
	});
});
