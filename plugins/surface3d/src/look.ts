/**
 * THE LOOK — the only file an appearance change needs to touch.
 *
 * Mechanics (camera, orbit, mesh, disposal) live in stage.ts and do not read
 * this file's internals: they build exactly what `StageLook` says. So a visual
 * pass can rewrite everything below without risking the geometry.
 *
 * The values here are a PLACEHOLDER on purpose — neutral, legible, and not
 * trying to be pretty. The real palette is being designed separately; when it
 * lands, only this function changes.
 *
 * Constraints any replacement must keep:
 *   - no external assets (no textures, no HDR, no fonts, no network)
 *   - one render pass: no depth of field, bloom or SSAO
 *   - both themes: `theme.dark` / `theme.token(name)`
 *   - at most 4 lights; 48×48 mesh must hold 60 fps on integrated graphics
 */

export type LightSpec =
	| { kind: "ambient"; color: string; intensity: number }
	| { kind: "hemisphere"; sky: string; ground: string; intensity: number }
	| { kind: "directional"; color: string; intensity: number; position: [number, number, number] };

export interface StageLook {
	background: { top: string; bottom: string };
	lights: LightSpec[];
	surface: { roughness: number; metalness: number; flatShading: boolean; opacity: number };
	ramp: { low: string; high: string };
	grid: { color: string; opacity: number; divisions: number };
	axes: { color: string; length: number };
	tone: { mode: "aces" | "neutral" | "linear"; exposure: number };
	camera: { position: [number, number, number]; fov: number; minPolar: number; maxPolar: number };
	fog: { color: string; near: number; far: number } | null;
}

export interface StageTheme {
	dark: boolean;
	/** A resolved CSS variable's colour, or null when the token is not set. */
	token: (name: string) => string | null;
}

export function stageLook(theme: StageTheme): StageLook {
	const background = theme.token("--background") ?? (theme.dark ? "#12141a" : "#ffffff");
	const ink = theme.token("--foreground") ?? (theme.dark ? "#e8eaf0" : "#14161c");
	const muted = theme.token("--muted-foreground") ?? (theme.dark ? "#8b90a0" : "#6b7280");
	return {
		background: { top: theme.dark ? "#171a21" : "#f7f8fa", bottom: background },
		lights: [
			{ kind: "ambient", color: ink, intensity: 0.45 },
			{ kind: "directional", color: "#ffffff", intensity: 1.15, position: [1.4, 1.8, 1.1] },
			{ kind: "directional", color: theme.dark ? "#7c8cff" : "#c9d2ff", intensity: 0.35, position: [-1.2, 0.6, -1.0] },
		],
		surface: { roughness: 0.42, metalness: 0.08, flatShading: false, opacity: 1 },
		ramp: { low: theme.dark ? "#2f6f7d" : "#7cc4d4", high: theme.dark ? "#e8b05a" : "#c2410c" },
		grid: { color: muted, opacity: 0.22, divisions: 10 },
		axes: { color: muted, length: 1.35 },
		tone: { mode: "aces", exposure: 1.05 },
		camera: { position: [1.65, 1.15, 1.85], fov: 42, minPolar: 0.25, maxPolar: Math.PI / 2 - 0.05 },
		fog: null,
	};
}
