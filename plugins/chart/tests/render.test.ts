/**
 * The renderer, checked without a browser: a minimal DOM shim is enough to
 * assert the picture's structure (axes, ticks, one path per curve, annotations
 * landing where they were asked for). The visual pass happens in the app.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseChartSpec } from "../src/spec.ts";

class FakeNode {
	children: FakeNode[] = [];
	attributes: Record<string, string> = {};
	textContent = "";
	tag: string;
	constructor(tag: string) {
		this.tag = tag;
	}
	setAttribute(key: string, value: string) {
		this.attributes[key] = value;
	}
	append(...nodes: FakeNode[]) {
		this.children.push(...nodes);
	}
	*walk(): Generator<FakeNode> {
		yield this;
		for (const child of this.children) yield* child.walk();
	}
}

(globalThis as unknown as { document: unknown }).document = {
	createElementNS: (_ns: string, tag: string) => new FakeNode(tag),
};

const { renderChart } = await import("../src/render.ts");

function draw(spec: unknown): FakeNode {
	const parsed = parseChartSpec(JSON.stringify(spec));
	assert.ok(parsed.ok, parsed.ok ? "" : parsed.error);
	if (!parsed.ok) throw new Error("unreachable");
	return renderChart(parsed.spec) as unknown as FakeNode;
}

const nodes = (root: FakeNode, tag: string) => [...root.walk()].filter((node) => node.tag === tag);
const withClass = (root: FakeNode, cls: string) => [...root.walk()].filter((node) => (node.attributes.class ?? "").includes(cls));

describe("the picture", () => {
	it("draws axes, a tick ladder and one clipped plot per chart", () => {
		const svg = draw({ x: { min: -3, max: 3 }, series: [{ fn: "x^3 - 3*x" }] });
		assert.equal(svg.tag, "svg");
		assert.ok(svg.attributes.viewBox, "sized by viewBox so the host picks the width");
		assert.equal(nodes(svg, "clipPath").length, 1, "poles are clipped, not smeared");
		assert.ok(withClass(svg, "lh-chart__grid").length >= 4, "grid lines exist");
		assert.equal(withClass(svg, "lh-chart__axis").length, 2, "one axis per dimension");
		assert.ok(withClass(svg, "lh-chart__tick").length >= 4, "ticks are labelled");
		const curve = withClass(svg, "lh-chart__line")[0]!;
		assert.match(curve.attributes.d ?? "", /^M-?[\d.]+,-?[\d.]+ L/);
	});

	it("puts a point series and its dots where they were asked for", () => {
		const svg = draw({ x: { min: -1, max: 1 }, y: { min: -1, max: 1 }, series: [{ points: [[-1, -1], [0, 0], [1, 1]] }] });
		assert.equal(nodes(svg, "circle").length, 3);
		const path = withClass(svg, "lh-chart__line")[0]!;
		assert.equal((path.attributes.d ?? "").split("L").length - 1, 2, "three points → two segments");
	});

	it("draws bars from zero and keeps them inside the frame", () => {
		const svg = draw({ y: { min: -5, max: 5 }, series: [{ bars: [[0, 3], [1, -2]] }] });
		const bars = withClass(svg, "lh-chart__bar");
		assert.equal(bars.length, 2);
		for (const bar of bars) assert.ok(Number(bar.attributes.height) >= 1);
	});

	it("annotates a landmark", () => {
		const svg = draw({ x: { min: 0, max: 2 }, y: { min: 0, max: 2 }, series: [{ points: [[1, 1]] }], annotations: [{ at: [1, 1], text: "here" }] });
		assert.equal(withClass(svg, "lh-chart__marker").length, 1);
		assert.ok([...svg.walk()].some((node) => node.tag === "text" && node.textContent === "here"));
	});

	it("titles the figure and labels both axes when asked", () => {
		const svg = draw({ title: "energy", x: { min: 0, max: 1, label: "t" }, y: { min: 0, max: 1, label: "E" }, series: [{ fn: "x" }] });
		const texts = [...svg.walk()].filter((node) => node.tag === "text");
		assert.ok(texts.some((node) => node.textContent === "energy" && (node.attributes.class ?? "").includes("title")));
		assert.ok(texts.some((node) => node.textContent === "t"));
		assert.ok(texts.some((node) => node.textContent === "E"));
	});
});
