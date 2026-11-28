/**
 * The motion budget (salt fork, 2026-11-28).
 *
 * A promise ("we will never use aurora/beams/sparkles") is worth nothing; a
 * check is worth something. This test fails when product code imports or names
 * one of the reference library's EXAGGERATED components, so the restrained-motion
 * decision is enforced by the suite instead of remembered.
 *
 * Why a name list and not a style rule: these components are recognisable by
 * name alone, and a visual judgment cannot be automated honestly. The list and
 * its rationale live in D:\PatchKit\work\design\refs\INDEX.md (「动效可用性台账」).
 * Adding a name there and here is the only way to widen the ban — deliberately
 * manual, so it cannot drift.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();

/** Exaggerated-tier components: the ceiling reference, never the product look. */
export const BANNED_EFFECTS = [
	"aurora-background",
	"background-beams",
	"background-cubes-grid",
	"cloud-shader",
	"lamp-effect",
	"github-globe",
	"3d-globe",
	"3d-marquee",
	"hero-parallax",
	"macbook-scroll",
	"tracing-beam",
	"wavy-background",
] as const;

/** Where product code lives. Docs, tests and vendor bundles are out of scope. */
const SCAN_ROOTS = ["components", "app", "lib", "plugins"];
const SKIP = [/node_modules/, /\/dist\//, /\/vendor\//, /\/\.sdk\//, /\/\.next\//, /\/tests\//];
const EXT = /\.(ts|tsx|css)$/;

function walk(dir: string, out: string[]): void {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		const posix = full.split(path.sep).join("/");
		if (SKIP.some((pattern) => pattern.test(`${posix}/`))) continue;
		if (entry.isDirectory()) walk(full, out);
		else if (EXT.test(entry.name)) out.push(full);
	}
}

/** Every (file, line) where a banned name appears. */
export function findBannedEffects(files: readonly string[]): Array<{ file: string; line: number; text: string }> {
	const hits: Array<{ file: string; line: number; text: string }> = [];
	for (const file of files) {
		let text: string;
		try {
			text = fs.readFileSync(file, "utf8");
		} catch {
			continue;
		}
		const lines = text.split(/\r?\n/);
		for (const [index, line] of lines.entries()) {
			const lowered = line.toLowerCase();
			for (const banned of BANNED_EFFECTS) {
				if (lowered.includes(banned)) hits.push({ file: path.relative(ROOT, file), line: index + 1, text: line.trim().slice(0, 120) });
			}
		}
	}
	return hits;
}

describe("the motion budget", () => {
	it("product code carries no exaggerated-effect component", () => {
		const files: string[] = [];
		for (const root of SCAN_ROOTS) walk(path.join(ROOT, root), files);
		assert.ok(files.length > 100, `expected to scan real product code, found ${files.length} files`);
		const hits = findBannedEffects(files);
		const report = hits.map((hit) => `  ${hit.file}:${hit.line}  ${hit.text}`).join("\n");
		assert.equal(hits.length, 0, `exaggerated-tier motion found in product code:\n${report}`);
	});

	it("sees a planted offence (the check is not vacuous)", () => {
		const probe = path.join(ROOT, "components", "__motion-budget-probe.txt");
		fs.writeFileSync(probe, "const look = 'aurora-background';\n");
		try {
			const hits = findBannedEffects([probe]);
			assert.equal(hits.length, 1);
			assert.equal(hits[0]!.line, 1);
		} finally {
			fs.rmSync(probe, { force: true });
		}
	});
});
