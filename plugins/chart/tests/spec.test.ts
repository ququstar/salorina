/**
 * The chart spec's refusal surface — this is where "you cannot hand-roll it"
 * is actually enforced, so the tests are about what gets rejected.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compileFunction, parseChartSpec } from "../src/spec.ts";
import { niceTicks } from "../src/render.ts";

const good = {
	title: "x³ − 3x",
	x: { min: -3, max: 3, label: "x" },
	series: [
		{ fn: "x^3 - 3*x", label: "f(x)" },
		{ points: [[-2, 3], [0, 0], [1, -2]] },
	],
	annotations: [{ at: [1, -2], text: "local minimum" }],
};

describe("a valid spec parses", () => {
	const result = parseChartSpec(JSON.stringify(good));
	it("keeps the fields it was given", () => {
		assert.ok(result.ok);
		if (!result.ok) return;
		assert.equal(result.spec.title, "x³ − 3x");
		assert.equal(result.spec.series.length, 2);
		assert.equal(result.spec.series[0]!.fn, "x^3 - 3*x");
		assert.deepEqual(result.spec.series[1]!.points, [[-2, 3], [0, 0], [1, -2]]);
		assert.equal(result.spec.annotations![0]!.text, "local minimum");
	});

	it("accepts bars and explicit bounds", () => {
		const bars = parseChartSpec(JSON.stringify({ y: { min: 0, max: 10 }, series: [{ bars: [[1, 4], [2, 7]] }] }));
		assert.ok(bars.ok);
		assert.deepEqual(bars.ok ? bars.spec.series[0]!.bars : null, [[1, 4], [2, 7]]);
	});
});

describe("the fence refuses code", () => {
	it("rejects markup and script", () => {
		for (const source of ["<div>hi</div>", "() => 3", "function draw(){}", "document.body.append(x)"]) {
			const result = parseChartSpec(source);
			assert.equal(result.ok, false, source);
			assert.match(result.ok ? "" : result.error, /spec, not code|JSON/i);
		}
	});

	it("rejects a field that is not in the schema, and names the allowed ones", () => {
		const result = parseChartSpec(JSON.stringify({ ...good, helper: "draw it" }));
		assert.equal(result.ok, false);
		assert.match(result.ok ? "" : result.error, /no field "helper".*Allowed: title, x, y, grid, series, annotations/);
		assert.match(result.ok ? "" : result.error, /spec, not code/);
	});

	it("rejects a series that mixes forms", () => {
		const result = parseChartSpec(JSON.stringify({ series: [{ fn: "x", points: [[1, 1]] }] }));
		assert.equal(result.ok, false);
		assert.match(result.ok ? "" : result.error, /exactly one of "fn", "points" or "bars"/);
	});

	it("rejects a label that carries markup", () => {
		const result = parseChartSpec(JSON.stringify({ title: "<b>bold</b>", series: [{ fn: "x" }] }));
		assert.equal(result.ok, false);
		assert.match(result.ok ? "" : result.error, /looks like code/);
	});

	it("rejects too many series", () => {
		const series = Array.from({ length: 5 }, (_, index) => ({ points: [[index, index]] }));
		const result = parseChartSpec(JSON.stringify({ series }));
		assert.equal(result.ok, false);
		assert.match(result.ok ? "" : result.error, /max 4/);
	});

	it("rejects nonsense numbers", () => {
		const result = parseChartSpec(JSON.stringify({ series: [{ points: [["a", 1]] }] }));
		assert.equal(result.ok, false);
	});
});

describe("the expression language", () => {
	it("evaluates the polynomial in the example", () => {
		const fn = compileFunction("x^3 - 3*x");
		assert.equal(typeof fn, "function");
		if (typeof fn !== "function") return;
		assert.equal(fn(2), 2);
		assert.equal(fn(-2), -2);
		assert.equal(fn(0), 0);
	});

	it("knows the function table and constants", () => {
		const sin = compileFunction("sin(pi/2)");
		assert.ok(typeof sin === "function" && Math.abs(sin(0) - 1) < 1e-12);
		const nested = compileFunction("sqrt(abs(x)) + 1");
		assert.ok(typeof nested === "function" && nested(-9) === 4);
	});

	it("refuses anything outside the grammar, with a sentence", () => {
		for (const source of ["x % 1", "frobnicate(x)", "sin x", "(x+1", "alert(1)"]) {
			const fn = compileFunction(source);
			assert.equal(typeof fn, "string", source);
		}
	});
});

describe("the tick ladder stays readable", () => {
	it("picks 1/2/5 steps", () => {
		assert.deepEqual(niceTicks(0, 10, 6), [0, 2, 4, 6, 8, 10]);
		const wide = niceTicks(-3, 3);
		assert.ok(wide.includes(0));
		assert.ok(wide.length >= 3 && wide.length <= 9);
	});

	it("survives a degenerate range", () => {
		assert.deepEqual(niceTicks(2, 2), [2]);
	});
});
