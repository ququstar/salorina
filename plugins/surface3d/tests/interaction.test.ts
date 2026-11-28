/**
 * The interaction contract: an in-column viewport never eats the session
 * scroll, and only an explicit click arms the gesture. These are the rules the
 * learner feels, so they are tested rather than assumed.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ZOOM_MAX,
	ZOOM_MIN,
	isRotationButton,
	nextOrbit,
	nextRadius,
	shouldActivate,
	shouldZoom,
} from "../src/interaction.ts";

describe("wheel ownership", () => {
	it("lets the page scroll while the surface is inert", () => {
		assert.equal(shouldZoom({ deltaY: 120, ctrlKey: false, metaKey: false }, false), false);
	});

	it("zooms once the learner has clicked in", () => {
		assert.equal(shouldZoom({ deltaY: -120, ctrlKey: false, metaKey: false }, true), true);
	});

	it("honours the platform pinch (ctrl+wheel) even while inert, without arming", () => {
		assert.equal(shouldZoom({ deltaY: -8, ctrlKey: true, metaKey: false }, false), true);
		assert.equal(shouldZoom({ deltaY: -8, ctrlKey: false, metaKey: true }, false), true);
	});
});

describe("zoom limits", () => {
	it("clamps to the useful range in both directions", () => {
		assert.equal(nextRadius(2, -10000), ZOOM_MIN);
		assert.equal(nextRadius(2, 10000), ZOOM_MAX);
	});

	it("moves in the direction of the wheel and stays inside the range", () => {
		const closer = nextRadius(2.5, -100);
		const farther = nextRadius(2.5, 100);
		assert.ok(closer < 2.5 && farther > 2.5);
		assert.ok(closer >= ZOOM_MIN && farther <= ZOOM_MAX);
	});
});

describe("orbit", () => {
	it("clamps the polar angle so the camera never flips under the floor", () => {
		const limits = { minPolar: 0.25, maxPolar: 1.4 };
		// Dragging DOWN brings the top of the object toward you → the camera
		// rises → polar shrinks (the OrbitControls convention).
		const draggedDown = nextOrbit({ azimuth: 0, polar: 0.8 }, 0, 10000, limits);
		const draggedUp = nextOrbit({ azimuth: 0, polar: 0.8 }, 0, -10000, limits);
		assert.equal(draggedDown.polar, limits.minPolar);
		assert.equal(draggedUp.polar, limits.maxPolar);
	});

	it("turns in the direction of the drag and wraps azimuth without jumping", () => {
		const moved = nextOrbit({ azimuth: 0, polar: 0.8 }, 100, 0, { minPolar: 0.2, maxPolar: 1.4 });
		assert.ok(moved.azimuth < 0, "dragging right turns the scene right");
		assert.equal(moved.polar, 0.8, "a horizontal drag does not tilt");
	});
});

describe("arming", () => {
	it("arms on a canvas click only", () => {
		assert.equal(shouldActivate("canvas", false), true);
		assert.equal(shouldActivate("outside", true), false);
		assert.equal(shouldActivate("escape", true), false);
	});

	it("starts a rotation only with the left button", () => {
		assert.equal(isRotationButton(0), true);
		assert.equal(isRotationButton(2), false);
		assert.equal(isRotationButton(1), false);
	});
});
