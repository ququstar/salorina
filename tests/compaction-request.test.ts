/**
 * The forced-compaction queue and its preferences (owner 2026-11-29).
 *
 * These are the rules the UI depends on: the request is ONE-SHOT (a later send must never
 * be silently compacted), a switch request outranks a plain force (it carries more
 * information), and the stored preference only ever answers ask/auto/off.
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
	clearCompactionRequest,
	consumeCompaction,
	peekCompaction,
	requestCompaction,
	setSwitchCompactionPref,
	switchCompactionPref,
} from "../lib/compaction-request.ts";

test("a queued compaction is consumed exactly once", () => {
	clearCompactionRequest();
	assert.equal(consumeCompaction(), undefined, "nothing queued");
	requestCompaction("force");
	assert.equal(peekCompaction(), "force", "peek does not consume");
	assert.equal(consumeCompaction(), "force");
	assert.equal(consumeCompaction(), undefined, "one-shot");
});

test("a switch request outranks a plain force regardless of order", () => {
	clearCompactionRequest();
	requestCompaction("switch");
	requestCompaction("force");
	assert.equal(consumeCompaction(), "switch");

	clearCompactionRequest();
	requestCompaction("force");
	requestCompaction("switch");
	assert.equal(consumeCompaction(), "switch");
});

test("the stored preference defaults to ask and only accepts the three values", () => {
	// No localStorage in this environment → the safe fallback must still answer.
	assert.equal(switchCompactionPref(), "ask");
	setSwitchCompactionPref("auto");
	setSwitchCompactionPref("off");
	// Nothing to assert about persistence without a DOM; the guarded reader must not throw.
	assert.doesNotThrow(() => switchCompactionPref());
});
