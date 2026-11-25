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
	it("teach (and absent) keeps the full native registry minus review_deck", () => {
		const full = registry();
		// Absent = old records and test fixtures: byte-for-byte today's set,
		// review_deck included (the trim never runs, so nothing is dropped).
		assert.deepEqual(keys(trimForCourseType(full)), keys(full));
		// Explicit teach: the full native set, but review_deck is the review
		// lesson's opening move — it is not a general teaching tool.
		const explicit = trimForCourseType(full, "teach");
		assert.ok(!("review_deck" in explicit));
		assert.deepEqual(
			keys(explicit),
			keys(full).filter((name) => name !== "review_deck"),
		);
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
		assert.ok("visual" in trimmed, "outlines are visual work");
		assert.ok("research" in trimmed);
		assert.ok("explain" in trimmed);
	});

	it("review keeps review_deck and the quizzing moves, drops probe-only concerns", () => {
		const trimmed = trimForCourseType(registry(), "review");
		assert.ok("review_deck" in trimmed, "the flip deck IS the review lesson's opener");
		assert.ok("quiz" in trimmed);
		assert.ok("explain" in trimmed);
		assert.ok("teach_back" in trimmed);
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
