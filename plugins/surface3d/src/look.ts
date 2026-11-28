/**
 * THE LOOK — the only file an appearance change needs to touch.
 *
 * Aesthetic direction (Colorina, 2026-11-28, v2 · Theme-Adaptive):
 *   "跟随主题色的清透釉瓷 / 建筑地形教具"
 *   Reads `--lh-accent` and `--background` from the active LearnHarness theme and
 *   derives an analogous (<= 50 deg hue span) monotonically-increasing-lightness
 *   ramp so RGB vertex interpolation stays luminous and never crosses muddy gray,
 *   while harmonizing seamlessly with SaltLamp x Colorina, Catppuccin, Rose Pine,
 *   Gruvbox, Ivory, and Default themes.
 *
 * Constraints kept:
 *   - zero external assets (no textures, no HDR, no fonts, no network)
 *   - single render pass (no DoF, bloom, or SSAO)
 *   - both dark & light themes via `theme.dark` / `theme.token(name)`
 *   - 4 lights max; no pure #000 / #fff; 48x48 mesh holds 60 fps on iGPU
 */

export type LightSpec =
	| { kind: "ambient"; color: string; intensity: number }
	| { kind: "hemisphere"; sky: string; ground: string; intensity: number }
	| { kind: "directional"; color: string; intensity: number; position: [number, number, number] }
	/** A lamp near the surface: the falloff is what makes the shading read as
	 *  "a light in the room" instead of "sunlight from very far away". */
	| {
			kind: "point";
			color: string;
			intensity: number;
			position: [number, number, number];
			distance?: number;
			decay?: number;
	  };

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

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v));
}

function parseRgb(input: string | null): [number, number, number] | null {
	if (!input) return null;
	const s = input.trim();
	const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(s);
	if (hex) {
		const raw = hex[1] ?? "";
		if (raw.length === 3) {
			return [parseInt(raw[0]! + raw[0]!, 16), parseInt(raw[1]! + raw[1]!, 16), parseInt(raw[2]! + raw[2]!, 16)];
		}
		return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)];
	}
	const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(s);
	if (rgb) {
		return [clamp(Math.round(Number(rgb[1])), 0, 255), clamp(Math.round(Number(rgb[2])), 0, 255), clamp(Math.round(Number(rgb[3])), 0, 255)];
	}
	return null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	if (max === min) return [0, 0, l];
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
	else if (max === gn) h = (bn - rn) / d + 2;
	else h = (rn - gn) / d + 4;
	return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
	const hue = ((h % 360) + 360) % 360;
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
	const m = l - c / 2;
	let r = 0, g = 0, b = 0;
	if (hue < 60) [r, g, b] = [c, x, 0];
	else if (hue < 120) [r, g, b] = [x, c, 0];
	else if (hue < 180) [r, g, b] = [0, c, x];
	else if (hue < 240) [r, g, b] = [0, x, c];
	else if (hue < 300) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];
	const toHex = (n: number) => clamp(Math.round((n + m) * 255), 0, 255).toString(16).padStart(2, "0");
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function derivePalette(theme: StageTheme) {
	const accentRaw = theme.token("--lh-accent") ?? theme.token("--primary");
	const parsed = parseRgb(accentRaw);
	const hsl = parsed ? rgbToHsl(parsed[0], parsed[1], parsed[2]) : null;
	// Neutral / monochrome themes fall back to a crisp crystalline slate-blue hue (214 deg).
	const hasChroma = hsl !== null && hsl[1] >= 0.14;
	const baseHue = hasChroma ? hsl[0] : 214;
	const baseSat = hasChroma ? hsl[1] : 0.62;

	if (theme.dark) {
		return {
			low: hslToHex(baseHue + 24, clamp(baseSat * 0.78, 0.4, 0.6), 0.24),
			high: hslToHex(baseHue - 26, clamp(baseSat * 1.05, 0.56, 0.78), 0.72),
			rim: hslToHex(baseHue - 10, clamp(baseSat * 0.95, 0.48, 0.74), 0.74),
			bgTop: hslToHex(baseHue + 10, clamp(baseSat * 0.25, 0.12, 0.22), 0.125),
		};
	}

	return {
		low: hslToHex(baseHue + 22, clamp(baseSat * 0.76, 0.38, 0.58), 0.3),
		high: hslToHex(baseHue - 24, clamp(baseSat * 0.96, 0.5, 0.72), 0.67),
		rim: hslToHex(baseHue - 12, clamp(baseSat * 0.7, 0.36, 0.58), 0.76),
		bgTop: hslToHex(baseHue + 6, clamp(baseSat * 0.16, 0.08, 0.16), 0.935),
	};
}

export function stageLook(theme: StageTheme): StageLook {
	const bgBottom = theme.token("--background") ?? (theme.dark ? "#10131a" : "#f6f5f1");
	const gridTint = theme.token("--border") ?? theme.token("--muted-foreground") ?? (theme.dark ? "#58627a" : "#9aa3b2");
	const axisTint = theme.token("--muted-foreground") ?? (theme.dark ? "#8b95ad" : "#646e80");
	const pal = derivePalette(theme);

	if (theme.dark) {
		return {
			background: { top: pal.bgTop, bottom: bgBottom },
			lights: [
				{ kind: "hemisphere", sky: "#d6e2f8", ground: "#222738", intensity: 0.72 },
				// The key used to be a directional light 2.8 units out and up; at
				// that distance the surface read flat and washed. A lamp with
				// decay sits in the room instead.
				{ kind: "point", color: "#f8f4ec", intensity: 9.5, position: [1.6, 2.0, 1.4], distance: 6.5, decay: 2 },
				{ kind: "directional", color: pal.rim, intensity: 0.72, position: [-2.4, 1.4, -1.9] },
				{ kind: "directional", color: "#cfd8ea", intensity: 0.24, position: [1.6, -0.5, -1.5] },
			],
			surface: { roughness: 0.36, metalness: 0.08, flatShading: false, opacity: 0.94 },
			ramp: { low: pal.low, high: pal.high },
			grid: { color: gridTint, opacity: 0.18, divisions: 12 },
			axes: { color: axisTint, length: 1.32 },
			tone: { mode: "aces", exposure: 1.05 },
			camera: { position: [1.85, 1.28, 1.95], fov: 38, minPolar: 0.22, maxPolar: Math.PI / 2 - 0.04 },
			fog: { color: bgBottom, near: 3.2, far: 6.2 },
		};
	}

	return {
		background: { top: pal.bgTop, bottom: bgBottom },
		lights: [
			{ kind: "hemisphere", sky: "#f5f7fc", ground: "#d6d2cc", intensity: 0.86 },
			{ kind: "point", color: "#fbf8f3", intensity: 8.6, position: [1.6, 2.0, 1.4], distance: 6.5, decay: 2 },
			{ kind: "directional", color: pal.rim, intensity: 0.48, position: [-2.4, 1.4, -1.9] },
			{ kind: "directional", color: "#dde2ec", intensity: 0.22, position: [1.6, -0.5, -1.5] },
		],
		surface: { roughness: 0.46, metalness: 0.04, flatShading: false, opacity: 0.96 },
		ramp: { low: pal.low, high: pal.high },
		grid: { color: gridTint, opacity: 0.18, divisions: 12 },
		axes: { color: axisTint, length: 1.32 },
		tone: { mode: "neutral", exposure: 1.02 },
		camera: { position: [1.85, 1.28, 1.95], fov: 38, minPolar: 0.22, maxPolar: Math.PI / 2 - 0.04 },
		fog: { color: bgBottom, near: 3.4, far: 6.6 },
	};
}
