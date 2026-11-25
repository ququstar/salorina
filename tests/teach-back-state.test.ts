import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activeTeachBackOf, type TeachBackMessageLike } from "@/lib/teach-back-state";

function toolCallMsg(id: string, args: Record<string, unknown>): TeachBackMessageLike {
	return {
		role: "assistant",
		content: [{ type: "toolCall", id, name: "teach_back", arguments: args }],
	};
}

function userMsg(text: string): TeachBackMessageLike {
	return { role: "user", content: text };
}

describe("activeTeachBackOf (contract 4)", () => {
	it("returns active dock on start with hasRetell=false and committed keyPoints", () => {
		const state = activeTeachBackOf([
			toolCallMsg("tb-1", {
				topic: "C 数组行优先存储",
				phase: "start",
				keyPoints: [{ label: "连续内存" }, { label: "步长计算" }],
				followUps: ["先说说二维数组在内存里怎么排？"],
			}),
		]);
		assert.ok(state);
		assert.equal(state.toolCallId, "tb-1");
		assert.equal(state.hasRetell, false);
		assert.equal(state.input.topic, "C 数组行优先存储");
		assert.equal(state.input.keyPoints.length, 2);
		assert.equal(state.input.keyPoints[0]?.status, "pending");
	});

	it("marks hasRetell=true after learner replies and preserves/updates keyPoints on update", () => {
		const state = activeTeachBackOf([
			toolCallMsg("tb-1", {
				topic: "行优先存储",
				phase: "start",
				keyPoints: [{ label: "连续内存" }, { label: "步长计算" }],
			}),
			userMsg("内存里是一行接一行连续排的"),
			toolCallMsg("tb-2", {
				topic: "行优先存储",
				phase: "update",
				keyPoints: [
					{ label: "连续内存", status: "covered" },
					{ label: "步长计算", status: "missed" },
				],
				followUps: ["那跨行访问时偏移量怎么算？"],
			}),
		]);
		assert.ok(state);
		assert.equal(state.toolCallId, "tb-2");
		assert.equal(state.hasRetell, true);
		assert.equal(state.input.keyPoints[0]?.status, "covered");
		assert.equal(state.input.keyPoints[1]?.status, "missed");
		assert.deepEqual(state.input.followUps, ["那跨行访问时偏移量怎么算？"]);
	});

	it("closes the dock when phase is end", () => {
		const state = activeTeachBackOf([
			toolCallMsg("tb-1", { topic: "行优先存储", phase: "start", keyPoints: [{ label: "连续内存" }] }),
			toolCallMsg("tb-2", { topic: "行优先存储", phase: "end" }),
		]);
		assert.equal(state, null);
	});
});
