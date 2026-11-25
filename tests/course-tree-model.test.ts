import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCourseTreeModel } from "../lib/course-tree-model.ts";
import type { ChatListItem, CourseListItem } from "../src/core/index.ts";

const courses: CourseListItem[] = [
	{
		id: "c-math",
		name: "线性代数",
		createdAt: "2026-11-25T00:00:00Z",
		updatedAt: "2026-11-25T00:00:00Z",
		sections: 2,
	},
	{
		id: "c-empty",
		name: "数据结构",
		createdAt: "2026-11-25T00:00:00Z",
		updatedAt: "2026-11-25T00:00:00Z",
		sections: 0,
	},
];

const chats: ChatListItem[] = [
	{
		id: "s1",
		title: "特征值与几何直觉",
		createdAt: "2026-11-25T01:00:00Z",
		updatedAt: "2026-11-25T01:00:00Z",
		kind: "teach",
		courseId: "c-math",
		courseType: "teach",
		messageCount: 4,
		phase: "teach",
		pendingQuestion: false,
		pendingProblem: false,
		busy: false,
		compacting: false,
	},
	{
		id: "s2",
		title: "对角化专项刷题",
		createdAt: "2026-11-25T02:00:00Z",
		updatedAt: "2026-11-25T02:00:00Z",
		kind: "practice",
		courseId: "c-math",
		courseType: "practice",
		messageCount: 2,
		phase: "teach",
		pendingQuestion: false,
		pendingProblem: false,
		busy: false,
		compacting: false,
	},
	{
		id: "s3",
		title: "孤立会话",
		createdAt: "2026-11-25T03:00:00Z",
		updatedAt: "2026-11-25T03:00:00Z",
		kind: "teach",
		courseId: "missing-course",
		courseType: "teach",
		messageCount: 1,
		phase: "probe",
		pendingQuestion: false,
		pendingProblem: false,
		busy: false,
		compacting: false,
	},
];

describe("buildCourseTreeModel", () => {
	it("groups chats by courseId, shows empty courses when no query, and places orphaned chats in unclassified", () => {
		const m = buildCourseTreeModel(courses, chats, "full", "");
		assert.equal(m.groups.length, 2);
		assert.deepEqual(
			m.groups[0]!.sections.map((s) => s.id),
			["s1", "s2"],
		);
		assert.equal(m.groups[1]!.sections.length, 0);
		assert.deepEqual(
			m.unclassified.map((s) => s.id),
			["s3"],
		);
		assert.equal(m.otherPreset.length, 0);
	});

	it("preserves non-preset chats in otherPreset without losing any session", () => {
		const m = buildCourseTreeModel(courses, chats, "drill-review", "");
		assert.deepEqual(
			m.groups[0]!.sections.map((s) => s.id),
			["s2"],
		);
		assert.equal(m.unclassified.length, 0);
		assert.deepEqual(
			m.otherPreset.map((s) => s.id),
			["s1", "s3"],
		);
	});

	it("matches by course name and hides unrelated empty courses during search", () => {
		const m = buildCourseTreeModel(courses, chats, "full", "线性");
		assert.equal(m.groups.length, 1);
		assert.equal(m.groups[0]!.course.id, "c-math");
		assert.equal(m.groups[0]!.sections.length, 2);
		assert.equal(m.unclassified.length, 0);
	});
});
