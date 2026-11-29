/**
 * Lesson-kind segmentation of a transcript (owner 2026-11-29, multi-course timeline).
 *
 * The transcript has to know which messages belong to which lesson kind so it can draw
 * the boundary and mount the current kind's workbench after the last message. These
 * tests pin the off-by-one corners: the anchor message belongs to the OLD kind, a null
 * anchor starts at zero, a trimmed anchor is ignored, and an empty session still yields
 * one (empty) segment labelled with the current kind.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { courseSegments, currentCourseSegment } from "../lib/course-timeline.ts";
import type { CourseTypeChange } from "../src/core/contracts.ts";

const msgs = (...ids: string[]) => ids.map((id) => ({ id }));
const change = (from: string | null, to: string | null, atMessageId: string | null, at = "2026-11-29T00:00:00Z"): CourseTypeChange =>
	({ at, from: from as never, to: to as never, atMessageId });

test("no recorded changes: one segment with the current kind", () => {
	const segments = courseSegments(msgs("a", "b", "c"), undefined, "organize");
	assert.equal(segments.length, 1);
	assert.deepEqual({ kind: segments[0]!.kind, from: segments[0]!.from, to: segments[0]!.to }, { kind: "organize", from: 0, to: 3 });
});

test("a switch anchors AFTER the message that existed at switch time", () => {
	const segments = courseSegments(msgs("a", "b", "c"), [change("teach", "organize", "b")], "organize");
	assert.equal(segments.length, 2, "one boundary");
	assert.deepEqual([segments[0]!.kind, segments[0]!.from, segments[0]!.to], ["teach", 0, 2]);
	assert.deepEqual([segments[1]!.kind, segments[1]!.from, segments[1]!.to], ["organize", 2, 3]);
	assert.equal(segments[1]!.change?.to, "organize");
});

test("a switch before any message starts the opening kind at zero", () => {
	const segments = courseSegments(msgs("a"), [change(null, "review", null)], "review");
	assert.equal(segments.length, 2);
	// Opening segment is empty but still labelled ("no kind" → reads as teach).
	assert.deepEqual([segments[0]!.kind, segments[0]!.from, segments[0]!.to], [null, 0, 0]);
	assert.deepEqual([segments[1]!.kind, segments[1]!.from, segments[1]!.to], ["review", 0, 1]);
});

test("an unplaceable anchor degrades to the CURRENT kind for the whole transcript", () => {
	// The anchor message was trimmed/compacted away, so we genuinely cannot tell which
	// message the switch followed. Labelling the whole transcript with the current kind
	// is the honest fallback; pretending the first segment was 讲课 would be a guess.
	const segments = courseSegments(msgs("a"), [change("teach", "organize", "gone")], "organize");
	assert.equal(segments.length, 1, "unplaceable boundary dropped");
	assert.equal(segments[0]!.kind, "organize");
});

test("empty session still yields one segment for the timeline label", () => {
	const segments = courseSegments([], [change(null, "feynman", null)], "feynman");
	const current = currentCourseSegment(segments);
	assert.ok(current);
	assert.equal(current!.kind, "feynman");
	assert.equal(current!.from, 0);
	assert.equal(current!.to, 0);
});
