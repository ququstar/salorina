/**
 * The geometry spec (salt fork, 2026-11-28) — a construction, not a picture.
 *
 * Same discipline as the chart fence: a JSON object with a closed vocabulary,
 * no code, every reference resolved before use so a spec can never ask for the
 * intersection of two things that do not exist. What makes this worth more
 * than a drawing is that the result is LIVE: a point the learner drags keeps
 * every circle, line and intersection true.
 */

export type Palette = "accent" | "muted" | "warm" | "cool" | "ink";

export type GeometryElement =
	| { type: "point"; name: string; at: [number, number]; fixed?: boolean; color?: Palette }
	| { type: "glider"; name: string; on: string; at: [number, number] }
	| { type: "segment"; from: string; to: string; name?: string; color?: Palette; dashed?: boolean }
	| { type: "line"; from: string; to: string; name?: string; color?: Palette; dashed?: boolean }
	| { type: "circle"; center: string; through?: string; radius?: number; name?: string; color?: Palette; dashed?: boolean }
	| { type: "polygon"; points: string[]; name?: string; color?: Palette }
	| { type: "midpoint"; of: [string, string]; name: string }
	| { type: "intersection"; of: [string, string]; name: string; index?: number }
	| { type: "perpendicular"; from: string; to: string; name?: string }
	| { type: "parallel"; from: string; to: string; name?: string }
	| { type: "angle"; points: [string, string, string]; name?: string }
	| { type: "text"; at: [number, number]; text: string };

export interface GeometrySpec {
	title?: string;
	view?: { x?: [number, number]; y?: [number, number] };
	elements: GeometryElement[];
}

export type ParseResult = { ok: true; spec: GeometrySpec } | { ok: false; error: string };

const MAX_ELEMENTS = 60;
const MAX_TEXT = 80;
const MAX_TITLE = 120;
const MAX_VALUE = 1e4;
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,11}$/;
/** Every element must be one of these; the field list is part of the contract. */
const KINDS = ["point", "glider", "segment", "line", "circle", "polygon", "midpoint", "intersection", "perpendicular", "parallel", "angle", "text"] as const;
const FIELDS: Record<string, readonly string[]> = {
	point: ["type", "name", "at", "fixed", "color"],
	glider: ["type", "name", "on", "at"],
	segment: ["type", "from", "to", "name", "color", "dashed"],
	line: ["type", "from", "to", "name", "color", "dashed"],
	circle: ["type", "center", "through", "radius", "name", "color", "dashed"],
	polygon: ["type", "points", "name", "color"],
	midpoint: ["type", "of", "name"],
	intersection: ["type", "of", "name", "index"],
	perpendicular: ["type", "from", "to", "name"],
	parallel: ["type", "from", "to", "name"],
	angle: ["type", "points", "name"],
	text: ["type", "at", "text"],
};
const CODE_SMELL = /<[a-z!/]|=>|\bfunction\b|\breturn\b|document\.|window\.|eval\(|new\s+[A-Z]/i;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_VALUE;
}

function pair(value: unknown): [number, number] | null {
	if (!Array.isArray(value) || value.length !== 2) return null;
	const [x, y] = value;
	return finite(x) && finite(y) ? [x, y] : null;
}

function checkText(value: unknown, where: string, max = MAX_TEXT): string | null {
	if (typeof value !== "string") return `${where} must be a string.`;
	if (value.length > max) return `${where} is too long (max ${max} characters).`;
	if (CODE_SMELL.test(value)) return `${where} looks like code. This fence takes a spec, not code.`;
	return null;
}

function checkPalette(value: unknown, where: string): string | null {
	if (value === undefined) return null;
	return ["accent", "muted", "warm", "cool", "ink"].includes(String(value))
		? null
		: `${where} must be one of accent, muted, warm, cool, ink.`;
}

/** Parse one fence body. Every failure is a sentence the model can act on. */
export function parseGeometrySpec(source: string): ParseResult {
	const text = source.trim();
	if (!text) return { ok: false, error: "The geometry fence is empty. Put the spec object inside it." };
	if (CODE_SMELL.test(text)) {
		return { ok: false, error: "That looks like code or markup. This fence takes a JSON spec, not code — for a hand-built instrument use the demo tool." };
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		return { ok: false, error: `The spec must be valid JSON (${error instanceof Error ? error.message : "parse failed"}).` };
	}
	if (!isRecord(raw)) return { ok: false, error: "The spec must be a JSON object." };
	const unknownTop = Object.keys(raw).filter((key) => !["title", "view", "elements"].includes(key));
	if (unknownTop.length) return { ok: false, error: `The spec has no field ${unknownTop.map((k) => `"${k}"`).join(", ")}. Allowed: title, view, elements.` };
	if (!Array.isArray(raw.elements) || raw.elements.length === 0) return { ok: false, error: "elements must be a non-empty array." };
	if (raw.elements.length > MAX_ELEMENTS) return { ok: false, error: `elements has ${raw.elements.length} entries (max ${MAX_ELEMENTS}).` };

	const spec: GeometrySpec = { elements: [] };
	if (raw.title !== undefined) {
		const problem = checkText(raw.title, "title", MAX_TITLE);
		if (problem) return { ok: false, error: problem };
		spec.title = raw.title as string;
	}
	if (raw.view !== undefined) {
		if (!isRecord(raw.view)) return { ok: false, error: "view must be an object like { \"x\": [-6, 6], \"y\": [-6, 6] }." };
		const view: { x?: [number, number]; y?: [number, number] } = {};
		for (const axis of ["x", "y"] as const) {
			const bounds = raw.view[axis];
			if (bounds === undefined) continue;
			const parsed = pair(bounds);
			if (!parsed) return { ok: false, error: `view.${axis} must be [min, max] numbers.` };
			if (parsed[0] >= parsed[1]) return { ok: false, error: `view.${axis}[0] must be below view.${axis}[1].` };
			view[axis] = parsed;
		}
		spec.view = view;
	}

	const defined = new Set<string>();
	for (const [index, entry] of raw.elements.entries()) {
		const where = `elements[${index}]`;
		if (!isRecord(entry)) return { ok: false, error: `${where} must be an object.` };
		const kind = String(entry.type ?? "");
		if (!(KINDS as readonly string[]).includes(kind)) {
			return { ok: false, error: `${where}.type must be one of ${KINDS.join(", ")}.` };
		}
		const unknown = Object.keys(entry).filter((key) => !FIELDS[kind]!.includes(key));
		if (unknown.length) {
			return { ok: false, error: `${where} (${kind}) has no field ${unknown.map((k) => `"${k}"`).join(", ")}. Allowed: ${FIELDS[kind]!.join(", ")}.` };
		}
		const needName = (value: unknown, label: string): string | null => {
			if (typeof value !== "string" || !NAME.test(value)) return `${where}.${label} must be a name like "A" or "c1" (letters, digits, underscore).`;
			if (defined.has(value)) return `${where}.${label} reuses the name "${value}".`;
			return null;
		};
		const needRef = (value: unknown, label: string): string | null => {
			if (typeof value !== "string" || !defined.has(value)) return `${where}.${label} must name something defined above it (points and constructs are available after they appear).`;
			return null;
		};
		const palette = checkPalette(entry.color, `${where}.color`);
		if (palette) return { ok: false, error: palette };
		if (entry.dashed !== undefined && typeof entry.dashed !== "boolean") return { ok: false, error: `${where}.dashed must be true or false.` };

		switch (kind as GeometryElement["type"]) {
			case "point": {
				const problem = needName(entry.name, "name");
				if (problem) return { ok: false, error: problem };
				const at = pair(entry.at);
				if (!at) return { ok: false, error: `${where}.at must be [x, y] numbers.` };
				if (entry.fixed !== undefined && typeof entry.fixed !== "boolean") return { ok: false, error: `${where}.fixed must be true or false.` };
				spec.elements.push({ type: "point", name: entry.name as string, at, ...(entry.fixed !== undefined ? { fixed: entry.fixed as boolean } : {}), ...(entry.color ? { color: entry.color as Palette } : {}) });
				defined.add(entry.name as string);
				break;
			}
			case "glider": {
				const problem = needName(entry.name, "name");
				if (problem) return { ok: false, error: problem };
				const on = needRef(entry.on, "on");
				if (on) return { ok: false, error: on };
				const at = pair(entry.at);
				if (!at) return { ok: false, error: `${where}.at must be [x, y] — where the point starts before it is snapped onto the curve.` };
				spec.elements.push({ type: "glider", name: entry.name as string, on: entry.on as string, at });
				defined.add(entry.name as string);
				break;
			}
			case "segment":
			case "line": {
				const from = needRef(entry.from, "from");
				if (from) return { ok: false, error: from };
				const to = needRef(entry.to, "to");
				if (to) return { ok: false, error: to };
				if (entry.from === entry.to) return { ok: false, error: `${where} needs two different points.` };
				if (entry.name !== undefined) {
					const problem = needName(entry.name, "name");
					if (problem) return { ok: false, error: problem };
				}
				spec.elements.push({ type: kind as "segment" | "line", from: entry.from as string, to: entry.to as string, ...(entry.name ? { name: entry.name as string } : {}), ...(entry.color ? { color: entry.color as Palette } : {}), ...(entry.dashed !== undefined ? { dashed: entry.dashed as boolean } : {}) });
				if (entry.name) defined.add(entry.name as string);
				break;
			}
			case "circle": {
				const center = needRef(entry.center, "center");
				if (center) return { ok: false, error: center };
				if (entry.through === undefined && entry.radius === undefined) return { ok: false, error: `${where} needs either "through" (a defined point) or "radius".` };
				if (entry.through !== undefined) {
					const through = needRef(entry.through, "through");
					if (through) return { ok: false, error: through };
				}
				if (entry.radius !== undefined && (!finite(entry.radius) || entry.radius <= 0)) return { ok: false, error: `${where}.radius must be a positive number.` };
				if (entry.name !== undefined) {
					const problem = needName(entry.name, "name");
					if (problem) return { ok: false, error: problem };
				}
				spec.elements.push({
					type: "circle",
					name: entry.name !== undefined ? (entry.name as string) : undefined,
					center: entry.center as string,
					...(entry.through !== undefined ? { through: entry.through as string } : {}),
					...(entry.radius !== undefined ? { radius: entry.radius as number } : {}),
					...(entry.color ? { color: entry.color as Palette } : {}),
					...(entry.dashed !== undefined ? { dashed: entry.dashed as boolean } : {}),
				});
				if (entry.name) defined.add(entry.name as string);
				break;
			}
			case "polygon": {
				if (!Array.isArray(entry.points) || entry.points.length < 3) return { ok: false, error: `${where}.points needs at least three names.` };
				for (const point of entry.points) {
					const problem = needRef(point, "points[]");
					if (problem) return { ok: false, error: problem };
				}
				if (entry.name !== undefined) {
					const problem = needName(entry.name, "name");
					if (problem) return { ok: false, error: problem };
				}
				spec.elements.push({ type: "polygon", points: entry.points as string[], ...(entry.name ? { name: entry.name as string } : {}), ...(entry.color ? { color: entry.color as Palette } : {}) });
				if (entry.name) defined.add(entry.name as string);
				break;
			}
			case "midpoint":
			case "intersection": {
				const problem = needName(entry.name, "name");
				if (problem) return { ok: false, error: problem };
				if (!Array.isArray(entry.of) || entry.of.length !== 2) return { ok: false, error: `${where}.of must name exactly two things.` };
				for (const reference of entry.of) {
					const missing = needRef(reference, "of[]");
					if (missing) return { ok: false, error: missing };
				}
				if (kind === "intersection" && entry.index !== undefined && (!Number.isInteger(entry.index) || (entry.index as number) < 0 || (entry.index as number) > 3)) {
					return { ok: false, error: `${where}.index must be 0, 1, 2 or 3 (which intersection of two curves to take).` };
				}
				spec.elements.push({
					type: kind as "midpoint" | "intersection",
					of: entry.of as [string, string],
					name: entry.name as string,
					...(kind === "intersection" && entry.index !== undefined ? { index: entry.index as number } : {}),
				});
				defined.add(entry.name as string);
				break;
			}
			case "perpendicular":
			case "parallel": {
				const from = needRef(entry.from, "from");
				if (from) return { ok: false, error: from };
				const to = needRef(entry.to, "to");
				if (to) return { ok: false, error: to };
				if (entry.name !== undefined) {
					const problem = needName(entry.name, "name");
					if (problem) return { ok: false, error: problem };
				}
				spec.elements.push({ type: kind as "perpendicular" | "parallel", from: entry.from as string, to: entry.to as string, ...(entry.name ? { name: entry.name as string } : {}) });
				if (entry.name) defined.add(entry.name as string);
				break;
			}
			case "angle": {
				if (!Array.isArray(entry.points) || entry.points.length !== 3) return { ok: false, error: `${where}.points must be three names: [arm, vertex, arm].` };
				for (const point of entry.points) {
					const problem = needRef(point, "points[]");
					if (problem) return { ok: false, error: problem };
				}
				if (entry.name !== undefined) {
					const problem = needName(entry.name, "name");
					if (problem) return { ok: false, error: problem };
				}
				spec.elements.push({ type: "angle", points: entry.points as [string, string, string], ...(entry.name ? { name: entry.name as string } : {}) });
				if (entry.name) defined.add(entry.name as string);
				break;
			}
			case "text": {
				const at = pair(entry.at);
				if (!at) return { ok: false, error: `${where}.at must be [x, y] numbers.` };
				const problem = checkText(entry.text, `${where}.text`);
				if (problem) return { ok: false, error: problem };
				spec.elements.push({ type: "text", at, text: entry.text as string });
				break;
			}
		}
	}
	return { ok: true, spec };
}
