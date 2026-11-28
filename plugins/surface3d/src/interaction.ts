/**
 * Surface 3D interaction rules (salt fork, 2026-11-28) — the decisions, kept
 * out of the renderer so they can be tested and read.
 *
 * The contract exists because of a measured annoyance: a rotatable surface sits
 * IN the lesson column, and anything that eats the wheel eats the session
 * scroll. The house rule (see demo-card.tsx, the same finding) is that an
 * in-column viewport never traps the page. So the stage is INERT until the
 * learner deliberately activates it; after that it owns the gesture until
 * Escape or a click outside.
 */

export const ZOOM_MIN = 1.6;
export const ZOOM_MAX = 4.5;
const ORBIT_RADIANS_PER_PIXEL = 0.006;
const ZOOM_EXPONENT = 0.0012;

export type ActivationTarget = "canvas" | "outside" | "escape";

/**
 * Zoom this wheel event, or let it scroll the page?
 *
 * Inactive + no modifier → the page scrolls (the whole point).
 * Active → the surface zooms.
 * Ctrl/⌘ anywhere → zoom anyway, without changing the active state: the
 * browser's own pinch gesture also arrives as ctrl+wheel, and swallowing it
 * would be the same trap in a different hat.
 */
export function shouldZoom(event: { deltaY: number; ctrlKey: boolean; metaKey: boolean }, active: boolean): boolean {
	if (event.ctrlKey || event.metaKey) return true;
	return active;
}

export function nextRadius(current: number, deltaY: number, min: number = ZOOM_MIN, max: number = ZOOM_MAX): number {
	const next = current * Math.exp(deltaY * ZOOM_EXPONENT);
	return Math.max(min, Math.min(max, next));
}

export interface OrbitState {
	azimuth: number;
	polar: number;
}

export interface PolarLimits {
	minPolar: number;
	maxPolar: number;
}

/** Apply a drag of (dx, dy) pixels, clamping the polar angle to the look's
 *  limits so the camera never flips through the floor. */
export function nextOrbit(state: OrbitState, dx: number, dy: number, limits: PolarLimits): OrbitState {
	const polar = state.polar - dy * ORBIT_RADIANS_PER_PIXEL;
	return {
		azimuth: state.azimuth - dx * ORBIT_RADIANS_PER_PIXEL,
		polar: Math.max(limits.minPolar, Math.min(limits.maxPolar, polar)),
	};
}

/** Only a click on the canvas arms the gesture; Escape or a click elsewhere
 *  disarms it. */
export function shouldActivate(target: ActivationTarget, active: boolean): boolean {
	if (target === "canvas") return true;
	return false;
}

/** A left-button press is the only press that starts a rotation. */
export function isRotationButton(button: number): boolean {
	return button === 0;
}
