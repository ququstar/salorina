/**
 * Reveal: the picture arrives in reading order, and nothing animates for a
 * learner who asked for less motion. Both are behavioural promises, so both
 * are tested rather than assumed.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseChartSpec, revealTiming } from "../src/spec.ts";
import { renderChart } from "../src/render.ts";
import { REVEAL_FRESH_MS, revealInReadingOrder, shouldRevealOnIntersect } from "../src/main.ts";

class FakeNode {
	children: FakeNode[] = [];
	attributes: Record<string, string> = {};
	textContent = "";
	tag: string;
	animateCalls: Array<{ keyframes: unknown; options: Record<string, unknown> }> = [];
	constructor(tag: string) {
		this.tag = tag;
	}
	setAttribute(key: string, value: string) {
		this.attributes[key] = String(value);
	}
	getAttribute(key: string) {
		return this.attributes[key] ?? null;
	}
	append(...nodes: FakeNode[]) {
		this.children.push(...nodes);
	}
	*walk(): Generator<FakeNode> {
		yield this;
		for (const child of this.children) yield* child.walk();
	}
	querySelectorAll(selector: string): FakeNode[] {
		if (selector !== "[data-reveal-step]") return [];
		return [...this.walk()].filter((node) => node.attributes["data-reveal-step"] !== undefined);
	}
	animate(keyframes: unknown, options: Record<string, unknown>) {
		this.animateCalls.push({ keyframes, options });
		return {} as Animation;
	}
}

(globalThis as unknown as { document: unknown }).document = {
	createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
};

function draw(spec: unknown): FakeNode {
	const parsed = parseChartSpec(JSON.stringify(spec));
	assert.ok(parsed.ok, parsed.ok ? "" : parsed.error);
	if (!parsed.ok) throw new Error("unreachable");
	return renderChart(parsed.spec) as unknown as FakeNode;
}

function withMotion(prefersReducedMotion: boolean): void {
	(globalThis as unknown as { window: unknown }).window = {
		matchMedia: (query: string) => ({ matches: prefersReducedMotion && query.includes("reduced-motion") }),
	};
}

describe("reveal timing", () => {
	it("is off unless asked for", () => {
		assert.equal(revealTiming({ series: [{ fn: "x" }] }), null);
		assert.equal(revealTiming({ series: [{ fn: "x" }], reveal: false }), null);
	});

	it("uses the house timing for true and the tuned one for an object", () => {
		assert.deepEqual(revealTiming({ series: [{ fn: "x" }], reveal: true }), { duration: 0.42, stagger: 0.14 });
		assert.deepEqual(revealTiming({ series: [{ fn: "x" }], reveal: { duration: 0.8, stagger: 0.3 } }), { duration: 0.8, stagger: 0.3 });
	});

	it("clamps absurd timings instead of refusing the whole chart", () => {
		const parsed = parseChartSpec(JSON.stringify({ series: [{ fn: "x" }], reveal: { duration: 99, stagger: 9 } }));
		assert.ok(parsed.ok);
		assert.deepEqual(parsed.ok ? revealTiming(parsed.spec) : null, { duration: 1.2, stagger: 0.6 });
	});

	it("refuses a reveal field that is not in the schema", () => {
		const parsed = parseChartSpec(JSON.stringify({ series: [{ fn: "x" }], reveal: { easing: "bounce" } }));
		assert.equal(parsed.ok, false);
		assert.match(parsed.ok ? "" : parsed.error, /reveal has no field "easing"/);
	});
});

describe("reveal order and restraint", () => {
	it("numbers the parts in reading order", () => {
		const svg = draw({ x: { min: -1, max: 1 }, series: [{ fn: "x" }], annotations: [{ at: [0, 0], text: "origin" }] });
		const steps = new Map<string, string[]>();
		for (const node of svg.querySelectorAll("[data-reveal-step]")) {
			const step = node.getAttribute("data-reveal-step")!;
			steps.set(step, [...(steps.get(step) ?? []), node.tag]);
		}
		assert.ok(steps.get("0")!.includes("line"), "the frame is step 0");
		assert.ok(steps.get("1")!.every((tag) => tag === "line"), "the grid is step 1");
		assert.deepEqual([...steps.get("2")!], ["path"], "the series is step 2");
		assert.deepEqual([...steps.get("3")!].sort(), ["circle", "text"], "the annotation is last");
	});

	it("animates one group at a time, with a stagger between steps", () => {
		withMotion(false);
		const svg = draw({ x: { min: -1, max: 1 }, series: [{ fn: "x" }], annotations: [{ at: [0, 0], text: "origin" }], reveal: true });
		revealInReadingOrder(svg as unknown as SVGSVGElement, { duration: 0.4, stagger: 0.1 });
		const animated = [...svg.walk()].filter((node) => node.animateCalls.length > 0);
		assert.ok(animated.length > 0, "something animated");
		const delays = new Set(animated.map((node) => Math.round(Number(node.animateCalls[0]!.options.delay))));
		assert.deepEqual([...delays].sort((a, b) => a - b), [0, 100, 200, 300], "steps land 100 ms apart");
		const first = animated.find((node) => node.getAttribute("data-reveal-step") === "0")!;
		assert.deepEqual(first.animateCalls[0]!.options.duration, 400);
	});

	it("does nothing when the learner prefers reduced motion", () => {
		withMotion(true);
		const svg = draw({ x: { min: -1, max: 1 }, series: [{ fn: "x" }], reveal: true });
		revealInReadingOrder(svg as unknown as SVGSVGElement, { duration: 0.4, stagger: 0.1 });
		assert.equal([...svg.walk()].filter((node) => node.animateCalls.length > 0).length, 0);
	});
});
describe("when the reveal is allowed to run", () => {
	it("runs for a fresh fence that just came on screen", () => {
		assert.equal(shouldRevealOnIntersect(1000, 1000, true), true);
		assert.equal(shouldRevealOnIntersect(1000, 2500, true), true);
	});

	it("stays still while the fence is off screen", () => {
		assert.equal(shouldRevealOnIntersect(1000, 1200, false), false);
	});

	it("stays still for an old fence being scrolled back to", () => {
		assert.equal(shouldRevealOnIntersect(1000, 1000 + REVEAL_FRESH_MS + 1, true), false);
	});
});
