/**
 * Geometry renderer 鈥?JSXGraph does the mathematics of the construction
 * (salt fork, 2026-11-28). This file only translates a validated spec into
 * board elements and hands back the cleanup.
 *
 * JSXGraph is vendored (src/vendor/jsxgraph.js, 996 KB, MIT) rather than
 * loaded from a CDN: the app is offline-first, and a construction that needs
 * the network is a construction that breaks on a train.
 */
import JXG from "./vendor/jsxgraph.cjs";
import type { GeometrySpec, Palette } from "./spec.ts";

/* The vendored UMD build exports the JXG namespace object; this alias keeps the
   rest of the file honest about it being an untyped third-party surface. */
const JXGLib: any = JXG as any;

export interface Theme {
	accent: string;
	muted: string;
	warm: string;
	cool: string;
	ink: string;
	border: string;
	background: string;
}

/** Resolve the app's palette now: JSXGraph writes SVG attributes, and a
 *  `var(--x)` attribute value would not paint. */
export function readTheme(root: HTMLElement = document.documentElement): Theme {
	const style = getComputedStyle(root);
	const value = (name: string, fallback: string) => {
		const raw = style.getPropertyValue(name).trim();
		return raw && !raw.startsWith("var(") ? raw : fallback;
	};
	const ink = value("--foreground", "#111827");
	return {
		accent: ink,
		muted: value("--muted-foreground", "#6b7280"),
		warm: "#c2410c",
		cool: "#0e7490",
		ink,
		border: value("--border", "#d1d5db"),
		background: value("--background", "#ffffff"),
	};
}

function color(theme: Theme, palette: Palette | undefined): string {
	if (!palette) return theme.ink;
	return palette === "accent" ? theme.accent : theme[palette];
}

const VIEW_FALLBACK = [-6, 6, -4.5, 4.5] as const;

/** Build the board. Returns the cleanup the host will run on unmount. */
export function renderGeometry(container: HTMLElement, spec: GeometrySpec): () => void {
	if (!JXG?.JSXGraph) throw new Error("the geometry engine did not load");
	const theme = readTheme();
	const view = spec.view ?? {};
	const [x0, x1] = view.x ?? [VIEW_FALLBACK[0], VIEW_FALLBACK[1]];
	const [y0, y1] = view.y ?? [VIEW_FALLBACK[2], VIEW_FALLBACK[3]];

	const stage = document.createElement("div");
	stage.className = "lh-geometry__stage";
	container.append(stage);
	const board = JXGLib.JSXGraph.initBoard(stage, {
		boundingbox: [x0, y0, x1, y1],
		axis: true,
		grid: false,
		showNavigation: false,
		showCopyright: false,
		keepaspectratio: true,
		pan: { enabled: false },
		zoom: { enabled: false },
		defaultAxes: {
			strokeColor: theme.muted,
			strokeOpacity: 0.75,
			strokeWidth: 1,
			ticks: { strokeColor: theme.muted, label: { strokeColor: theme.muted, fontSize: 11 } },
		},
	});

	const objects = new Map<string, any>();
	const kinds = new Map<string, string>();
	const stroke = { strokeColor: theme.ink, strokeWidth: 1.6, highlightStrokeColor: theme.warm };
	const soft = { ...stroke, strokeWidth: 1.2 };

	for (const element of spec.elements) {
		const palette = "color" in element ? element.color : undefined;
		const strokeColor = color(theme, palette);
		switch (element.type) {
			case "point": {
				const point = board.create("point", element.at, {
					name: element.name,
					fixed: element.fixed === true,
					size: 3,
					strokeColor,
					fillColor: strokeColor,
					highlightFillColor: theme.warm,
					label: { offset: [9, 9], strokeColor: theme.ink, fontSize: 13 },
				});
				objects.set(element.name, point);
				kinds.set(element.name, "point");
				break;
			}
			case "glider": {
				const host = objects.get(element.on);
				if (!host) break;
				const point = board.create("glider", [element.at[0], element.at[1], host], {
					name: element.name,
					size: 3,
					strokeColor: theme.cool,
					fillColor: theme.cool,
					highlightFillColor: theme.warm,
					label: { offset: [9, 9], strokeColor: theme.ink, fontSize: 13 },
				});
				objects.set(element.name, point);
				kinds.set(element.name, "point");
				break;
			}
			case "segment":
			case "line": {
				const from = objects.get(element.from);
				const to = objects.get(element.to);
				if (!from || !to) break;
				const node = board.create(
					element.type,
					[from, to],
					{ ...stroke, strokeColor, ...(element.dashed ? { dash: 2 } : {}) },
				);
				if (element.name) {
					objects.set(element.name, node);
					kinds.set(element.name, element.type);
				}
				break;
			}
			case "circle": {
				const center = objects.get(element.center);
				if (!center) break;
				const through = element.through ? objects.get(element.through) : undefined;
				const node = through
					? board.create("circle", [center, through], { ...soft, strokeColor, fillOpacity: 0, ...(element.dashed ? { dash: 2 } : {}) })
					: board.create("circle", [center, element.radius ?? 1], { ...soft, strokeColor, fillOpacity: 0, ...(element.dashed ? { dash: 2 } : {}) });
				if (element.name) {
					objects.set(element.name, node);
					kinds.set(element.name, "circle");
				}
				break;
			}
			case "polygon": {
				const points = element.points.map((name) => objects.get(name)).filter(Boolean);
				if (points.length !== element.points.length) break;
				const node = board.create("polygon", points, {
					borders: { strokeColor, strokeWidth: 1.6 },
					fillColor: strokeColor,
					fillOpacity: 0.1,
					highlightFillOpacity: 0.16,
				});
				if (element.name) {
					objects.set(element.name, node);
					kinds.set(element.name, "polygon");
				}
				break;
			}
			case "midpoint": {
				const a = objects.get(element.of[0]);
				const b = objects.get(element.of[1]);
				if (!a || !b) break;
				const node = board.create("midpoint", [a, b], { name: element.name, size: 2.5, fillColor: theme.cool, strokeColor: theme.cool, label: { offset: [9, 9], strokeColor: theme.ink, fontSize: 13 } });
				objects.set(element.name, node);
				kinds.set(element.name, "point");
				break;
			}
			case "intersection": {
				const a = objects.get(element.of[0]);
				const b = objects.get(element.of[1]);
				if (!a || !b) break;
				const node = board.create("intersection", [a, b, element.index ?? 0], { name: element.name, size: 2.5, fillColor: theme.warm, strokeColor: theme.warm, label: { offset: [9, 9], strokeColor: theme.ink, fontSize: 13 } });
				objects.set(element.name, node);
				kinds.set(element.name, "point");
				break;
			}
			case "perpendicular":
			case "parallel": {
				const from = objects.get(element.from);
				const to = objects.get(element.to);
				if (!from || !to) break;
				const node = board.create(element.type, [from, to], { ...soft, strokeColor: theme.cool, ...(element.name ? { name: element.name, label: { offset: [-14, 9], strokeColor: theme.cool } } : {}) });
				if (element.name) {
					objects.set(element.name, node);
					kinds.set(element.name, element.type);
				}
				break;
			}
			case "angle": {
				const points = element.points.map((name) => objects.get(name));
				if (points.some((point) => !point)) break;
				board.create("angle", points, { name: element.name ?? "", radius: 0.7, strokeColor: theme.warm, fillColor: theme.warm, fillOpacity: 0.15 });
				break;
			}
			case "text": {
				board.create("text", [element.at[0], element.at[1], element.text], { strokeColor: theme.ink, fontSize: 13, anchorX: "left", anchorY: "middle" });
				break;
			}
		}
	}

	return () => {
		try {
			JXGLib.JSXGraph.freeBoard(board);
		} catch {
			// A board already torn down needs nothing.
		}
		stage.remove();
	};
}
