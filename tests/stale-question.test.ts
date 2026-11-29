/**
 * Stale-question guard (owner 2026-11-29): a card from the previous lesson kind must not
 * answer into the current one. The helper is pure so the rule is testable without a turn.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { isFromEarlierLesson } from "../src/server/course-switch.ts";
import type { CourseTypeChange } from "../src/core/contracts.ts";

const msgs = (...ids: string[]) => ids.map((id) => ({ id }));
const change = (from: string, to: string, atMessageId: string): CourseTypeChange =>
	({ at: "2026-11-29T00:00:00Z", from: from as never, to: to as never, atMessageId });

test("no recorded switch: nothing is stale (single-kind sessions unchanged)", () => {
	assert.equal(isFromEarlierLesson("a", msgs("a", "b"), undefined), false);
	assert.equal(isFromEarlierLesson("a", msgs("a", "b"), []), false);
});

test("a message before the last boundary belongs to the earlier lesson", () => {
	const changes = [change("teach", "organize", "b")];
	assert.equal(isFromEarlierLesson("a", msgs("a", "b", "c"), changes), true);
	assert.equal(isFromEarlierLesson("b", msgs("a", "b", "c"), changes), true, "anchor itself is still the old kind");
	assert.equal(isFromEarlierLesson("c", msgs("a", "b", "c"), changes), false, "current lesson");
});

test("unknown message ids are never treated as stale", () => {
	assert.equal(isFromEarlierLesson("gone", msgs("a", "b"), [change("teach", "organize", "b")]), false);
	assert.equal(isFromEarlierLesson(undefined, msgs("a", "b"), [change("teach", "organize", "b")]), false);
});