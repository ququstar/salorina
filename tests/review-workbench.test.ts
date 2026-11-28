/**
 * Unit tests for Salorina 0.8 Review Workbench pure logic:
 * - Material tree grouping (notes / lessons / visuals / external)
 * - Waterfall viewport collision clamping + preview side flip
 * - Context-budgeted point-to-ask turn payload formatting
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildReviewMaterialTree,
	computeWaterfallPlacement,
	formatReviewTurnPayload,
	splitDeskBlocks,
} from "../lib/review-workbench.ts";
import type { AssetListItem, ChatListItem } from "../src/core/index.ts";

describe("buildReviewMaterialTree", () => {
	const assets: AssetListItem[] = [
		{
			id: "a1",
			kind: "brief",
			format: "md",
			title: "Eigenvalue derivation notes",
			courseId: "course-1",
			createdAt: "2026-11-26T10:00:00Z",
			updatedAt: "2026-11-26T10:00:00Z",
			bytes: 128,
		},
		{
			id: "a2",
			kind: "demo",
			format: "html",
			title: "Symmetric matrix 3D bowl",
			courseId: "course-1",
			createdAt: "2026-11-27T10:00:00Z",
			updatedAt: "2026-11-27T10:00:00Z",
			bytes: 256,
		},
		{
			id: "a3",
			kind: "brief",
			format: "md",
			title: "Other course note",
			courseId: "course-2",
			createdAt: "2026-11-27T12:00:00Z",
			updatedAt: "2026-11-27T12:00:00Z",
			bytes: 64,
		},
	];

	const chats: ChatListItem[] = [
		{
			id: "chat-old",
			title: "Orthogonal diagonalization",
			kind: "teach",
			courseId: "course-1",
			courseType: "teach",
			createdAt: "2026-11-25T10:00:00Z",
			updatedAt: "2026-11-25T12:00:00Z",
			messageCount: 14,
			phase: "teach",
			busy: false,
			compacting: false,
			pendingQuestion: false,
			pendingProblem: false,
		},
		{
			id: "chat-cur",
			title: "Current review",
			kind: "teach",
			courseId: "course-1",
			courseType: "review",
			createdAt: "2026-11-28T10:00:00Z",
			updatedAt: "2026-11-28T12:00:00Z",
			messageCount: 0,
			phase: "teach",
			busy: false,
			compacting: false,
			pendingQuestion: false,
			pendingProblem: false,
		},
	];

	it("partitions notes, visuals, prior lessons, and external drafts while filtering by course and excluding current chat", () => {
		const tree = buildReviewMaterialTree({
			assets,
			chats,
			externalFiles: [
				{
					id: "ext-1",
					title: "handwritten.png",
					imageDataUrl: "data:image/png;base64,AAAA",
					updatedAt: "2026-11-28T18:00:00Z",
				},
			],
			courseId: "course-1",
			currentChatId: "chat-cur",
		});

		assert.equal(tree.notes.total, 1);
		assert.equal(tree.notes.groups[0]!.items[0]!.refId, "a1");
		assert.equal(tree.visuals.total, 1);
		assert.equal(tree.visuals.groups[0]!.items[0]!.refId, "a2");
		assert.equal(tree.lessons.total, 1);
		assert.equal(tree.lessons.groups[0]!.items[0]!.refId, "chat-old");
		assert.equal(tree.external.total, 1);
		assert.equal(tree.external.groups[0]!.items[0]!.title, "handwritten.png");
	});
});

describe("computeWaterfallPlacement", () => {
	it("left-aligns and opens preview on the right when triggered from the left side", () => {
		const placed = computeWaterfallPlacement({
			anchorLeft: 320,
			anchorRight: 410,
			viewportWidth: 1440,
			panelWidth: 280,
			previewWidth: 260,
		});
		assert.equal(placed.panelLeft, 320);
		assert.equal(placed.previewSide, "right");
	});

	it("clamps leftward and flips preview to the left when triggered near the right edge", () => {
		const placed = computeWaterfallPlacement({
			anchorLeft: 1280,
			anchorRight: 1380,
			viewportWidth: 1440,
			panelWidth: 280,
			previewWidth: 260,
			margin: 12,
		});
		assert.equal(placed.panelLeft, 1440 - 280 - 12);
		assert.equal(placed.previewSide, "left");
	});

	it("never drops below left margin on very narrow viewports", () => {
		const placed = computeWaterfallPlacement({
			anchorLeft: 200,
			anchorRight: 260,
			viewportWidth: 280,
			panelWidth: 280,
			previewWidth: 220,
			margin: 12,
		});
		assert.equal(placed.panelLeft, 12);
	});
});

describe("formatReviewTurnPayload & splitDeskBlocks", () => {
	it("formats point-to-ask anchor and enabled context sources within budget", () => {
		const payload = formatReviewTurnPayload({
			anchor: {
				mode: "explain",
				materialId: "asset:a1",
				materialTitle: "推导笔记",
				excerpt: "(Av1)^T v2 = v1^T A^T v2 = v1^T (A v2)",
				blockIndex: 2,
			},
			attachedSources: [
				{ id: "asset:a1", title: "推导笔记", sourceKind: "asset", refId: "a1", enabled: true },
				{ id: "chat:c1", title: "11-25 讲课", sourceKind: "chat", refId: "c1", enabled: false },
			],
			locale: "zh-CN",
		});
		assert.match(payload, /复盘 · 讲讲/);
		assert.match(payload, /第 3 段/);
		assert.match(payload, /\[asset:a1\] 推导笔记/);
		assert.doesNotMatch(payload, /11-25 讲课/);
		assert.ok(payload.length <= 1800);
	});

	it("splits markdown into addressable blocks without breaking fenced code", () => {
		const blocks = splitDeskBlocks("First paragraph\n\n```chart\n{\n\n}\n```\n\nThird block");
		assert.equal(blocks.length, 3);
		assert.match(blocks[1]!, /^```chart/);
	});
});
