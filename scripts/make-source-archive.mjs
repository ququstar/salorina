/**
 * make-source-archive.mjs — AGPL §6, made mechanical.
 *
 * Salorina has no public repository: the source ships WITH every distributed
 * build. This writes `dist/source.tar.gz` next to the installer, so "where is
 * the source" can never depend on somebody remembering to attach a zip.
 *
 * What goes in: everything a build is made FROM — src/, app/, components/,
 * electron/, scripts/, plugins/ (sources, not their dist), tests/, configs,
 * docs and the license/notice files.
 *
 * What stays out, and why:
 *   node_modules  dependencies are not source, and the tree is 500+ MB
 *   .next dist    build output, reproducible from the above
 *   dist          this directory (the archive itself lives here)
 *   data          the learner's own sessions — never shipped
 *   .git          the history, not the source; also huge
 *   tmp .changes  scratch and memory-blob stores
 *
 * Uses the system `tar` (bsdtar ships with Windows 10+) rather than a JS
 * archiver: no new dependency, and it is fast on tens of thousands of files.
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "dist");
const OUT = path.join(DIST, "source.tar.gz");

const EXCLUDES = [
	"node_modules",
	".next",
	"dist",
	"data",
	".git",
	"tmp",
	".changes",
	"build/icon.icon",
	"core-plugins/*/dist",
	"stt-payload",
	"plugins/*/dist",
	"public/plugin-authoring",
];

if (!fs.existsSync(DIST)) fs.mkdirSync(DIST, { recursive: true });
if (fs.existsSync(OUT)) fs.rmSync(OUT);

const args = ["-czf", OUT, "-C", ROOT];
for (const entry of EXCLUDES) args.push(`--exclude=${entry}`);
args.push(".");

console.log(`[source] archiving the build's source into ${path.relative(ROOT, OUT)} ...`);
const started = Date.now();
execFileSync("tar", args, { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] });

const mb = Math.round((fs.statSync(OUT).size / 1024 / 1024) * 10) / 10;
console.log(`[source] done: source.tar.gz ${mb} MB in ${((Date.now() - started) / 1000).toFixed(1)}s`);
