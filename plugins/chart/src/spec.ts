/**
 * The chart spec — the ONLY thing the teacher may write (salt fork, 2026-11-28).
 *
 * The point of this file is the thing it refuses: a fence body is a small JSON
 * spec, never code. There is no `script`, no `html`, no callback — a model that
 * wants to hand-roll an axis has nowhere to put it. The one expression language
 * is the whitelisted one below: numbers, `x`, arithmetic, and a fixed function
 * table. That is what makes "the library draws it" enforceable rather than
 * merely requested.
 */

export interface ChartAxis {
	min?: number;
	max?: number;
	label?: string;
}

export interface ChartSeries {
	/** A curve of y = f(x) over the x range. */
	fn?: string;
	/** Explicit points, drawn as a polyline through them. */
	points?: Array<[number, number]>;
	/** Explicit bars: [x, height], drawn from y = 0. */
	bars?: Array<[number, number]>;
	label?: string;
	color?: "accent" | "muted" | "warm" | "cool" | "ink";
	dashed?: boolean;
}

export interface ChartAnnotation {
	at: [number, number];
	text: string;
}

export interface ChartSpec {
	title?: string;
	x?: ChartAxis;
	y?: ChartAxis;
	grid?: boolean;
	series: ChartSeries[];
	annotations?: ChartAnnotation[];
	/** Reveal the picture in the order it is meant to be read. `true` uses the
	 *  house timing; an object tunes it. Off by default: a redraw of an old
	 *  message must not replay an animation the learner already watched. */
	reveal?: boolean | { duration?: number; stagger?: number };
}

export type ParseResult = { ok: true; spec: ChartSpec } | { ok: false; error: string };

const MAX_SERIES = 4;
const MAX_POINTS = 400;
const MAX_ANNOTATIONS = 12;
const MAX_TITLE = 120;
const MAX_EXPRESSION = 200;
const MAX_VALUE = 1e6;
/** Reveal timing bounds, in seconds — long enough to be seen, short enough to
 *  not hold up reading (the total is duration + stagger × steps). */
const REVEAL_MIN_DURATION = 0.15;
const REVEAL_MAX_DURATION = 1.2;
const REVEAL_MIN_STAGGER = 0;
const REVEAL_MAX_STAGGER = 0.6;

const TOP_KEYS = ["title", "x", "y", "grid", "series", "annotations", "reveal"] as const;
const SERIES_KEYS = ["fn", "points", "bars", "label", "color", "dashed"] as const;
const AXIS_KEYS = ["min", "max", "label"] as const;
const ANNOTATION_KEYS = ["at", "text"] as const;

/** Everything a fence body must never contain: this is a spec, not a program. */
const CODE_SMELL = /<[a-z!/]|=>|\bfunction\b|\breturn\b|\bclass\b|document\.|window\.|requestAnimationFrame|setInterval|eval\(|new\s+[A-Z]/i;

const FUNCTIONS: Record<string, (value: number) => number> = {
	sin: Math.sin,
	cos: Math.cos,
	tan: Math.tan,
	asin: Math.asin,
	acos: Math.acos,
	atan: Math.atan,
	sinh: Math.sinh,
	cosh: Math.cosh,
	tanh: Math.tanh,
	exp: Math.exp,
	ln: Math.log,
	log: Math.log10,
	sqrt: Math.sqrt,
	abs: Math.abs,
	floor: Math.floor,
	ceil: Math.ceil,
	round: Math.round,
	sign: Math.sign,
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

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

function rejectUnknownKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): string | null {
	const unknown = Object.keys(value).filter((key) => !(allowed as readonly string[]).includes(key));
	if (!unknown.length) return null;
	return `${where} has no field ${unknown.map((key) => `"${key}"`).join(", ")}. Allowed: ${allowed.join(", ")}. This fence takes a spec, not code — for a hand-built instrument use the demo tool.`;
}

function checkText(value: unknown, where: string): string | null {
	if (typeof value !== "string") return `${where} must be a string.`;
	if (value.length > MAX_TITLE) return `${where} is too long (max ${MAX_TITLE} characters).`;
	if (CODE_SMELL.test(value)) return `${where} looks like code. This fence takes a spec, not code — labels are plain text.`;
	return null;
}

function parseAxis(value: unknown, where: string): ChartAxis | string {
	if (!isRecord(value)) return `${where} must be an object.`;
	const unknown = rejectUnknownKeys(value, AXIS_KEYS, where);
	if (unknown) return unknown;
	const axis: ChartAxis = {};
	if (value.min !== undefined) {
		if (!finite(value.min)) return `${where}.min must be a number.`;
		axis.min = value.min;
	}
	if (value.max !== undefined) {
		if (!finite(value.max)) return `${where}.max must be a number.`;
		axis.max = value.max;
	}
	if (axis.min !== undefined && axis.max !== undefined && axis.min >= axis.max) return `${where}.min must be below ${where}.max.`;
	if (value.label !== undefined) {
		const problem = checkText(value.label, `${where}.label`);
		if (problem) return problem;
		axis.label = String(value.label);
	}
	return axis;
}

function parseSeries(value: unknown, index: number): ChartSeries | string {
	const where = `series[${index}]`;
	if (!isRecord(value)) return `${where} must be an object.`;
	const unknown = rejectUnknownKeys(value, SERIES_KEYS, where);
	if (unknown) return unknown;
	const series: ChartSeries = {};
	const forms = ["fn", "points", "bars"].filter((key) => value[key] !== undefined);
	if (forms.length !== 1) return `${where} needs exactly one of "fn", "points" or "bars" (got ${forms.length ? forms.join(", ") : "none"}).`;
	if (value.fn !== undefined) {
		if (typeof value.fn !== "string" || !value.fn.trim()) return `${where}.fn must be a non-empty expression.`;
		const compiled = compileFunction(value.fn);
		if (typeof compiled === "string") return `${where}.fn: ${compiled}`;
		series.fn = value.fn.trim();
	}
	if (value.points !== undefined) {
		if (!Array.isArray(value.points) || value.points.length === 0) return `${where}.points must be a non-empty array.`;
		if (value.points.length > MAX_POINTS) return `${where}.points has ${value.points.length} entries (max ${MAX_POINTS}).`;
		const points: Array<[number, number]> = [];
		for (const [at, entry] of value.points.entries()) {
			const point = pair(entry);
			if (!point) return `${where}.points[${at}] must be [x, y] numbers.`;
			points.push(point);
		}
		series.points = points;
	}
	if (value.bars !== undefined) {
		if (!Array.isArray(value.bars) || value.bars.length === 0) return `${where}.bars must be a non-empty array.`;
		if (value.bars.length > MAX_POINTS) return `${where}.bars has ${value.bars.length} entries (max ${MAX_POINTS}).`;
		const bars: Array<[number, number]> = [];
		for (const [at, entry] of value.bars.entries()) {
			const bar = pair(entry);
			if (!bar) return `${where}.bars[${at}] must be [x, height] numbers.`;
			bars.push(bar);
		}
		series.bars = bars;
	}
	if (value.label !== undefined) {
		const problem = checkText(value.label, `${where}.label`);
		if (problem) return problem;
		series.label = String(value.label);
	}
	if (value.color !== undefined) {
		if (!["accent", "muted", "warm", "cool", "ink"].includes(String(value.color))) {
			return `${where}.color must be one of accent, muted, warm, cool, ink.`;
		}
		series.color = value.color as ChartSeries["color"];
	}
	if (value.dashed !== undefined) {
		if (typeof value.dashed !== "boolean") return `${where}.dashed must be true or false.`;
		series.dashed = value.dashed;
	}
	return series;
}

/** Parse one fence body. Every failure is a sentence the model can act on. */
export function parseChartSpec(source: string): ParseResult {
	const text = source.trim();
	if (!text) return { ok: false, error: "The chart fence is empty. Put the spec object inside it." };
	if (CODE_SMELL.test(text)) {
		return {
			ok: false,
			error: "That looks like code or markup, not a spec. This fence takes a JSON object — for a hand-built instrument, use the demo tool instead.",
		};
	}
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		return { ok: false, error: `The spec must be valid JSON (${error instanceof Error ? error.message : "parse failed"}).` };
	}
	if (!isRecord(raw)) return { ok: false, error: "The spec must be a JSON object." };
	const unknown = rejectUnknownKeys(raw, TOP_KEYS, "The spec");
	if (unknown) return { ok: false, error: unknown };

	const spec: ChartSpec = { series: [] };
	if (raw.title !== undefined) {
		const problem = checkText(raw.title, "title");
		if (problem) return { ok: false, error: problem };
		spec.title = raw.title as string;
	}
	for (const key of ["x", "y"] as const) {
		if (raw[key] === undefined) continue;
		const axis = parseAxis(raw[key], key);
		if (typeof axis === "string") return { ok: false, error: axis };
		spec[key] = axis;
	}
	if (raw.grid !== undefined) {
		if (typeof raw.grid !== "boolean") return { ok: false, error: "grid must be true or false." };
		spec.grid = raw.grid;
	}
	if (raw.reveal !== undefined) {
		if (raw.reveal === true || raw.reveal === false) {
			spec.reveal = raw.reveal;
		} else if (isRecord(raw.reveal)) {
			const unknownReveal = rejectUnknownKeys(raw.reveal, ["duration", "stagger"], "reveal");
			if (unknownReveal) return { ok: false, error: unknownReveal };
			const reveal: { duration?: number; stagger?: number } = {};
			if (raw.reveal.duration !== undefined) {
				if (!finite(raw.reveal.duration)) return { ok: false, error: "reveal.duration must be a number of seconds." };
				reveal.duration = Math.min(REVEAL_MAX_DURATION, Math.max(REVEAL_MIN_DURATION, raw.reveal.duration));
			}
			if (raw.reveal.stagger !== undefined) {
				if (!finite(raw.reveal.stagger)) return { ok: false, error: "reveal.stagger must be a number of seconds." };
				reveal.stagger = Math.min(REVEAL_MAX_STAGGER, Math.max(REVEAL_MIN_STAGGER, raw.reveal.stagger));
			}
			spec.reveal = reveal;
		} else {
			return { ok: false, error: 'reveal must be true, false, or { "duration": seconds, "stagger": seconds }.' };
		}
	}
	if (!Array.isArray(raw.series) || raw.series.length === 0) return { ok: false, error: "series must be a non-empty array." };
	if (raw.series.length > MAX_SERIES) return { ok: false, error: `series has ${raw.series.length} entries (max ${MAX_SERIES}).` };
	for (const [index, entry] of raw.series.entries()) {
		const series = parseSeries(entry, index);
		if (typeof series === "string") return { ok: false, error: series };
		spec.series.push(series);
	}
	if (raw.annotations !== undefined) {
		if (!Array.isArray(raw.annotations)) return { ok: false, error: "annotations must be an array." };
		if (raw.annotations.length > MAX_ANNOTATIONS) return { ok: false, error: `annotations has ${raw.annotations.length} entries (max ${MAX_ANNOTATIONS}).` };
		const annotations: ChartAnnotation[] = [];
		for (const [index, entry] of raw.annotations.entries()) {
			if (!isRecord(entry)) return { ok: false, error: `annotations[${index}] must be an object.` };
			const unknownKey = rejectUnknownKeys(entry, ANNOTATION_KEYS, `annotations[${index}]`);
			if (unknownKey) return { ok: false, error: unknownKey };
			const at = pair(entry.at);
			if (!at) return { ok: false, error: `annotations[${index}].at must be [x, y] numbers.` };
			const problem = checkText(entry.text, `annotations[${index}].text`);
			if (problem) return { ok: false, error: problem };
			annotations.push({ at, text: entry.text as string });
		}
		spec.annotations = annotations;
	}
	return { ok: true, spec };
}

/**
 * Compile the whitelisted expression grammar into a plain function.
 * Returns an error sentence instead of throwing, so the caller reuses one path.
 */
export function compileFunction(expression: string): ((x: number) => number) | string {
	const source = expression.trim();
	if (!source) return "the expression is empty.";
	if (source.length > MAX_EXPRESSION) return `the expression is longer than ${MAX_EXPRESSION} characters.`;
	let at = 0;

	const skip = () => {
		while (at < source.length && /\s/.test(source[at]!)) at += 1;
	};
	const peek = () => {
		skip();
		return source[at];
	};
	const fail = (message: string): never => {
		throw new Error(message);
	};

	function parseSum(): (x: number) => number {
		let left = parseProduct();
		for (;;) {
			const ch = peek();
			if (ch !== "+" && ch !== "-") return left;
			at += 1;
			const right = parseProduct();
			const inner = left;
			left = ch === "+" ? (x) => inner(x) + right(x) : (x) => inner(x) - right(x);
		}
	}
	function parseProduct(): (x: number) => number {
		let left = parseUnary();
		for (;;) {
			const ch = peek();
			if (ch !== "*" && ch !== "/") return left;
			at += 1;
			const right = parseUnary();
			const inner = left;
			left = ch === "*" ? (x) => inner(x) * right(x) : (x) => inner(x) / right(x);
		}
	}
	function parseUnary(): (x: number) => number {
		const ch = peek();
		if (ch === "-") {
			at += 1;
			const inner = parseUnary();
			return (x) => -inner(x);
		}
		if (ch === "+") {
			at += 1;
			return parseUnary();
		}
		return parsePower();
	}
	function parsePower(): (x: number) => number {
		const base = parsePrimary();
		if (peek() !== "^") return base;
		at += 1;
		const exponent = parseUnary();
		return (x) => base(x) ** exponent(x);
	}
	function parsePrimary(): (x: number) => number {
		const ch = peek();
		if (ch === "(") {
			at += 1;
			const inner = parseSum();
			if (peek() !== ")") fail("a closing parenthesis is missing.");
			at += 1;
			return inner;
		}
		if (ch === undefined) fail("the expression ends early.");
		const numberMatch = /^\d+(\.\d+)?|^\.\d+/.exec(source.slice(at));
		if (numberMatch) {
			at += numberMatch[0].length;
			const value = Number(numberMatch[0]);
			return () => value;
		}
		const nameMatch = /^[a-z][a-z0-9_]*/i.exec(source.slice(at));
		if (!nameMatch) fail(`unexpected character "${source[at]}" at position ${at + 1}.`);
		const name = nameMatch![0].toLowerCase();
		at += nameMatch![0].length;
		if (name === "x") return (x) => x;
		if (name in CONSTANTS) {
			const value = CONSTANTS[name]!;
			return () => value;
		}
		if (name in FUNCTIONS) {
			if (peek() !== "(") fail(`"${name}" needs a parenthesised argument, e.g. ${name}(x).`);
			at += 1;
			const argument = parseSum();
			if (peek() !== ")") fail(`"${name}(" is missing its closing parenthesis.`);
			at += 1;
			const fn = FUNCTIONS[name]!;
			return (x) => fn(argument(x));
		}
		return fail(`unknown name "${name}". Allowed: x, ${Object.keys(CONSTANTS).join(", ")}, and the functions ${Object.keys(FUNCTIONS).join(", ")}.`);
	}

	try {
		const fn = parseSum();
		skip();
		if (at < source.length) return `unexpected "${source.slice(at)}" after the expression.`;
		// Reject expressions that never mention x only when the caller wants a curve;
		// a constant curve is legitimate (y = 2), so nothing more to check here.
		return fn;
	} catch (error) {
		return error instanceof Error ? error.message : "invalid expression.";
	}
}

export interface RevealTiming {
	duration: number;
	stagger: number;
}

/** The house timing, or the teacher's tuned one; null when nothing animates. */
export function revealTiming(spec: ChartSpec): RevealTiming | null {
	if (!spec.reveal) return null;
	if (spec.reveal === true) return { duration: 0.42, stagger: 0.14 };
	return {
		duration: spec.reveal.duration ?? 0.42,
		stagger: spec.reveal.stagger ?? 0.14,
	};
}
