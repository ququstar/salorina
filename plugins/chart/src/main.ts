import type { PluginFrontendContext } from "learnharness-plugin-api";
import { parseChartSpec } from "./spec.ts";
import { renderChart } from "./render.ts";

/**
 * Charts — one fence, spec in, picture out (salt fork, 2026-11-28).
 *
 * The teacher writes ```chart { … } and this renders it. Nothing else is
 * registered: no tool, no settings, no backend. A renderer that fails leaves
 * the readable source in place (the host's documented fallback), and a spec
 * error says what is wrong in one sentence so the next turn fixes it.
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
			container.append(renderChart(parsed.spec));
		},
	});
	return () => unregister();
}
