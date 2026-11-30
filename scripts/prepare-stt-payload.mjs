/**
 * prepare-stt-payload.mjs — assemble the dictation payload the installer ships.
 *
 * Copies the runtime pieces into `stt-payload/`, which electron-builder then
 * lifts into resources/stt/:
 *
 *   server.mjs            the bridge
 *   node_modules/         ONLY the four packages it imports (ws, sherpa-onnx-node,
 *                         sherpa-onnx-win-x64, opencc-js) — not the app's 500 MB tree
 *   models/whisper-base/  the ONNX model (int8 files are preferred at load)
 *
 * Why a copy instead of shipping the app's node_modules: the bridge is a
 * separate process with a four-package dependency surface, and the app's tree
 * is a build-time concern, not a runtime one.
 *
 * The model source is configurable (LH_STT_MODEL_SOURCE or --model) because the
 * model is not in the repo: it comes from the sherpa-onnx release page.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
// 2026-11-30: --skip for a lite installer (no offline dictation). The model weights
// are ~375 MB of the 572 MB package; without them the app falls back to the
// configured cloud STT, the same path a user without local models already takes.
// The stale payload is deleted on purpose — electron-builder's filter would
// otherwise lift a previous build's copy into resources/stt.
if (process.argv.includes("--skip")) {
	const stale = path.join(ROOT, "stt-payload");
	fs.rmSync(stale, { recursive: true, force: true });
	console.log("[stt-payload] --skip: 不打包离线语音模型（删除旧 stt-payload；语音走云端 STT）");
	process.exit(0);
}
const PAYLOAD = path.join(ROOT, "stt-payload");
const SERVER = path.join(ROOT, "src", "stt-bridge", "server.mjs");

const MODEL_SOURCE =
	process.argv.find((a) => a.startsWith("--model="))?.slice("--model=".length) ??
	process.env.LH_STT_MODEL_SOURCE ??
	path.join("D:\\PatchKit\\tools\\stt-bridge\\models-sherpa\\sherpa-onnx-whisper-small");

const DEPS = ["ws", "sherpa-onnx-node", "sherpa-onnx-win-x64", "opencc-js"];

function copyDir(from, to) {
	fs.mkdirSync(to, { recursive: true });
	for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
		const src = path.join(from, entry.name);
		const dst = path.join(to, entry.name);
		if (entry.isDirectory()) copyDir(src, dst);
		else if (entry.isFile()) fs.copyFileSync(src, dst);
	}
}

fs.rmSync(PAYLOAD, { recursive: true, force: true });
fs.mkdirSync(PAYLOAD, { recursive: true });

// 1) the bridge itself
fs.copyFileSync(SERVER, path.join(PAYLOAD, "server.mjs"));
console.log("[stt-payload] server.mjs");

// 2) its four dependencies
const nm = path.join(PAYLOAD, "node_modules");
for (const dep of DEPS) {
	const from = path.join(ROOT, "node_modules", dep);
	if (!fs.existsSync(from)) {
		console.error(`[stt-payload] REFUSING: missing dependency ${dep} (npm i first)`);
		process.exit(1);
	}
	copyDir(from, path.join(nm, dep));
	console.log(`[stt-payload] node_modules/${dep}`);
}

// 3) the model — int8 files only: half the size at equal quality, and the
//    loader prefers them anyway.
const modelDest = path.join(PAYLOAD, "models", "whisper-base");
if (!fs.existsSync(MODEL_SOURCE)) {
	console.error(`[stt-payload] REFUSING: model source not found: ${MODEL_SOURCE}`);
	console.error("             pass --model=<dir> or set LH_STT_MODEL_SOURCE");
	process.exit(1);
}
fs.mkdirSync(modelDest, { recursive: true });
for (const name of fs.readdirSync(MODEL_SOURCE)) {
	if (!name.endsWith(".int8.onnx") && !name.endsWith("-tokens.txt")) continue;
	fs.copyFileSync(path.join(MODEL_SOURCE, name), path.join(modelDest, name));
	console.log(`[stt-payload] models/whisper-base/${name}`);
}

const mb = (dir) => {
	let total = 0;
	const walk = (d) => {
		for (const e of fs.readdirSync(d, { withFileTypes: true })) {
			const p = path.join(d, e.name);
			if (e.isDirectory()) walk(p);
			else if (e.isFile()) total += fs.statSync(p).size;
		}
	};
	walk(dir);
	return Math.round(total / 1024 / 1024);
};
console.log(`[stt-payload] ready: ${mb(PAYLOAD)} MB → ${PAYLOAD}`);
