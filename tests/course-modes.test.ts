import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ALL_SHELF_TABS,
	COURSE_MODE_SPECS,
	ORDERED_COURSE_MODES,
	ORDERED_STUDY_PRESETS,
	getCourseModeSpec,
	getPresetSpec,
	getVisibleShelfTabs,
	isCourseTypeInPreset,
	partitionByPreset,
} from "../lib/course-modes.ts";
import { COURSE_TYPES } from "../src/core/courses.ts";

describe("course-modes — declarative class kinds and presets", () => {
	it("covers every CourseType from src/core/courses.ts", () => {
		for (const type of COURSE_TYPES) {
			assert.ok(COURSE_MODE_SPECS[type], `missing spec for ${type}`);
			assert.equal(getCourseModeSpec(type).type, type);
		}
		assert.equal(ORDERED_COURSE_MODES.length, COURSE_TYPES.length);
	});

	it("reserves pipeline slots for hands-on and review without mutating Phase3", () => {
		assert.equal(COURSE_MODE_SPECS["hands-on"].status, "slot");
		assert.equal(COURSE_MODE_SPECS["hands-on"].dockKind, "lab");
		assert.equal(COURSE_MODE_SPECS.review.status, "ready");
		assert.equal(COURSE_MODE_SPECS.review.dockKind, "review");
		assert.equal(COURSE_MODE_SPECS.feynman.status, "ready");
		assert.equal(COURSE_MODE_SPECS.feynman.dockKind, "feynman");
	});

	it("drill-review preset narrows surface entry points to practice + review and shelf to review-desk + folder", () => {
		const spec = getPresetSpec("drill-review");
		assert.deepEqual(spec.courseTypes, ["practice", "review"]);
		assert.deepEqual(getVisibleShelfTabs("drill-review"), ["review-desk", "folder"]);
		assert.equal(isCourseTypeInPreset("practice", "drill-review"), true);
		assert.equal(isCourseTypeInPreset("teach", "drill-review"), false);
		assert.equal(isCourseTypeInPreset(undefined, "drill-review"), false);
	});

	it("partitionByPreset preserves out-of-preset history in hidden without dropping any item", () => {
		const sessions = [
			{ id: "1", courseType: "teach" as const },
			{ id: "2", courseType: "practice" as const },
			{ id: "3", courseType: "review" as const },
			{ id: "4", courseType: "feynman" as const },
			{ id: "5" },
		];
		const { visible, hidden } = partitionByPreset(sessions, "drill-review");
		assert.deepEqual(
			visible.map((s) => s.id),
			["2", "3"],
		);
		assert.deepEqual(
			hidden.map((s) => s.id),
			["1", "4", "5"],
		);
		assert.equal(visible.length + hidden.length, sessions.length);
	});

	it("minimal preset hides course tree and all right-shelf drawers while keeping 5 presets ordered", () => {
		assert.equal(ORDERED_STUDY_PRESETS.length, 5);
		assert.equal(getPresetSpec("minimal").showCourseTree, false);
		assert.deepEqual(getVisibleShelfTabs("minimal"), []);
		assert.deepEqual(getVisibleShelfTabs("full"), ALL_SHELF_TABS);
	});
});
