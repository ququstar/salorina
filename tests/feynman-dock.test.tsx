import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FeynmanDock, type FeynmanDockInput } from "../components/feynman-dock.tsx";

const startInput: FeynmanDockInput = {
	topic: "特征值与不变方向",
	phase: "start",
	keyPoints: [
		{ id: "k1", label: "矩阵作用后方向不变", status: "pending" },
		{ id: "k2", label: "缩放倍数即特征值", status: "pending" },
	],
	followUps: ["如果矩阵是纯旋转呢？"],
};

describe("FeynmanDock", () => {
	it("folds keyPoints before the first retell submission (anti-spoiler)", () => {
		const html = renderToStaticMarkup(
			<FeynmanDock
				callId="tb-1"
				input={startInput}
				expanded={true}
				onExpand={() => {}}
				onSubmit={() => {}}
			/>,
		);
		assert.ok(html.includes('data-testid="feynman-keypoints-locked"'));
		assert.ok(!html.includes("矩阵作用后方向不变"), "spoiler key point must stay hidden before first retell");
	});

	it("unlocks keyPoints in update phase and keeps expanded DOM mounted when collapsed", () => {
		const html = renderToStaticMarkup(
			<FeynmanDock
				callId="tb-2"
				input={{ ...startInput, phase: "update" }}
				expanded={false}
				onExpand={() => {}}
				onSubmit={() => {}}
			/>,
		);
		assert.ok(html.includes('data-testid="feynman-dock-bar"'));
		assert.ok(html.includes("hidden=\"\""), "expanded form stays mounted via hidden attribute");
		assert.ok(html.includes("矩阵作用后方向不变"));
	});
});
