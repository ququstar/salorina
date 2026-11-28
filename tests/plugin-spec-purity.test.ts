/**
 * Purity guard for core visual plugin spec parsers (salt 0.7.9).
 *
 * src/server/fence-lint.ts imports parseChartSpec, parseGeometrySpec, and
 * parseSurfaceSpec directly so server validation and client rendering share
 * one source of truth. That relies on each spec.ts staying pure TypeScript
 * with zero imports (no DOM, no three.js, no JSXGraph, no plugin SDK).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const SPEC_FILES = [
	"plugins/chart/src/spec.ts",
	"plugins/geometry/src/spec.ts",
	"plugins/surface3d/src/spec.ts",
];

describe("visual plugin spec.ts purity", () => {
	for (const rel of SPEC_FILES) {
		it(`${rel} has zero import/require statements`, () => {
			const full = path.resolve(process.cwd(), rel);
			const source = fs.readFileSync(full, "utf8");
			const stripped = source
				.replace(/\/\*[\s\S]*?\*\//g, "")
				.replace(/\/\/.*$/gm, "");
			assert.doesNotMatch(stripped, /^\s*import\s/m, `${rel} must not contain import statements`);
			assert.doesNotMatch(stripped, /\brequire\s*\(/, `${rel} must not call require()`);
		});
	}
});
