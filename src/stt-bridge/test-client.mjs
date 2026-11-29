/**
 * Manual test client for the dictation bridge.
 *
 * Reads a wav, strips its 44-byte header, streams the PCM at 100 ms chunks
 * (the same shape the app's mic path sends), then CloseStream and prints every
 * Results payload it receives.
 *
 *   node test-client.mjs [audio.wav] [--port 47811]
 */
import { WebSocket } from "ws";
import { readFileSync, readdirSync } from "node:fs";
import * as path from "node:path";

const portIndex = process.argv.indexOf("--port");
const port = portIndex !== -1 ? process.argv[portIndex + 1] : (process.env.STT_PORT ?? "47811");
const positional = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--port");
const explicitWav = positional.find((a) => a.endsWith(".wav"));

// Local dev helper: pass --dir=… or set LH_STT_TEST_WAVS; the fallback is this
// machine's sherpa model folder.
const DEFAULT_DIR = process.env.LH_STT_TEST_WAVS?.trim() || "D:\\PatchKit\\tools\\stt-bridge\\models-sherpa\\sherpa-onnx-whisper-base\\test_wavs";
const wavPath =
	explicitWav ?? path.join(DEFAULT_DIR, readdirSync(DEFAULT_DIR).find((f) => f.endsWith(".wav")));

const wav = readFileSync(wavPath);
const pcm = wav.subarray(44); // strip the WAV header → raw linear16 mono
console.log(`[client] ${path.basename(wavPath)}: ${(pcm.length / 32000).toFixed(1)}s audio, port ${port}`);

const ws = new WebSocket(`ws://127.0.0.1:${port}`);

ws.on("open", () => {
	console.log("[client] connected");
	const chunk = 3200; // 100 ms
	let off = 0;
	const timer = setInterval(() => {
		if (off >= pcm.length) {
			clearInterval(timer);
			ws.send(JSON.stringify({ type: "CloseStream" }));
			setTimeout(() => {
				ws.close();
				process.exit(0);
			}, 20000);
			return;
		}
		ws.send(pcm.subarray(off, off + chunk));
		off += chunk;
	}, 100);
});

ws.on("message", (data) => {
	try {
		const msg = JSON.parse(data.toString());
		if (msg.type === "Results") {
			console.log(`[client] RESULT: ${msg.channel.alternatives[0].transcript}`);
		}
	} catch {
		/* ignore non-Results frames */
	}
});

ws.on("error", (err) => {
	console.error(`[client] err ${err.message}`);
	process.exit(1);
});
