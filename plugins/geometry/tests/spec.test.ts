/**
 * The geometry spec's refusal surface: what it accepts, and every shape it
 * will not let through. The construction's truth depends on these refusals —
 * an unresolved reference is how a board ends up asserting something false.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseGeometrySpec } from "../src/spec.ts";

const triangle = {
	title: "垂心",
	elements: [
		{ type: "point", name: "A", at: [-4, -2] },
		{ type: "point", name: "B", at: [4, -2] },
		{ type: "point", name: "C", at: [1, 4], fixed: true },
		{ type: "polygon", points: ["A", "B", "C"] },
		{ type: "segment", from: "A", to: "B", name: "AB" },
		{ type: "circle", center: "C", through: "A", name: "k" },
		{ type: "midpoint", of: ["A", "B"], name: "M" },
		{ type: "intersection", of: ["AB", "k"], name: "P" },
	],
};

describe("a valid construction parses", () => {
	it("keeps order, names and flags", () => {
		const result = parseGeometrySpec(JSON.stringify(triangle));
		assert.ok(result.ok, result.ok ? "" : result.error);
		if (!result.ok) return;
		assert.equal(result.spec.elements.length, 8);
		assert.deepEqual(result.spec.elements[0], { type: "point", name: "A", at: [-4, -2] });
		assert.equal((result.spec.elements[2] as { fixed?: boolean }).fixed, true);
		assert.equal((result.spec.elements[4] as { name?: string }).name, "AB");
		assert.equal((result.spec.elements[7] as { name: string }).name, "P");
	});

	it("accepts a circle with a radius instead of a point", () => {
		const result = parseGeometrySpec(
			JSON.stringify({ elements: [{ type: "point", name: "O", at: [0, 0] }, { type: "circle", center: "O", radius: 2.5 }] }),
		);
		assert.ok(result.ok);
	});

	it("binds a point to a curve with glider, and refuses a glider on nothing", () => {
		const inscribed = {
			elements: [
				{ type: "point", name: "O", at: [0, 0] },
				{ type: "circle", center: "O", radius: 1.5, name: "k" },
				{ type: "glider", name: "A", on: "k", at: [1.5, 0] },
				{ type: "glider", name: "B", on: "k", at: [-1.5, 0] },
				{ type: "glider", name: "C", on: "k", at: [0, 1.5] },
				{ type: "polygon", points: ["A", "B", "C"] },
			],
		};
		const ok = parseGeometrySpec(JSON.stringify(inscribed));
		assert.ok(ok.ok, ok.ok ? "" : ok.error);
		if (ok.ok) {
			assert.deepEqual(ok.spec.elements[2], { type: "glider", name: "A", on: "k", at: [1.5, 0] });
			assert.equal(ok.spec.elements.length, 6);
		}
		const orphan = parseGeometrySpec(
			JSON.stringify({ elements: [{ type: "glider", name: "A", on: "k", at: [0, 0] }] }),
		);
		assert.equal(orphan.ok, false);
		assert.match(orphan.ok ? "" : orphan.error, /must name something defined above it/);
	});
});

describe("what it refuses", () => {
	const cases: Array<[string, unknown, RegExp]> = [
		["markup", "<svg></svg>", /spec, not code/i],
		["a callback", "{ elements: [ { type: 'point', name: 'A', at: [0,0], onclick: () => 1 } ] }", /spec, not code/i],
		["an unknown top field", { ...triangle, script: "draw()" }, /no field "script"/],
		["an unknown element field", { elements: [{ type: "point", name: "A", at: [0, 0], label: "x" }] }, /has no field "label"/],
		["an unknown kind", { elements: [{ type: "parabola", name: "p" }] }, /type must be one of/],
		["an unresolved reference", { elements: [{ type: "segment", from: "A", to: "B" }] }, /must name something defined above it/],
		["a duplicate name", { elements: [{ type: "point", name: "A", at: [0, 0] }, { type: "point", name: "A", at: [1, 1] }] }, /reuses the name "A"/],
		["a bad name", { elements: [{ type: "point", name: "1A", at: [0, 0] }] }, /must be a name like/],
		["a segment to itself", { elements: [{ type: "point", name: "A", at: [0, 0] }, { type: "segment", from: "A", to: "A" }] }, /two different points/],
		["a circle with no size", { elements: [{ type: "point", name: "O", at: [0, 0] }, { type: "circle", center: "O" }] }, /either "through".*or "radius"/],
		["a polygon of two points", { elements: [{ type: "point", name: "A", at: [0, 0] }, { type: "point", name: "B", at: [1, 1] }, { type: "polygon", points: ["A", "B"] }] }, /at least three names/],
		["an angle of two points", { elements: [{ type: "point", name: "A", at: [0, 0] }, { type: "angle", points: ["A", "A"] }] }, /must be three names/],
		["too many elements", { elements: Array.from({ length: 61 }, (_, i) => ({ type: "point", name: `P${i}`, at: [i, 0] })) }, /max 60/],
		["an empty body", { elements: [] }, /non-empty array/],
	];

	for (const [label, body, pattern] of cases) {
		it(`refuses ${label}`, () => {
			const source = typeof body === "string" ? body : JSON.stringify(body);
			const result = parseGeometrySpec(source);
			assert.equal(result.ok, false, source.slice(0, 80));
			assert.match(result.ok ? "" : result.error, pattern);
		});
	}

	it("refuses an empty fence", () => {
		assert.match(parseGeometrySpec("   ").ok ? "" : (parseGeometrySpec("   ") as { error: string }).error, /empty/);
	});
});
