/**
 * The surface spec's refusal surface: one function of two variables, closed
 * vocabulary, no code. The stage is not represented here at all — that is the
 * point of the split with look.ts.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compileSurface, parseSurfaceSpec } from "../src/spec.ts";

const good = {
	title: "sin x · cos y",
	surface: { fn: "sin(x)*cos(y)", x: [-3, 3], y: [-3, 3], resolution: 32 },
	colorBy: "height",
	view: { from: [1.6, 1.1, 1.8] },
};

describe("a valid surface parses", () => {
	it("keeps the function, bounds, resolution and camera", () => {
		const result = parseSurfaceSpec(JSON.stringify(good));
		assert.ok(result.ok, result.ok ? "" : result.error);
		if (!result.ok) return;
		assert.equal(result.spec.fn, "sin(x)*cos(y)");
		assert.deepEqual(result.spec.x, [-3, 3]);
		assert.deepEqual(result.spec.y, [-3, 3]);
		assert.equal(result.spec.resolution, 32);
		assert.deepEqual(result.spec.view?.from, [1.6, 1.1, 1.8]);
	});

	it("defaults to a height ramp and a sane grid", () => {
		const result = parseSurfaceSpec(JSON.stringify({ surface: { fn: "x*y", x: [-1, 1], y: [-1, 1] } }));
		assert.ok(result.ok);
		if (!result.ok) return;
		assert.equal(result.spec.colorBy, "height");
		assert.equal(result.spec.resolution, 48);
	});

	it("clamps absurd resolutions instead of refusing the surface", () => {
		const high = parseSurfaceSpec(JSON.stringify({ surface: { fn: "x", x: [-1, 1], y: [-1, 1], resolution: 500 } }));
		assert.ok(high.ok && high.spec.resolution === 64);
		const low = parseSurfaceSpec(JSON.stringify({ surface: { fn: "x", x: [-1, 1], y: [-1, 1], resolution: 1 } }));
		assert.ok(low.ok && low.spec.resolution === 12);
	});
});

describe("what it refuses", () => {
	const cases: Array<[string, unknown, RegExp]> = [
		["markup", "<div></div>", /spec, not code/i],
		["a callback", { surface: { fn: "x", x: [-1, 1], y: [-1, 1] }, onFrame: "spin" }, /no field "onFrame"/],
		["a scene description", { surface: { fn: "x", x: [-1, 1], y: [-1, 1], camera: "orbit" } }, /surface has no field "camera"/],
		["an unknown token", { surface: { fn: "frobnicate(x)", x: [-1, 1], y: [-1, 1] } }, /unknown name "frobnicate"/],
		["an inverted range", { surface: { fn: "x", x: [1, -1], y: [-1, 1] } }, /surface\.x\[0\] must be below/],
		["a missing y range", { surface: { fn: "x", x: [-1, 1] } }, /surface\.y must be \[min, max\]/],
		["a function that is never finite", { surface: { fn: "1/(x-x)", x: [-1, 1], y: [-1, 1] } }, /not finite anywhere/],
		["a bad colorBy", { surface: { fn: "x", x: [-1, 1], y: [-1, 1] }, colorBy: "rainbow" }, /colorBy must be/],
	];
	for (const [label, body, pattern] of cases) {
		it(`refuses ${label}`, () => {
			const source = typeof body === "string" ? body : JSON.stringify(body);
			const result = parseSurfaceSpec(source);
			assert.equal(result.ok, false, source.slice(0, 70));
			assert.match(result.ok ? "" : result.error, pattern);
		});
	}

	it("needs two variables and allows r", () => {
		const radius = compileSurface("r");
		assert.equal(typeof radius, "function");
		if (typeof radius === "function") assert.ok(Math.abs(radius(3, 4) - 5) < 1e-9, "r is the distance from the origin");
		const both = compileSurface("sin(x) * cos(y)");
		assert.equal(typeof both, "function");
		const bad = compileSurface("sin(z)");
		assert.equal(typeof bad, "string");
		assert.match(String(bad), /unknown name "z"/);
	});
});
