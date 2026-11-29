/**
 * The per-course tool trim (salt fork, contract 7).
 *
 * The point of these tests is the SHAPE of each lesson's registry, not the
 * implementation: a feynman lesson that can still quiz is a bug you only
 * notice after the model pulls the mic back from the student.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { trimForCourseType } from "../src/agent/tools.ts";
import { courseSwitchText } from "../src/agent/course-strategy.ts";
import { courseSwitchFrom, forgetCourseSwitchState } from "../src/server/course-switch.ts";

/** A stand-in registry with every name the trims care about. */
function registry(): Record<string, AgentTool<any>> {
	const names = [
		"quiz",
		"explain",
		"teach_back",
		"review_deck",
		"ask_user_question",
		"read",
		"demo",
		"visual",
		"research",
	];
	const tools: Record<string, AgentTool<any>> = {};
	for (const name of names) {
		// The trim only reads keys, so a castable stub is enough.
		tools[name] = { name, label: name } as unknown as AgentTool<any>;
	}
	return tools;
}

const keys = (tools: Record<string, AgentTool<any>>) => Object.keys(tools).sort();

describe("trimForCourseType", () => {
	it("teach (and absent) keeps the full native registry minus the handover docks", () => {
		const full = registry();
		// Absent = old records and test fixtures: byte-for-byte today's set
		// (the trim never runs, so nothing is dropped).
		assert.deepEqual(keys(trimForCourseType(full)), keys(full));
		// Explicit teach: no review_deck (a review lesson's opener) and no teach_back
		// (a Feynman lesson's handover) — a dock that does not belong here would take
		// the composer away from the lesson.
		const explicit = trimForCourseType(full, "teach");
		assert.ok(!("review_deck" in explicit));
		assert.ok(!("teach_back" in explicit));
		assert.deepEqual(
			keys(explicit),
			keys(full).filter((name) => name !== "review_deck" && name !== "teach_back"),
		);
	});

	it("each handover dock belongs to exactly one lesson kind", () => {
		for (const courseType of ["teach", "practice", "organize", "review", "hands-on"] as const) {
			const trimmed = trimForCourseType(registry(), courseType);
			assert.ok(!("teach_back" in trimmed), `${courseType} must not host the Feynman dock`);
		}
		for (const courseType of ["teach", "practice", "organize", "feynman", "hands-on"] as const) {
			const trimmed = trimForCourseType(registry(), courseType);
			assert.ok(!("review_deck" in trimmed), `${courseType} must not host the review deck`);
		}
		assert.ok("teach_back" in trimForCourseType(registry(), "feynman"));
		assert.ok("review_deck" in trimForCourseType(registry(), "review"));
	});

	it("feynman loses the quizzing tools and review_deck, keeps the handover", () => {
		const trimmed = trimForCourseType(registry(), "feynman");
		assert.ok(!("quiz" in trimmed), "no quiz — the student holds the mic");
		assert.ok(!("explain" in trimmed), "no explain — a graded check pulls the mic back");
		assert.ok(!("review_deck" in trimmed), "review_deck belongs to review lessons");
		assert.ok("teach_back" in trimmed, "the retell handover must survive");
		assert.ok("ask_user_question" in trimmed, "follow-up questions are the point");
	});

	it("organize loses the interrupting quiz but keeps the rest", () => {
		const trimmed = trimForCourseType(registry(), "organize");
		assert.ok(!("quiz" in trimmed));
		assert.ok(!("review_deck" in trimmed));
		// Owner 2026-11-29: "整理课不能出选项" — ask_user_question renders the same
		// A/B/C/D question card as quiz, so organize must not keep it either.
		assert.ok(
			!("ask_user_question" in trimmed),
			"organize lessons must not pose option questions",
		);
		assert.ok("visual" in trimmed, "outlines are visual work");
		assert.ok("research" in trimmed);
		assert.ok("explain" in trimmed);
	});

	it("review keeps review_deck and the quizzing moves, drops probe-only concerns", () => {
		const trimmed = trimForCourseType(registry(), "review");
		assert.ok("review_deck" in trimmed, "the flip deck IS the review lesson's opener");
		assert.ok("quiz" in trimmed);
		assert.ok("explain" in trimmed);
		// The Feynman handover does NOT belong here: it replaces the composer with the
		// Feynman dock, on top of the review workbench that owns this lesson.
		assert.ok(!("teach_back" in trimmed));
	});

	it("hands-on keeps the building tools", () => {
		const trimmed = trimForCourseType(registry(), "hands-on");
		assert.ok("demo" in trimmed);
		assert.ok("read" in trimmed);
		assert.ok(!("review_deck" in trimmed));
	});

	it("review_deck exists only in review lessons", () => {
		for (const courseType of ["teach", "feynman", "organize", "hands-on"] as const) {
			assert.ok(!("review_deck" in trimForCourseType(registry(), courseType)), courseType);
		}
		assert.ok("review_deck" in trimForCourseType(registry(), "review"));
	});

	it("returns the same object when no trim applies (no needless copies)", () => {
		const full = registry();
		// Absent courseType: nothing is dropped, so no copy is made.
		assert.equal(trimForCourseType(full), full);
	});
});

describe("lesson-kind switch notice", () => {
	it("says one sentence, and only when the kind actually changed", () => {
		assert.equal(courseSwitchText("organize", "organize"), "");
		assert.equal(courseSwitchText(undefined, "organize"), "");
		assert.equal(courseSwitchText("organize", undefined), "");
		const line = courseSwitchText("feynman", "organize");
		assert.match(line, /课型已切换/);
		assert.match(line, /费曼复述 \(feynman\)/);
		assert.match(line, /整理 \(organize\)/);
		// No "missing moves" list: a disabled tool's definition never reaches the
		// model, so listing it would be paying tokens for something it cannot call.
		assert.doesNotMatch(line, /ask_user_question|quiz|review_deck|teach_back/);
	});

	it("remembers the previous kind per chat and reports the switch once", () => {
		forgetCourseSwitchState();
		assert.equal(courseSwitchFrom("c1", "teach"), undefined, "first turn establishes the baseline");
		assert.equal(courseSwitchFrom("c1", "teach"), undefined, "no switch, no note");
		assert.equal(courseSwitchFrom("c1", "organize"), "teach", "the switch is reported");
		assert.equal(courseSwitchFrom("c1", "organize"), undefined, "and only once");
		assert.equal(courseSwitchFrom("c2", "review"), undefined, "another chat has its own baseline");
		assert.equal(courseSwitchFrom("c1", "review"), "organize");
	});
});