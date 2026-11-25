/**
 * Offline dictation, started by the app (salt fork, 2026-11-25).
 *
 * The mic button talks to a Deepgram-shaped WebSocket. Historically that was
 * either the cloud or a Python bridge the learner had to install. This starts
 * the in-repo Node bridge instead: sherpa-onnx (prebuilt binary, loads inside
 * Electron's own Node ABI — verified) + an ONNX model, spawned as a child of
 * the app because a native addon cannot be loaded from inside the asar.
 *
 * Failure is always soft. Every path that cannot start the service logs one
 * line and returns null; the app keeps running and `/api/stt/health` reports
 * "none", which greys the mic button instead of lying about availability.
 *
 * Not started at all when:
 *   - LH_DICTATION_WS is set (the user pointed at their own service), or
 *   - the model directory is missing (a build without the payload).
 */
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

/** Where the packaged payload lives: resources/stt/ */
const STT_DIR = () => path.join(process.resourcesPath, "stt", "stt-payload");
const MODEL_DIR = () => path.join(STT_DIR(), "models", "whisper-base");
const SERVER = () => path.join(STT_DIR(), "server.mjs");

/**
 * Start the bridge as a child process (Electron run as Node). Returns the
 * child, or null when it must not / cannot start.
 */
function startDictation({ log }) {
	if (process.env.LH_DICTATION_WS) {
		log(`dictation: external service configured (${process.env.LH_DICTATION_WS}), not starting the local one`);
		return null;
	}
	if (!fs.existsSync(SERVER())) {
		log("dictation: no bundled stt payload (server.mjs missing), disabled");
		return null;
	}
	if (!fs.existsSync(MODEL_DIR())) {
		log(`dictation: model missing at ${MODEL_DIR()}, disabled`);
		return null;
	}

	const child = spawn(process.execPath, [SERVER()], {
		env: {
			...process.env,
			// The same binary, told to behave as a plain Node process: this is
			// what makes the native sherpa addon load (Electron's Node ABI is
			// the one the packaged binary is built for).
			ELECTRON_RUN_AS_NODE: "1",
			LH_STT_MODEL_DIR: MODEL_DIR(),
			LH_STT_LANGUAGE: "zh",
			LH_STT_PORT: String(process.env.LH_STT_PORT ?? "47811"),
			LH_STT_HOST: "127.0.0.1",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});

	child.stdout.on("data", (buf) => {
		for (const line of buf.toString().split("\n")) {
			const text = line.trim();
			if (text) log(`dictation: ${text}`);
		}
	});
	child.stderr.on("data", (buf) => {
		const text = buf.toString().trim();
		if (text) log(`dictation err: ${text.split("\n")[0]}`);
	});
	// No restart loop: a service that dies is a dead feature, not an app crash.
	child.on("exit", (code, signal) => log(`dictation: exited (code=${code} signal=${signal})`));
	child.on("error", (err) => log(`dictation: spawn failed: ${err.message}`));

	log(`dictation: started (model ${MODEL_DIR()})`);
	return child;
}

/** Stop the child on quit; synchronous enough for will-quit. */
function stopDictation(child) {
	if (!child || child.killed) return;
	try {
		child.kill();
	} catch {
		/* already gone */
	}
}

module.exports = { startDictation, stopDictation };
