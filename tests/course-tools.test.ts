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
import { disabledCourseMoves, trimForCourseType } from "../src/agent/tools.ts";
import { courseMoveRulesText } from "../src/agent/course-strategy.ts";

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

describe("course-switch prompt appendix", () => {
	it("names the lesson kind and the moves that are gone, generated from the trim", () => {
		const organizeText = courseMoveRulesText("organize", disabledCourseMoves("organize"));
		assert.match(organizeText, /整理 \(organize\)/);
		assert.match(organizeText, /ask_user_question/);
		assert.match(organizeText, /multiple-choice question cards/);
		assert.match(organizeText, /teach_back/, "the retell dock is gone here too");
		assert.doesNotMatch(organizeText, /All teaching moves are available/);

		// teach keeps the quizzing moves but still owns neither handover dock.
		const teachText = courseMoveRulesText("teach", disabledCourseMoves("teach"));
		assert.match(teachText, /讲课 \(teach\)/);
		assert.match(teachText, /review_deck/);
		assert.match(teachText, /teach_back/);
		assert.doesNotMatch(teachText, /quiz/, "teach may quiz");
		// The "everything is available" branch is reachable when nothing is trimmed.
		assert.match(courseMoveRulesText("teach", []), /All teaching moves are available/);
	});

	it("tells the model the current kind wins over earlier turns", () => {
		const text = courseMoveRulesText("feynman", disabledCourseMoves("feynman"));
		assert.match(text, /started under another kind/i);
		assert.match(text, /THIS block is the current truth/);
		assert.match(text, /quiz/);
		assert.match(text, /explain/);
		assert.doesNotMatch(text, /teach_back"/, "feynman keeps the retell dock");
	});

	it("says nothing when the session has no lesson kind", () => {
		assert.equal(courseMoveRulesText(undefined, []), "");
		assert.deepEqual(disabledCourseMoves(undefined), []);
	});
});