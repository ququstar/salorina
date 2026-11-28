import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildExportMarkdown,
	buildOrganizeMaterials,
	createInitialOrganizeState,
	enterOrganizeAction,
	formatCollapsedMasterSummary,
	formatOrganizeComparePayload,
	formatOrganizeSideAskPayload,
	formatOrganizeStartPayload,
	isTeacherDraftMasked,
	nextMasterExpandedOnScroll,
	ORGANIZE_COLLAPSE_DIST,
	ORGANIZE_EXPAND_DIST,
	startOrganizeSynthesis,
	unlockTeacherComparison,
} from "../lib/organize-workbench.ts";
import type { AssetListItem, ChatListItem } from "../src/core/index.ts";

const sampleChats: ChatListItem[] = [
	{
		id: "chat-cur",
		title: "Current Organize",
		kind: "teach",
		courseType: "organize",
		courseId: "course-1",
		messageCount: 1,
		createdAt: "2026-11-28T10:00:00Z",
		updatedAt: "2026-11-28T10:00:00Z",
	} as ChatListItem,
	{
		id: "chat-teach-1",
		title: "第一讲：特征值与特征向量",
		kind: "teach",
		courseType: "teach",
		courseId: "course-1",
		messageCount: 14,
		createdAt: "2026-11-26T10:00:00Z",
		updatedAt: "2026-11-26T12:00:00Z",
	} as ChatListItem,
	{
		id: "chat-practice-1",
		title: "习题：对角化判定",
		kind: "practice",
		courseType: "practice",
		courseId: "course-1",
		messageCount: 8,
		createdAt: "2026-11-27T10:00:00Z",
		updatedAt: "2026-11-27T12:00:00Z",
	} as ChatListItem,
	{
		id: "chat-other-course",
		title: "Other course lecture",
		kind: "teach",
		courseType: "teach",
		courseId: "course-2",
		messageCount: 5,
		createdAt: "2026-11-28T09:00:00Z",
		updatedAt: "2026-11-28T09:00:00Z",
	} as ChatListItem,
];

const sampleAssets: AssetListItem[] = [
	{
		id: "asset-demo-1",
		kind: "demo",
		format: "html",
		title: "二维线性变换特征方向交互演示",
		courseId: "course-1",
		createdAt: "2026-11-27T08:00:00Z",
		updatedAt: "2026-11-27T08:00:00Z",
		tags: ["eigenvector", "2d"],
		bytes: 2048,
	},
	{
		id: "asset-note-1",
		kind: "note",
		format: "md",
		title: "行列式几何意义笔记",
		courseId: "course-1",
		createdAt: "2026-11-26T08:00:00Z",
		updatedAt: "2026-11-26T08:00:00Z",
		bytes: 512,
	},
];

describe("organize workbench model", () => {
	it("partitions lectures (teach first, excluding current chat), visuals, notes, and external files", () => {
		const buckets = buildOrganizeMaterials({
			chats: sampleChats,
			assets: sampleAssets,
			externalFiles: [
				{
					id: "ext-1",
					title: "paper-outline.md",
					content: "A".repeat(400),
					updatedAt: "2026-11-28T11:00:00Z",
				},
			],
			courseId: "course-1",
			currentChatId: "chat-cur",
		});

		assert.equal(buckets.lectures.length, 2);
		assert.equal(buckets.lectures[0]!.refId, "chat-teach-1");
		assert.equal(buckets.lectures[1]!.refId, "chat-practice-1");
		assert.equal(buckets.visuals.length, 1);
		assert.equal(buckets.visuals[0]!.refId, "asset-demo-1");
		assert.equal(buckets.notes.length, 1);
		assert.equal(buckets.notes[0]!.refId, "asset-note-1");
		assert.equal(buckets.external.length, 1);
		assert.ok(buckets.external[0]!.summary.length <= 165);
	});

	it("enforces physical spoiler lock until learner submits draft", () => {
		const init = createInitialOrganizeState("特征值整理");
		assert.equal(init.stage, "selecting");
		assert.equal(isTeacherDraftMasked(init), false);

		const locked = startOrganizeSynthesis(init, 2, "特征值与对角化整理");
		assert.equal(locked.stage, "learner-draft");
		assert.equal(locked.teacherRevealed, false);
		assert.equal(locked.startedAtIndex, 2);
		assert.equal(isTeacherDraftMasked(locked), true);

		const revealed = unlockTeacherComparison(
			locked,
			"特征向量是变换后方向不变的非零向量；可对角化需要足够多线性无关特征向量。",
			"## 特征值与对角化\n\n1. 定义与几何意义\n2. 相似对角化充要条件",
		);
		assert.equal(revealed.stage, "compare-edit");
		assert.equal(revealed.teacherRevealed, true);
		assert.equal(isTeacherDraftMasked(revealed), false);
		assert.ok(revealed.finalDoc.includes("相似对角化充要条件"));
	});

	it("keeps start, side-ask, and compare payloads compact and on-demand indexed", () => {
		const buckets = buildOrganizeMaterials({
			chats: sampleChats,
			assets: sampleAssets,
			externalFiles: [
				{
					id: "ext-huge",
					title: "huge-book.md",
					content: "X".repeat(12000),
					updatedAt: "2026-11-28T11:00:00Z",
				},
			],
			courseId: "course-1",
			currentChatId: "chat-cur",
		});

		const startPayload = formatOrganizeStartPayload({
			selectedMaterials: [buckets.lectures[0]!, buckets.visuals[0]!, buckets.external[0]!],
			instruction: "做成对比表加边界清单",
			locale: "zh-CN",
		});
		assert.ok(startPayload.includes("asset:asset-demo-1"));
		assert.ok(startPayload.includes("chat:chat-teach-1"));
		assert.ok(startPayload.length <= 2000);

		const sidePayload = formatOrganizeSideAskPayload({
			material: buckets.visuals[0]!,
			question: "这个二维演示里剪切变换为什么没有两个特征方向？",
			locale: "zh-CN",
		});
		assert.ok(sidePayload.includes("单点侧问"));
		assert.ok(sidePayload.includes("asset:asset-demo-1"));

		const comparePayload = formatOrganizeComparePayload({
			learnerDraft: "我只记得特征值求法，忘了代数重数和几何重数的区别。",
			followUp: "帮我补一栏两者的对比",
			locale: "zh-CN",
		});
		assert.ok(comparePayload.includes("代数重数"));
		assert.ok(comparePayload.includes("帮我补一栏两者的对比"));
	});

	it("exports clean markdown including learner draft and material references", () => {
		const buckets = buildOrganizeMaterials({
			chats: sampleChats,
			assets: sampleAssets,
			externalFiles: [],
			courseId: "course-1",
			currentChatId: "chat-cur",
		});
		const md = buildExportMarkdown({
			title: "特征值速查表",
			finalDoc: "## 核心定义\n\n$Av = \\lambda v$",
			learnerDraft: "方向不变的向量。",
			selectedMaterials: [buckets.lectures[0]!, buckets.visuals[0]!],
		});
		assert.ok(md.startsWith("# 特征值速查表"));
		assert.ok(md.includes("## 我的初始脉络"));
		assert.ok(md.includes("二维线性变换特征方向交互演示"));
	});

	it("applies scroll-away hysteresis and preserves manual collapse", () => {
		// Inside dead band while expanded -> stays expanded
		assert.deepEqual(
			nextMasterExpandedOnScroll({
				expanded: true,
				scrollTop: ORGANIZE_COLLAPSE_DIST,
				suppressed: false,
				collapsedByScroll: false,
			}),
			{ expanded: true, collapsedByScroll: false },
		);

		// Past COLLAPSE_DIST -> collapses and marks collapsedByScroll
		assert.deepEqual(
			nextMasterExpandedOnScroll({
				expanded: true,
				scrollTop: ORGANIZE_COLLAPSE_DIST + 1,
				suppressed: false,
				collapsedByScroll: false,
			}),
			{ expanded: false, collapsedByScroll: true },
		);

		// Suppressed (focused/dictating/side-ask) -> never collapses on scroll
		assert.deepEqual(
			nextMasterExpandedOnScroll({
				expanded: true,
				scrollTop: 300,
				suppressed: true,
				collapsedByScroll: false,
			}),
			{ expanded: true, collapsedByScroll: false },
		);

		// Returning within dead band (16..96) while collapsed by scroll -> stays collapsed
		assert.deepEqual(
			nextMasterExpandedOnScroll({
				expanded: false,
				scrollTop: ORGANIZE_EXPAND_DIST,
				suppressed: false,
				collapsedByScroll: true,
			}),
			{ expanded: false, collapsedByScroll: true },
		);

		// Returning below EXPAND_DIST while collapsed by scroll -> auto-expands
		assert.deepEqual(
			nextMasterExpandedOnScroll({
				expanded: false,
				scrollTop: ORGANIZE_EXPAND_DIST - 1,
				suppressed: false,
				collapsedByScroll: true,
			}),
			{ expanded: true, collapsedByScroll: false },
		);

		// Manual collapse (collapsedByScroll=false) stays collapsed even at scrollTop=0
		assert.deepEqual(
			nextMasterExpandedOnScroll({
				expanded: false,
				scrollTop: 0,
				suppressed: false,
				collapsedByScroll: false,
			}),
			{ expanded: false, collapsedByScroll: false },
		);
	});

	it("formats collapsed master summary and enter/stop precedence", () => {
		assert.ok(formatCollapsedMasterSummary("  整理对比表  ", 2, true).includes("整理对比表"));
		assert.ok(formatCollapsedMasterSummary("", 3, true).includes("3"));
		assert.ok(formatCollapsedMasterSummary("", 0, false).toLowerCase().includes("expand"));

		assert.equal(enterOrganizeAction({ busy: true, canSend: false, hasStop: true }), "stop");
		assert.equal(enterOrganizeAction({ busy: true, canSend: false, hasStop: false }), "none");
		assert.equal(enterOrganizeAction({ busy: true, canSend: true, hasStop: true }), "send");
		assert.equal(enterOrganizeAction({ busy: false, canSend: true, hasStop: true }), "send");
		assert.equal(enterOrganizeAction({ busy: false, canSend: false, hasStop: true }), "none");
	});
});
