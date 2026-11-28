/**
 * Server-side fence linting & next-turn repair notes (salt 0.7.9).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	fenceRepairForMessages,
	fenceRepairNote,
	lintFences,
	lintSessionFences,
} from "../src/server/fence-lint.ts";

describe("lintFences", () => {
	it("returns no findings for valid chart, geometry (linked), and surface3d fences", () => {
		const md = [
			"```chart",
			JSON.stringify({ x: { min: -2, max: 2 }, series: [{ fn: "x^2", label: "f(x)" }] }),
			"```",
			"```geometry",
			JSON.stringify({
				elements: [
					{ type: "point", name: "O", at: [0, 0], fixed: true },
					{ type: "circle", name: "c", center: "O", radius: 3 },
					{ type: "glider", name: "P", on: "c", at: [3, 0] },
				],
			}),
			"```",
			"```surface3d",
			JSON.stringify({ surface: { fn: "sin(x)*cos(y)", x: [-3, 3], y: [-3, 3] } }),
			"```",
		].join("\n");
		assert.deepEqual(lintFences(md), []);
	});

	it("reports invalid JSON, unknown keys, and bad math expressions", () => {
		const md = [
			"```chart",
			"{ not json }",
			"```",
			"```chart",
			JSON.stringify({ series: [{ fn: "x^^2" }] }),
			"```",
			"```surface3d",
			JSON.stringify({ surface: { fn: "x + y", x: [-1, 1], y: [-1, 1] }, bogus: 1 }),
			"```",
		].join("\n");
		const findings = lintFences(md);
		assert.equal(findings.length, 3);
		assert.equal(findings[0]!.language, "chart");
		assert.equal(findings[0]!.index, 1);
		assert.equal(findings[0]!.severity, "error");
		assert.match(findings[0]!.message, /valid JSON/i);

		assert.equal(findings[1]!.language, "chart");
		assert.equal(findings[1]!.index, 2);
		assert.equal(findings[1]!.severity, "error");
		assert.match(findings[1]!.message, /series\[0\]\.fn/i);

		assert.equal(findings[2]!.language, "surface3d");
		assert.equal(findings[2]!.index, 1);
		assert.equal(findings[2]!.severity, "error");
		assert.match(findings[2]!.message, /bogus/);
	});

	it("warns when a geometry fence has >= 2 independent points and no linked constructs", () => {
		const md = [
			"```geometry",
			JSON.stringify({
				elements: [
					{ type: "point", name: "A", at: [0, 0] },
					{ type: "point", name: "B", at: [3, 0] },
					{ type: "segment", from: "A", to: "B" },
				],
			}),
			"```",
		].join("\n");
		const findings = lintFences(md);
		assert.equal(findings.length, 1);
		assert.equal(findings[0]!.language, "geometry");
		assert.equal(findings[0]!.severity, "warning");
		assert.match(findings[0]!.message, /independent points/);
	});

	it("handles tilde fences (~~~) and ignores non-spec languages", () => {
		const md = [
			"~~~python",
			"not json at all",
			"~~~",
			"~~~chart",
			"{}",
			"~~~",
		].join("\n");
		const findings = lintFences(md);
		assert.equal(findings.length, 1);
		assert.equal(findings[0]!.language, "chart");
		assert.equal(findings[0]!.severity, "error");
	});
});

describe("fenceRepairNote and fenceRepairForMessages", () => {
	it("returns undefined for clean findings", () => {
		assert.equal(fenceRepairNote([]), undefined);
	});

	it("caps line count and total length", () => {
		const many = Array.from({ length: 12 }, (_, i) => ({
			language: "chart" as const,
			index: i + 1,
			severity: "error" as const,
			message: `Very long validation error message number ${i + 1} that repeats details about the chart specification.`,
		}));
		const note = fenceRepairNote(many)!;
		assert.ok(note.split("\n").length <= 6);
		assert.ok(note.length <= 650);
	});

	it("inspects only the most recent assistant message with text", () => {
		const messages = [
			{ role: "assistant", content: "```chart\n{bad}\n```" },
			{ role: "user", content: "try again" },
			{
				role: "assistant",
				content: [{ type: "text", text: '```chart\n{"series":[{"fn":"x"}]}\n```' }],
			},
			{ role: "user", content: "nice" },
		];
		assert.equal(fenceRepairForMessages(messages), undefined);

		const brokenLast = [
			...messages,
			{ role: "assistant", content: '```chart\n{"series":[{"fn":"1/"}]}\n```' },
			{ role: "user", content: "huh?" },
		];
		const note = fenceRepairForMessages(brokenLast);
		assert.ok(note);
		assert.match(note, /chart #1 \(error\)/);
	});

	it("tallies failures and warnings across a whole session", () => {
		const messages = [
			{ role: "assistant", content: "```chart\n{bad}\n```" },
			{
				role: "assistant",
				content:
					'```geometry\n{"elements":[{"type":"point","name":"A","at":[0,0]},{"type":"point","name":"B","at":[1,1]}]}\n```',
			},
		];
		assert.deepEqual(lintSessionFences(messages), {
			failures: { chart: 1 },
			warnings: { geometry: 1 },
		});
	});
});
