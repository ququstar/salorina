/**
 * Chart renderer — the host draws, so the teacher never does (salt fork,
 * 2026-11-28).
 *
 * Plain SVG, no dependencies: axes, a nice tick ladder, curves sampled from the
 * whitelisted expression language, points, bars, annotations. Everything is
 * sized in a fixed viewBox and scaled by the host's width, so one render looks
 * the same in a wide lesson column and a narrow explanation.
 *
 * Colors are CSS custom properties with theme fallbacks (see styles.css): the
 * chart follows the app's light/dark theme and any user color override without
 * knowing either exists.
 */
import { compileFunction, type ChartSpec } from "./spec.ts";

const WIDTH = 720;
const HEIGHT = 420;
const PADDING = { left: 58, right: 22, top: 20, bottom: 46 };
const SAMPLES = 480;
const SVG_NS = "http://www.w3.org/2000/svg";

export interface Box {
	min: number;
	max: number;
}

/** A tick ladder on 1/2/5 × 10ⁿ so labels stay readable at any scale. */
export function niceTicks(min: number, max: number, target = 6): number[] {
	const span = max - min;
	if (!Number.isFinite(span) || span <= 0) return [min];
	const rough = span / target;
	const magnitude = 10 ** Math.floor(Math.log10(rough));
	const residual = rough / magnitude;
	const step = (residual >= 7.5 ? 10 : residual >= 3.5 ? 5 : residual >= 1.5 ? 2 : 1) * magnitude;
	const start = Math.ceil(min / step) * step;
	const ticks: number[] = [];
	for (let value = start; value <= max + step * 1e-9; value += step) ticks.push(Math.abs(value) < step * 1e-9 ? 0 : value);
	return ticks;
}

function padded(box: Box): Box {
	const span = box.max - box.min || 1;
	return { min: box.min - span * 0.06, max: box.max + span * 0.06 };
}

function domainOf(spec: ChartSpec): { x: Box; y: Box } {
	const curves = spec.series.map((series) => (series.fn ? compileFunction(series.fn) : null));
	let xMin = spec.x?.min;
	let xMax = spec.x?.max;
	if (xMin === undefined || xMax === undefined) {
		const explicit = spec.series.flatMap((series) => [...(series.points ?? []), ...(series.bars ?? [])].map((entry) => entry[0]));
		xMin = xMin ?? (explicit.length ? Math.min(...explicit) : -5);
		xMax = xMax ?? (explicit.length ? Math.max(...explicit) : 5);
	}
	const x: Box = padded({ min: xMin, max: xMax });
	let yMin = spec.y?.min;
	let yMax = spec.y?.max;
	if (yMin === undefined || yMax === undefined) {
		const values: number[] = [];
		for (const series of spec.series) {
			for (const point of series.points ?? []) values.push(point[1]);
			for (const bar of series.bars ?? []) values.push(bar[1], 0);
		}
		for (const [index, series] of spec.series.entries()) {
			if (!series.fn) continue;
			const fn = curves[index];
			if (typeof fn !== "function") continue;
			for (let step = 0; step <= SAMPLES; step += 1) {
				const value = fn(x.min + ((x.max - x.min) * step) / SAMPLES);
				if (Number.isFinite(value)) values.push(value);
			}
		}
		const finiteValues = values.filter((value) => Number.isFinite(value));
		if (!finiteValues.length) finiteValues.push(-1, 1);
		// A function with a pole can sample to ±10^9; the picture is about the
		// part a learner can read, so clamp to a robust band and let the clip
		// path cut the rest.
		const sorted = [...finiteValues].sort((a, b) => a - b);
		const low = sorted[Math.floor(sorted.length * 0.02)]!;
		const high = sorted[Math.floor(sorted.length * 0.98)]!;
		const pad = Math.max((high - low) * 0.12, 0.5);
		yMin = yMin ?? low - pad;
		yMax = yMax ?? high + pad;
		if (yMin === yMax) {
			yMin -= 1;
			yMax += 1;
		}
	}
	return { x, y: padded({ min: yMin, max: yMax }) };
}

function el(name: string, attributes: Record<string, string | number>): SVGElement {
	const node = document.createElementNS(SVG_NS, name);
	for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
	return node;
}

function text(content: string, attributes: Record<string, string | number>): SVGElement {
	const node = el("text", attributes);
	node.textContent = content;
	return node;
}

function label(value: number): string {
	if (value === 0) return "0";
	const magnitude = Math.abs(value);
	if (magnitude >= 10000 || magnitude < 0.001) return value.toExponential(1).replace("e+", "e");
	return String(Math.round(value * 1000) / 1000);
}

function colorOf(series: ChartSpec["series"][number]): string {
	const token = series.color ?? "accent";
	return `var(--chart-${token}, currentColor)`;
}

/** Build the whole picture as one detached <svg>. */
export function renderChart(spec: ChartSpec): SVGSVGElement {
	const { x, y } = domainOf(spec);
	const svg = el("svg", {
		viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
		class: "lh-chart",
		role: "img",
		"aria-label": spec.title ?? "chart",
		preserveAspectRatio: "xMidYMid meet",
	}) as SVGSVGElement;
	const plotLeft = PADDING.left;
	// The header is its own band: a title and a legend each get a line, and the
	// plot starts below both (an overlap there reads as a rendering bug).
	const headerTop = PADDING.top;
	const titleHeight = spec.title ? 22 : 0;
	const legendHeight = spec.series.some((series) => series.label) ? 18 : 0;
	const plotTop = headerTop + titleHeight + legendHeight;
	const plotRight = WIDTH - PADDING.right;
	const plotBottom = HEIGHT - PADDING.bottom;
	const scaleX = (value: number) => plotLeft + ((value - x.min) / (x.max - x.min)) * (plotRight - plotLeft);
	const scaleY = (value: number) => plotBottom - ((value - y.min) / (y.max - y.min)) * (plotBottom - plotTop);

	// The clip keeps a pole from painting a vertical streak across the plot.
	const clipId = `lh-chart-clip-${Math.random().toString(36).slice(2, 9)}`;
	const defs = el("defs", {});
	const clip = el("clipPath", { id: clipId });
	clip.append(el("rect", { x: plotLeft, y: plotTop, width: plotRight - plotLeft, height: plotBottom - plotTop }));
	defs.append(clip);
	svg.append(defs);

	if (spec.title) svg.append(text(spec.title, { x: plotLeft, y: headerTop + 13, class: "lh-chart__title" }));

	const xTicks = niceTicks(x.min, x.max);
	const yTicks = niceTicks(y.min, y.max);
	if (spec.grid !== false) {
		for (const tick of xTicks) svg.append(el("line", { x1: scaleX(tick), y1: plotTop, x2: scaleX(tick), y2: plotBottom, class: "lh-chart__grid", "data-reveal-step": 1 }));
		for (const tick of yTicks) svg.append(el("line", { x1: plotLeft, y1: scaleY(tick), x2: plotRight, y2: scaleY(tick), class: "lh-chart__grid", "data-reveal-step": 1 }));
	}

	// Axes sit on the origin when it is in view, otherwise on the frame edge.
	const axisY = y.min <= 0 && y.max >= 0 ? scaleY(0) : plotBottom;
	const axisX = x.min <= 0 && x.max >= 0 ? scaleX(0) : plotLeft;
	svg.append(el("line", { x1: plotLeft, y1: axisY, x2: plotRight, y2: axisY, class: "lh-chart__axis", "data-reveal-step": 0 }));
	svg.append(el("line", { x1: axisX, y1: plotTop, x2: axisX, y2: plotBottom, class: "lh-chart__axis", "data-reveal-step": 0 }));
	for (const tick of xTicks) svg.append(text(label(tick), { x: scaleX(tick), y: axisY + 18, class: "lh-chart__tick", "text-anchor": "middle", "data-reveal-step": 0 }));
	for (const tick of yTicks) {
		// The origin is labelled once: when the x axis crosses zero, the x tick
		// already puts a "0" there and a second one collides with it.
		if (tick === 0 && x.min <= 0 && x.max >= 0) continue;
		svg.append(text(label(tick), { x: axisX - 8, y: scaleY(tick) + 4, class: "lh-chart__tick", "text-anchor": "end", "data-reveal-step": 0 }));
	}
	if (spec.x?.label) svg.append(text(spec.x.label, { x: (plotLeft + plotRight) / 2, y: HEIGHT - 10, class: "lh-chart__label", "text-anchor": "middle", "data-reveal-step": 0 }));
	if (spec.y?.label) {
		const node = text(spec.y.label, { x: 0, y: 0, class: "lh-chart__label", "text-anchor": "middle", transform: `translate(16 ${(plotTop + plotBottom) / 2}) rotate(-90)`, "data-reveal-step": 0 });
		svg.append(node);
	}

	// Reveal order is the reading order: frame, then the grid, then one series
	// at a time, then the marks that name what just landed.
	const plot = el("g", { "clip-path": `url(#${clipId})` });
	for (const [seriesIndex, series] of spec.series.entries()) {
		const step = 2 + seriesIndex;
		const color = colorOf(series);
		if (series.bars) {
			const width = Math.max(2, (plotRight - plotLeft) / Math.max(series.bars.length * 1.6, 8));
			for (const [x0, height] of series.bars) {
				const top = scaleY(Math.max(height, 0));
				const bottom = scaleY(Math.min(height, 0));
				plot.append(el("rect", { x: scaleX(x0) - width / 2, y: top, width, height: Math.max(bottom - top, 1), fill: color, class: "lh-chart__bar", "data-reveal-step": step }));
			}
			continue;
		}
		if (series.points) {
			const ordered = [...series.points].sort((a, b) => a[0] - b[0]);
			const d = ordered.map(([px, py], index) => `${index === 0 ? "M" : "L"}${scaleX(px).toFixed(2)},${scaleY(py).toFixed(2)}`).join(" ");
			plot.append(el("path", { d, fill: "none", stroke: color, class: series.dashed ? "lh-chart__line lh-chart__line--dashed" : "lh-chart__line", "data-reveal-step": step }));
			for (const [px, py] of ordered) plot.append(el("circle", { cx: scaleX(px), cy: scaleY(py), r: 3.5, fill: color, class: "lh-chart__point", "data-reveal-step": step }));
			continue;
		}
		if (!series.fn) continue;
		const fn = compileFunction(series.fn);
		if (typeof fn === "string") continue;
		let d = "";
		let drawing = false;
		for (let step = 0; step <= SAMPLES; step += 1) {
			const px = x.min + ((x.max - x.min) * step) / SAMPLES;
			const py = fn(px);
			if (!Number.isFinite(py)) {
				drawing = false;
				continue;
			}
			d += `${drawing ? "L" : "M"}${scaleX(px).toFixed(2)},${scaleY(py).toFixed(2)} `;
			drawing = true;
		}
		plot.append(el("path", { d: d.trim(), fill: "none", stroke: color, class: series.dashed ? "lh-chart__line lh-chart__line--dashed" : "lh-chart__line", "data-reveal-step": step }));
	}
	svg.append(plot);

	const annotationStep = 2 + spec.series.length;
	for (const annotation of spec.annotations ?? []) {
		const cx = scaleX(annotation.at[0]);
		const cy = scaleY(annotation.at[1]);
		svg.append(el("circle", { cx, cy, r: 4.5, class: "lh-chart__marker", "data-reveal-step": annotationStep }));
		svg.append(text(annotation.text, { x: cx + 10, y: cy - 10, class: "lh-chart__note", "data-reveal-step": annotationStep }));
	}

	const labelled = spec.series.filter((series) => series.label);
	if (labelled.length) {
		let cursorX = plotLeft;
		for (const series of labelled) {
			const y0 = headerTop + titleHeight + 10;
			svg.append(el("line", { x1: cursorX, y1: y0, x2: cursorX + 16, y2: y0, stroke: colorOf(series), class: "lh-chart__line" }));
			const node = text(series.label!, { x: cursorX + 22, y: y0 + 4, class: "lh-chart__legend" });
			svg.append(node);
			cursorX += 30 + series.label!.length * 7.5;
		}
	}
	return svg;
}
