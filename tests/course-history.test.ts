import { test } from "node:test";
import assert from "node:assert/strict";
import {
	MAX_SESSIONS,
	buildCourseCatalog,
	courseHistoryResult,
	messageText,
	recentTranscript,
} from "../src/agent/tools/course-history.ts";

type Record = {
	id: string;
	title: string;
	updatedAt: string;
	courseId?: string;
	messages: unknown[];
};

function chat(id: string, courseId: string | undefined, title: string, updatedAt: string, texts: string[]): Record {
	return {
		id,
		title,
		updatedAt,
		courseId,
		messages: texts.map((text, index) => ({ id: `${id}-${index}`, role: index % 2 === 0 ? "user" : "assistant", content: text })),
	};
}

function store(records: Record[]) {
	return {
		listChats: () => records.map(({ id, title, updatedAt, courseId }) => ({ id, title, updatedAt, courseId })),
		getChat: (id: string) => records.find((r) => r.id === id) ?? null,
	};
}

const records = [
	chat("current", "course-a", "This session", "2026-11-27T10:00:00Z", ["where are we", "in arrays"]),
	chat("sibling", "course-a", "Pointers lesson", "2026-11-26T09:00:00Z", ["what is a pointer", "an address", "ok"]),
	chat("foreign", "course-b", "Another course", "2026-11-25T09:00:00Z", ["unrelated"]),
	chat("loose", undefined, "No course", "2026-11-24T09:00:00Z", ["loose"]),
];

test("only same-course siblings are listed, newest first, current excluded", () => {
	const catalog = buildCourseCatalog(store(records), { currentChatId: "current", courseId: "course-a" });
	const rows = catalog.list();
	assert.deepEqual(rows.map((row) => row.id), ["sibling"]);
	assert.equal(rows[0]?.title, "Pointers lesson");
	// learner turns are counted, not total messages
	assert.equal(rows[0]?.turns, 2);
	assert.equal(rows[0]?.excerpt, "ok");
});

test("read is refused for the current session, other courses, and unknown ids", () => {
	const catalog = buildCourseCatalog(store(records), { currentChatId: "current", courseId: "course-a" });
	assert.ok(catalog.read("sibling")?.includes("[learner] where are we") === false, "sanity: sibling transcript is its own");
	assert.match(catalog.read("sibling") ?? "", /\[learner\] what is a pointer/);
	assert.equal(catalog.read("foreign"), null);
	assert.equal(catalog.read("current"), null);
	assert.equal(catalog.read("missing"), null);
});

test("the catalog caps its size", () => {
	const many = Array.from({ length: MAX_SESSIONS + 5 }, (_, index) =>
		chat(`s${index}`, "course-a", `S${index}`, `2026-11-${String(10 + index).padStart(2, "0")}T09:00:00Z`, ["hi"]),
	);
	const catalog = buildCourseCatalog(store([...many, chat("current", "course-a", "now", "2026-12-01T00:00:00Z", ["x"])]), {
		currentChatId: "current",
		courseId: "course-a",
	});
	assert.equal(catalog.list().length, MAX_SESSIONS);
});

test("transcript keeps only learner/teacher lines and trims the newest window", () => {
	const messages = [
		{ id: "1", role: "user", content: "first" },
		{ id: "2", role: "tool", content: "tool output must not leak" },
		{ id: "3", role: "assistant", content: [{ type: "text", text: "reply" }] },
	];
	assert.equal(messageText({ content: "plain" }), "plain");
	assert.equal(messageText({ content: [{ type: "text", text: "part" }] }), "part");
	const transcript = recentTranscript(messages);
	assert.match(transcript, /\[learner\] first/);
	assert.match(transcript, /\[teacher\] reply/);
	assert.doesNotMatch(transcript, /tool output/);
});

test("list builds the catalog, read returns one session, missing ids throw", () => {
	const catalog = buildCourseCatalog(store(records), { currentChatId: "current", courseId: "course-a" });
	const listedText = courseHistoryResult(catalog, { action: "list" });
	assert.match(listedText, /Course catalog \(1 other session\)/);
	assert.match(listedText, /sibling/);

	// A short session is cheaper as raw text than as a digest, and the read
	// says so instead of padding the context with a longer summary.
	const short = courseHistoryResult(catalog, { action: "read", sessionId: "sibling" });
	assert.match(short, /short session/);
	assert.match(short, /\[learner\] what is a pointer/);

	// The explicit raw request always returns the tail.
	const turns = courseHistoryResult(catalog, { action: "read", sessionId: "sibling", detail: "turns" });
	assert.match(turns, /\[learner\] what is a pointer/);

	assert.throws(() => courseHistoryResult(catalog, { action: "read" }), /needs a sessionId/);
	assert.throws(() => courseHistoryResult(catalog, { action: "read", sessionId: "foreign" }), /not another session/);
	assert.throws(() => courseHistoryResult(catalog, { action: "read", sessionId: "foreign", detail: "turns" }), /not another session/);
});

test("a course with no siblings says so instead of failing", () => {
	const catalog = buildCourseCatalog(store([chat("solo", "course-z", "alone", "2026-11-01T00:00:00Z", ["hi"])]), {
		currentChatId: "solo",
		courseId: "course-z",
	});
	const out = courseHistoryResult(catalog, { action: "list" });
	assert.match(out, /no other sessions/i);
});

test("the digest stays far smaller than the raw tail", () => {
	const bulky = [
		...Array.from({ length: 12 }, (_, index) => ({ id: `q${index}`, role: "user", content: `question number ${index} `.repeat(10) })),
		...Array.from({ length: 12 }, (_, index) => ({ id: `a${index}`, role: "assistant", content: `answer number ${index} `.repeat(20) })),
	];
	const record = { id: "bulky", title: "Bulky", updatedAt: "2026-11-27T00:00:00Z", courseId: "course-a", messages: bulky };
	const catalog = buildCourseCatalog(store([record, chat("current", "course-a", "now", "2026-12-01T00:00:00Z", ["x"])]), {
		currentChatId: "current",
		courseId: "course-a",
	});
	const digest = courseHistoryResult(catalog, { action: "read", sessionId: "bulky" });
	const turns = courseHistoryResult(catalog, { action: "read", sessionId: "bulky", detail: "turns" });
	assert.ok(digest.length * 2 < turns.length, `digest ${digest.length} chars vs turns ${turns.length}`);
});
