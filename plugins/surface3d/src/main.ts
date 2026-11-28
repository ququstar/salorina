import type { PluginFrontendContext } from "learnharness-plugin-api";
import { parseSurfaceSpec } from "./spec.ts";
import { renderSurface } from "./stage.ts";
import { stageLook } from "./look.ts";

/** Re-exported so the stage and the look can be exercised on their own (the
 *  look preview page imports these directly). */
export { parseSurfaceSpec, renderSurface, stageLook };

/**
 * Surface 3D — one fence, a rotatable surface out (salt fork, 2026-11-28).
 *
 * The teacher writes ```surface3d { … } and hands over a function of two
 * variables. The host owns the stage: camera, lights, grid, material, colour
 * ramp. That split is the point — a scene written by a model every time is a
 * different scene every time, and the appearance budget belongs to one place
 * (look.ts) instead of to every lesson.
 */
export async function activate(ctx: PluginFrontendContext): Promise<() => void> {
	const unregister = ctx.registerCodeBlock({
		language: "surface3d",
		mount(container, block) {
			if (block.incomplete) return;
			container.textContent = "";
			const parsed = parseSurfaceSpec(block.source);
			if (!parsed.ok) {
				const note = document.createElement("pre");
				note.className = "lh-surface3d-error";
				note.textContent = `surface3d: ${parsed.error}`;
				container.append(note);
				return;
			}
			const spec = parsed.spec;
			if (spec.title) {
				const heading = document.createElement("div");
				heading.className = "lh-surface3d__title";
				heading.textContent = spec.title;
				container.append(heading);
			}
			const caption = document.createElement("div");
			caption.className = "lh-surface3d__caption";
			caption.textContent = `f(x, y) = ${spec.fn}  ·  x ∈ [${spec.x[0]}, ${spec.x[1]}]  ·  y ∈ [${spec.y[0]}, ${spec.y[1]}]  ·  drag to turn, scroll to zoom`;
			container.append(caption);
			try {
				return renderSurface(container, spec);
			} catch (error) {
				const note = document.createElement("pre");
				note.className = "lh-surface3d-error";
				note.textContent = `surface3d: ${error instanceof Error ? error.message : String(error)}`;
				container.append(note);
			}
		},
	});
	return () => unregister();
}
