import type { PluginFrontendContext } from "learnharness-plugin-api";
import { parseChartSpec, revealTiming, type RevealTiming } from "./spec.ts";
import { renderChart } from "./render.ts";

/**
 * Charts — one fence, spec in, picture out (salt fork, 2026-11-28).
 *
 * The teacher writes ```chart { … } and this renders it. Nothing else is
 * registered: no tool, no settings, no backend. A renderer that fails leaves
 * the readable source in place (the host's documented fallback), and a spec
 * error says what is wrong in one sentence so the next turn fixes it.
 *
 * `reveal` is the one motion this plugin does, and it is not decoration: the
 * picture appears in reading order (frame → grid → each series → the marks
 * that name what landed), so a learner can follow a construction instead of
 * receiving it whole. Web Animations, not a tween library — three to six
 * groups do not justify shipping one.
 */
export async function activate(ctx: PluginFrontendContext): Promise<() => void> {
	const unregister = ctx.registerCodeBlock({
		language: "chart",
		mount(container, block) {
			// A fence still being streamed has no closing ``` yet; leave the
			// host's source view alone until it is complete.
			if (block.incomplete) return;
			container.textContent = "";
			const parsed = parseChartSpec(block.source);
			if (!parsed.ok) {
				const note = document.createElement("pre");
				note.className = "lh-chart-error";
				note.textContent = `chart: ${parsed.error}`;
				container.append(note);
				return;
			}
			const svg = renderChart(parsed.spec);
			container.append(svg);
			const timing = revealTiming(parsed.spec);
			if (timing) revealInReadingOrder(svg, timing);
		},
	});
	return () => unregister();
}

/** Fade each reveal step in, in order. Silent when the learner asked for less
 *  motion — the picture is already correct without it. */
export function revealInReadingOrder(svg: SVGSVGElement, timing: RevealTiming): void {
	if (typeof window === "undefined") return;
	if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
	const steps = new Map<number, SVGElement[]>();
	for (const node of Array.from(svg.querySelectorAll<SVGElement>("[data-reveal-step]"))) {
		const step = Number(node.getAttribute("data-reveal-step"));
		if (!Number.isFinite(step)) continue;
		const bucket = steps.get(step);
		if (bucket) bucket.push(node);
		else steps.set(step, [node]);
	}
	for (const [step, nodes] of [...steps.entries()].sort((a, b) => a[0] - b[0])) {
		const delay = step * timing.stagger * 1000;
		for (const node of nodes) {
			if (typeof node.animate !== "function") continue;
			node.animate([{ opacity: 0 }, { opacity: 1 }], {
				duration: timing.duration * 1000,
				delay,
				easing: "ease-out",
				fill: "backwards",
			});
		}
	}
}
