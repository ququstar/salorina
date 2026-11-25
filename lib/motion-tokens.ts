/**
 * Unified motion & tactile interaction constants for the custom edition.
 *
 * Centralizes spring curves, micro-easing, hit-target minimums, and
 * drag/drop geometry so the left rail, right shelf, micro-prompt rail,
 * and dock transitions share one calm, tactile study-room feel.
 */

export const STUDY_SPRING = {
	type: "spring" as const,
	stiffness: 420,
	damping: 34,
	mass: 0.8,
};

export const DRAWER_SPRING = {
	type: "spring" as const,
	stiffness: 360,
	damping: 32,
	mass: 0.9,
};

export const MICRO_EASE = [0.22, 1, 0.36, 1] as const;

export const MICRO_TRANSITION = {
	duration: 0.16,
	ease: MICRO_EASE,
};

export const DRAG_METRICS = {
	cardDragScale: 0.985,
	dropTargetScale: 1.015,
	edgeDropIdlePx: 20,
	edgeDropActivePx: 64,
	hitTargetMinPx: 32,
	rightShelfWidthPx: 300,
	middleMinReadingWidthPx: 940,
} as const;

export const TACTILE_PRESS_CLASS = "lh-tactile min-h-8 min-w-8 select-none cursor-pointer";
