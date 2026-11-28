/**
 * Command Palette ranking and grouping model tests (salt 0.7.9).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPaletteGroups, type ChatListItem, type CourseListItem } from "../src/core/index.ts";

function makeChat(id: string, title: string, updatedAt: string, courseId?: string): ChatListItem {
	return {
		id,
		title,
		kind: "teach",
		updatedAt,
		createdAt: updatedAt,
		messageCount: 2,
		phase: "teach",
		busy: false,
		compacting: false,
		pendingQuestion: false,
		pendingProblem: false,
		...(courseId ? { courseId } : {}),
	};
}

const COURSES: CourseListItem[] = [
	{ id: "c1", name: "Linear Algebra", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", sections: 2 },
	{ id: "c2", name: "Real Analysis", createdAt: "2026-11-02T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z", sections: 1 },
];

const ACTIONS = [
	{ id: "new-session" as const, label: "New session", shortcut: "Ctrl+N" },
	{ id: "open-settings" as const, label: "Open settings", shortcut: "Ctrl+," },
	{ id: "toggle-theme-mode" as const, label: "Toggle light / dark theme", keywords: "dark light" },
];

describe("buildPaletteGroups", () => {
	it("shows up to 5 recent sessions and all actions when query is empty", () => {
		const chats = Array.from({ length: 8 }, (_, i) =>
			makeChat(`s${i}`, `Session ${i}`, `2026-11-0${i + 1}T10:00:00Z`),
		);
		const groups = buildPaletteGroups({
			query: "",
			chats,
			courses: COURSES,
			assets: [{ id: "a1", title: "Eigenvalues demo", kind: "demo" }],
			actions: ACTIONS,
		});
		assert.deepEqual(
			groups.map((g) => g.id),
			["sessions", "actions"],
		);
		assert.equal(groups[0]!.items.length, 5);
		assert.equal(groups[0]!.items[0]!.title, "Session 7");
		assert.equal(groups[1]!.items.length, 3);
	});

	it("ranks fuzzy matches across sessions, courses, assets, and actions", () => {
		const chats = [
			makeChat("s1", "Eigenvalues & Eigenvectors", "2026-11-20T10:00:00Z", "c1"),
			makeChat("s2", "Epsilon-Delta Proofs", "2026-11-21T10:00:00Z", "c2"),
		];
		const groups = buildPaletteGroups({
			query: "linear",
			chats,
			courses: COURSES,
			assets: [{ id: "a1", title: "Linear map plot", kind: "chart", createdAt: "2026-11-22T00:00:00Z" }],
			actions: ACTIONS,
		});
		assert.deepEqual(
			groups.map((g) => g.id),
			["sessions", "courses", "assets"],
		);
		// Session matched via its course name ("Linear Algebra")
		assert.equal(groups[0]!.items[0]!.payload.type, "session");
		assert.equal(groups[0]!.items[0]!.payload.id, "s1");
		assert.equal(groups[1]!.items[0]!.title, "Linear Algebra");
		assert.equal(groups[2]!.items[0]!.title, "Linear map plot");
	});

	it("returns empty array when nothing matches", () => {
		const groups = buildPaletteGroups({
			query: "zzzz-no-match",
			chats: [makeChat("s1", "Calculus", "2026-11-20T10:00:00Z")],
			courses: COURSES,
			assets: [],
			actions: ACTIONS,
		});
		assert.deepEqual(groups, []);
	});
});
