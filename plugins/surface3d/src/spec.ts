/**
 * The surface spec (salt fork, 2026-11-28) — a function of two variables and
 * nothing else.
 *
 * Same discipline as the chart and geometry fences: a closed JSON vocabulary,
 * no code, and one whitelisted expression grammar. The teacher never describes
 * a scene; it hands over a function and the bounds, and the host owns the
 * stage (see look.ts for what is deliberately not negotiable there).
 */

export interface SurfaceSpec {
	title?: string;
	fn: string;
	x: [number, number];
	y: [number, number];
	/** Grid resolution per axis (12–64). Higher is smoother and slower. */
	resolution: number;
	colorBy: "height" | "none";
	view?: { from: [number, number, number] };
}

export type ParseResult = { ok: true; spec: SurfaceSpec } | { ok: false; error: string };

const MAX_EXPRESSION = 200;
const MAX_VALUE = 1e4;
const MIN_RESOLUTION = 12;
const MAX_RESOLUTION = 64;
const DEFAULT_RESOLUTION = 48;
const CODE_SMELL = /<[a-z!/]|=>|\bfunction\b|\breturn\b|document\.|window\.|eval\(|new\s+[A-Z]/i;

const FUNCTIONS: Record<string, (value: number) => number> = {
	sin: Math.sin,
	cos: Math.cos,
	tan: Math.tan,
	asin: Math.asin,
	acos: Math.acos,
	atan: Math.atan,
	atan2: Math.atan,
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
	const [a, b] = value;
	return finite(a) && finite(b) ? [a, b] : null;
}

function triple(value: unknown): [number, number, number] | null {
	if (!Array.isArray(value) || value.length !== 3) return null;
	const [a, b, c] = value;
	return finite(a) && finite(b) && finite(c) ? [a, b, c] : null;
}

/** Compile `f(x, y)` over the whitelisted grammar; returns an error sentence. */
export function compileSurface(expression: string): ((x: number, y: number) => number) | string {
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

	function sum(): (x: number, y: number) => number {
		let left = product();
		for (;;) {
			const ch = peek();
			if (ch !== "+" && ch !== "-") return left;
			at += 1;
			const right = product();
			const inner = left;
			left = ch === "+" ? (x, y) => inner(x, y) + right(x, y) : (x, y) => inner(x, y) - right(x, y);
		}
	}
	function product(): (x: number, y: number) => number {
		let left = unary();
		for (;;) {
			const ch = peek();
			if (ch !== "*" && ch !== "/") return left;
			at += 1;
			const right = unary();
			const inner = left;
			left = ch === "*" ? (x, y) => inner(x, y) * right(x, y) : (x, y) => inner(x, y) / right(x, y);
		}
	}
	function unary(): (x: number, y: number) => number {
		const ch = peek();
		if (ch === "-") {
			at += 1;
			const inner = unary();
			return (x, y) => -inner(x, y);
		}
		if (ch === "+") {
			at += 1;
			return unary();
		}
		return power();
	}
	function power(): (x: number, y: number) => number {
		const base = primary();
		if (peek() !== "^") return base;
		at += 1;
		const exponent = unary();
		return (x, y) => base(x, y) ** exponent(x, y);
	}
	function primary(): (x: number, y: number) => number {
		const ch = peek();
		if (ch === "(") {
			at += 1;
			const inner = sum();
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
		if (name === "y") return (_x, y) => y;
		if (name === "r") return (x, y) => Math.hypot(x, y);
		if (name in CONSTANTS) {
			const value = CONSTANTS[name]!;
			return () => value;
		}
		if (name in FUNCTIONS) {
			if (peek() !== "(") fail(`"${name}" needs a parenthesised argument, e.g. ${name}(x).`);
			at += 1;
			const argument = sum();
			if (peek() !== ")") fail(`"${name}(" is missing its closing parenthesis.`);
			at += 1;
			const fn = FUNCTIONS[name]!;
			return (x, y) => fn(argument(x, y));
		}
		return fail(`unknown name "${name}". Allowed: x, y, r, ${Object.keys(CONSTANTS).join(", ")}, and the functions ${Object.keys(FUNCTIONS).join(", ")}.`);
	}

	try {
		const fn = sum();
		skip();
		if (at < source.length) return `unexpected "${source.slice(at)}" after the expression.`;
		return fn;
	} catch (error) {
		return error instanceof Error ? error.message : "invalid expression.";
	}
}

/** Parse one fence body. Every failure is a sentence the model can act on. */
export function parseSurfaceSpec(source: string): ParseResult {
	const text = source.trim();
	if (!text) return { ok: false, error: "The surface fence is empty. Put the spec object inside it." };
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
	const unknown = Object.keys(raw).filter((key) => !["title", "surface", "colorBy", "view"].includes(key));
	if (unknown.length) {
		return { ok: false, error: `The spec has no field ${unknown.map((key) => `"${key}"`).join(", ")}. Allowed: title, surface, colorBy, view.` };
	}
	if (!isRecord(raw.surface)) return { ok: false, error: 'surface must be an object like { "fn": "sin(x)*cos(y)", "x": [-3,3], "y": [-3,3] }.' };
	const surface = raw.surface;
	const unknownSurface = Object.keys(surface).filter((key) => !["fn", "x", "y", "resolution"].includes(key));
	if (unknownSurface.length) {
		return { ok: false, error: `surface has no field ${unknownSurface.map((key) => `"${key}"`).join(", ")}. Allowed: fn, x, y, resolution.` };
	}
	if (typeof surface.fn !== "string" || !surface.fn.trim()) return { ok: false, error: 'surface.fn must be a non-empty expression of x and y, e.g. "sin(x)*cos(y)".' };
	const compiled = compileSurface(surface.fn);
	if (typeof compiled === "string") return { ok: false, error: `surface.fn: ${compiled}` };
	const x = pair(surface.x);
	if (!x) return { ok: false, error: "surface.x must be [min, max] numbers." };
	const y = pair(surface.y);
	if (!y) return { ok: false, error: "surface.y must be [min, max] numbers." };
	if (x[0] >= x[1]) return { ok: false, error: "surface.x[0] must be below surface.x[1]." };
	if (y[0] >= y[1]) return { ok: false, error: "surface.y[0] must be below surface.y[1]." };

	const spec: SurfaceSpec = { fn: surface.fn.trim(), x, y, resolution: DEFAULT_RESOLUTION, colorBy: "height" };
	if (surface.resolution !== undefined) {
		if (typeof surface.resolution !== "number" || !Number.isFinite(surface.resolution)) return { ok: false, error: "surface.resolution must be a number." };
		spec.resolution = Math.min(MAX_RESOLUTION, Math.max(MIN_RESOLUTION, Math.round(surface.resolution)));
	}
	if (raw.colorBy !== undefined) {
		if (raw.colorBy !== "height" && raw.colorBy !== "none") return { ok: false, error: 'colorBy must be "height" or "none".' };
		spec.colorBy = raw.colorBy;
	}
	if (raw.title !== undefined) {
		if (typeof raw.title !== "string") return { ok: false, error: "title must be a string." };
		if (raw.title.length > 120) return { ok: false, error: "title is too long (max 120 characters)." };
		if (CODE_SMELL.test(raw.title)) return { ok: false, error: "title looks like code. This fence takes a spec, not code." };
		spec.title = raw.title;
	}
	if (raw.view !== undefined) {
		if (!isRecord(raw.view)) return { ok: false, error: 'view must be an object like { "from": [1.6, 1.2, 1.8] }.' };
		if (raw.view.from !== undefined) {
			const from = triple(raw.view.from);
			if (!from) return { ok: false, error: "view.from must be [x, y, z] numbers." };
			spec.view = { from };
		}
	}
	// The camera must see something: a surface that is flat everywhere still
	// renders, but one that is undefined everywhere is a mistake worth naming.
	let samples = 0;
	let finiteSamples = 0;
	for (let i = 0; i <= 12; i += 1) {
		for (let j = 0; j <= 12; j += 1) {
			const px = x[0] + ((x[1] - x[0]) * i) / 12;
			const py = y[0] + ((y[1] - y[0]) * j) / 12;
			const value = compiled(px, py);
			samples += 1;
			if (Number.isFinite(value)) finiteSamples += 1;
		}
	}
	if (finiteSamples === 0) return { ok: false, error: "surface.fn is not finite anywhere in that x/y range — check for a division by zero or a domain the function cannot take." };
	return { ok: true, spec };
}
