import type { PluginFrontendContext } from "learnharness-plugin-api";
import { parseGeometrySpec } from "./spec.ts";
import { renderGeometry } from "./render.ts";

/** Re-exported so the renderer can be exercised on its own (the browser test
 *  builds a board from a spec without going through a whole lesson). */
export { parseGeometrySpec, renderGeometry };

/**
 * Geometry — one fence, a live construction out (salt fork, 2026-11-28).
 *
 * The teacher writes ```geometry { … } and the host builds a JSXGraph board
 * from a closed JSON vocabulary. Nothing here is a picture: points drag, and
 * every segment, circle, midpoint, intersection and angle follows, because a
 * construction that stops being true when you move a point was never a
 * construction — it was a drawing.
 */
export async function activate(ctx: PluginFrontendContext): Promise<() => void> {
	const unregister = ctx.registerCodeBlock({
		language: "geometry",
		mount(container, block) {
			if (block.incomplete) return;
			container.textContent = "";
			const parsed = parseGeometrySpec(block.source);
			if (!parsed.ok) {
				const note = document.createElement("pre");
				note.className = "lh-geometry-error";
				note.textContent = `geometry: ${parsed.error}`;
				container.append(note);
				return;
			}
			const title = parsed.spec.title;
			if (title) {
				const heading = document.createElement("div");
				heading.className = "lh-geometry__title";
				heading.textContent = title;
				container.append(heading);
			}
			try {
				return renderGeometry(container, parsed.spec);
			} catch (error) {
				const note = document.createElement("pre");
				note.className = "lh-geometry-error";
				note.textContent = `geometry: ${error instanceof Error ? error.message : String(error)}`;
				container.append(note);
			}
		},
	});
	return () => unregister();
}
