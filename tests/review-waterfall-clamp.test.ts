import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clampWaterfallPreviewTop } from "../lib/review-workbench.ts";

/**
 * REV-5 preview clamp. The waterfall rail positions its hover preview card in
 * the portal-less panel; before this function existed the card could overflow
 * the panel bottom and the viewport. Pure arithmetic, so no DOM harness.
 */
describe("clampWaterfallPreviewTop (REV-5 preview clamp)", () => {
	it("returns 0 when the hovered row sits above the panel", () => {
		assert.equal(clampWaterfallPreviewTop({ rowTop: 10, panelTop: 40, panelHeight: 400 }), 0);
	});

	it("clamps to the panel bottom instead of overflowing it", () => {
		// raw = 500 - 40 = 460, panelMaxTop = 400 - 240 (default preview) = 160
		assert.equal(clampWaterfallPreviewTop({ rowTop: 500, panelTop: 40, panelHeight: 400 }), 160);
	});

	it("honours a custom previewHeight", () => {
		assert.equal(clampWaterfallPreviewTop({ rowTop: 500, panelTop: 0, panelHeight: 400, previewHeight: 100 }), 300);
	});

	it("clamps against the viewport when one is supplied", () => {
		// panelMaxTop = 560, viewportMaxTop = 700 - 12 - 240 - 0 = 448
		assert.equal(
			clampWaterfallPreviewTop({ rowTop: 900, panelTop: 0, panelHeight: 800, viewportHeight: 700 }),
			448,
		);
	});

	it("honours a custom margin", () => {
		// viewportMaxTop = 700 - 100 - 240 - 0 = 360
		assert.equal(
			clampWaterfallPreviewTop({ rowTop: 900, panelTop: 0, panelHeight: 800, viewportHeight: 700, margin: 100 }),
			360,
		);
	});

	it("never returns a negative offset", () => {
		assert.equal(clampWaterfallPreviewTop({ rowTop: 5, panelTop: 100, panelHeight: 300 }), 0);
	});
});
