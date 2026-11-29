/**
 * Lesson-kind change log (owner 2026-11-29).
 *
 * A session can change its class kind mid-way. The transcript needs to draw the
 * boundary ("switched from 讲课 to 整理") at the right message, so the store records
 * the change where the kind is actually written — `setChatCourse`. These tests pin
 * the contract: only REAL changes are recorded, the boundary carries the last message
 * id, clearing the kind is itself a change, and the log is capped.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { chatStore } from "../src/store/chats.ts";

test("courseTypeChanges: recorded only on a real change, with the boundary message", () => {
	const chat = chatStore.createChat("kind switch log");
	try {
		assert.equal(chat.courseType, undefined, "a fresh session has no kind");
		assert.equal(chat.courseTypeChanges, undefined, "nothing recorded before any change");

		// Re-saving the same (absent) kind must not litter the log.
		chatStore.setChatCourse(chat.id, { courseType: null });
		assert.equal(
			chatStore.getChat(chat.id)?.courseTypeChanges,
			undefined,
			"setting the same kind writes nothing",
		);

		// First real change: no kind -> teach.
		chatStore.setChatCourse(chat.id, { courseType: "teach" });
		let changes = chatStore.getChat(chat.id)?.courseTypeChanges ?? [];
		assert.equal(changes.length, 1);
		assert.equal(changes[0]!.from, null);
		assert.equal(changes[0]!.to, "teach");
		assert.equal(changes[0]!.atMessageId, null, "empty session: nothing to anchor to");

		// A message now exists; the next switch anchors to it.
		const record = chatStore.getChat(chat.id)!;
		chatStore.saveMessages(chat.id, [
			{ id: "m1", role: "user", content: "hello" } as never,
		]);
		chatStore.setChatCourse(chat.id, { courseType: "organize" });
		changes = chatStore.getChat(chat.id)?.courseTypeChanges ?? [];
		assert.equal(changes.length, 2);
		assert.equal(changes[1]!.from, "teach");
		assert.equal(changes[1]!.to, "organize");
		assert.equal(changes[1]!.atMessageId, "m1", "boundary is the last message at switch time");

		// Clearing the kind is a real change too.
		chatStore.setChatCourse(chat.id, { courseType: null });
		changes = chatStore.getChat(chat.id)?.courseTypeChanges ?? [];
		assert.equal(changes.length, 3);
		assert.equal(changes[2]!.from, "organize");
		assert.equal(changes[2]!.to, null);
		assert.equal(chatStore.getChat(chat.id)?.courseType, undefined);

		// Moving to a different course WITHOUT touching the kind writes nothing.
		chatStore.setChatCourse(chat.id, { courseId: "course-x" });
		assert.equal(
			(chatStore.getChat(chat.id)?.courseTypeChanges ?? []).length,
			3,
			"a course move is not a lesson-kind change",
		);
		void record;
	} finally {
		chatStore.deleteChat(chat.id);
	}
});

test("courseTypeChanges: the log is capped so a session cannot grow forever", () => {
	const chat = chatStore.createChat("kind switch cap");
	const kinds = ["teach", "organize", "review", "feynman", "practice"] as const;
	try {
		for (let i = 0; i < 60; i++) {
			chatStore.setChatCourse(chat.id, { courseType: kinds[i % kinds.length]! });
		}
		const changes = chatStore.getChat(chat.id)?.courseTypeChanges ?? [];
		assert.equal(changes.length, 50, "oldest entries fall off");
		assert.equal(changes.at(-1)!.to, kinds[59 % kinds.length]);
	} finally {
		chatStore.deleteChat(chat.id);
	}
});
