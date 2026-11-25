/**
 * stt-bridge (Node) — the fork's offline dictation service, no Python.
 *
 * Why this exists: the Python bridge (D:\PatchKit\tools\stt-bridge) proved the
 * shape works but required a system Python plus a 460 MB CTranslate2 model —
 * fine on this machine, impossible to ship. sherpa-onnx ships prebuilt
 * binaries as npm packages and loads an ONNX model directly, so the whole
 * thing can ride inside the app.
 *
 * The wire protocol is UNCHANGED from the Python bridge, because the client
 * never learned about either one: the mic button speaks Deepgram's shape —
 * it sends raw linear16 PCM (16 kHz mono) and reads back
 *
 *   {"type":"Results","channel":{"alternatives":[{"transcript":…}]},"is_final":true}
 *
 * and sends {"type":"CloseStream"} when the learner stops. The app-side
 * /api/stt/token route hands the client this service's ws:// URL when
 * LH_DICTATION_WS is set; unset means no local engine and the button greys out.
 *
 * The one structural lesson kept from the Python first draft: receiving and
 * transcribing MUST be decoupled. Doing inference inside the receive loop
 * hung the socket for tens of seconds while the first model load ran, the
 * client's keepalive timed out with a 1011, and the learner's speech was
 * lost. So: receive → segment → queue; a single serial worker transcribes;
 * CloseStream waits for the queue to drain before closing.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import sherpa from "sherpa-onnx-node";
import * as OpenCC from "opencc-js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const SAMPLE_RATE = 16000;
const BYTES_PER_SEC = SAMPLE_RATE * 2; // linear16 mono

// Segmentation: rather half a second late than cutting one sentence in two.
const MIN_UTTER_SEC = 1.0; // too short to be speech, drop it
const MAX_UTTER_SEC = 15.0; // keep talking? still cut, or the latency grows forever
const SILENCE_SEC = 0.45; // quiet this long → the sentence ended
const RMS_GATE = 0.007; // below this it is silence (int16 normalized)

const PORT = Number(process.env.LH_STT_PORT ?? 47811);
const HOST = process.env.LH_STT_HOST ?? "127.0.0.1";
// Whisper's own prompt: small models hear "盐灯" as "顏登" without it.
const PROMPT = process.env.LH_WHISPER_PROMPT ?? "";

function log(msg) {
	process.stdout.write(`[stt] ${new Date().toTimeString().slice(0, 8)} ${msg}\n`);
}

/** The Deepgram→whisper language mapping (zh-CN / zh-Hans / zh-TW → zh). */
function normalizeLanguage(raw) {
	if (!raw) return undefined;
	const head = String(raw).split(",")[0].split("-")[0].trim().toLowerCase();
	const aliases = { cn: "zh", chs: "zh", cht: "zh", cmn: "zh" };
	return aliases[head] ?? head ?? undefined;
}

// whisper speaks Traditional Chinese for zh by default (sherpa's config has
// no prompt slot to change that), so convert on the way out. Traditional
// output is not wrong, it is just not what a mainland student expects to read.
const toSimplified = OpenCC.Converter({ from: "tw", to: "cn" });

function rmsOf(samples) {
	if (samples.length === 0) return 0;
	let sum = 0;
	for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
	return Math.sqrt(sum / samples.length);
}

/** int16 LE bytes → Float32 samples in [-1, 1]. */
function pcmToSamples(bytes) {
	const count = Math.floor(bytes.length / 2);
	const out = new Float32Array(count);
	for (let i = 0; i < count; i += 1) {
		out[i] = bytes.readInt16LE(i * 2) / 32768;
	}
	return out;
}

let recognizer = null;
let recognizerConfig = null;

/** Lazily build the sherpa offline recognizer from the model dir.
 *  Layout expected (sherpa's whisper packaging):
 *    dir/<name>-encoder.onnx, <name>-decoder.onnx, <name>-tokens.txt
 *  The model name defaults to whichever encoder is found, so the same code
 *  serves whisper-tiny / base / small without a build-time choice. */
function getRecognizer() {
	if (recognizer) return recognizer;
	const dir = process.env.LH_STT_MODEL_DIR ?? path.join(HERE, "models", "whisper-base");
	if (!fs.existsSync(dir)) {
		throw new Error(`STT model directory not found: ${dir}`);
	}
	const files = fs.readdirSync(dir);
	// int8 first: the same weights quantized, ~4x smaller and much faster on
	// CPU. sherpa's packages ship both; prefer the small one unless the
	// environment explicitly asks for fp32 (LH_STT_FP32=1).
	const preferInt8 = process.env.LH_STT_FP32 !== "1";
	const encoder = preferInt8
		? (files.find((f) => f.endsWith("-encoder.int8.onnx")) ?? files.find((f) => f.endsWith("-encoder.onnx")))
		: files.find((f) => f.endsWith("-encoder.onnx"));
	const decoder = preferInt8
		? (files.find((f) => f.endsWith("-decoder.int8.onnx")) ?? files.find((f) => f.endsWith("-decoder.onnx")))
		: files.find((f) => f.endsWith("-decoder.onnx"));
	const tokens = files.find((f) => f.endsWith("-tokens.txt"));
	if (!encoder || !decoder || !tokens) {
		throw new Error(`STT model dir is incomplete (need *-encoder.onnx, *-decoder.onnx, *-tokens.txt): ${dir}`);
	}
	const threads = Math.max(2, Math.floor((Number(process.env.NUMBER_OF_PROCESSORS) || 4) / 2));
	const started = Date.now();
	recognizerConfig = {
		modelConfig: {
			modelType: "whisper",
			whisper: {
				encoder: path.join(dir, encoder),
				decoder: path.join(dir, decoder),
				// language is per-utterance below; this is the boot default
				language: normalizeLanguage(process.env.LH_STT_LANGUAGE) ?? "zh",
				task: "transcribe",
			},
			tokens: path.join(dir, tokens),
			numThreads: threads,
			debug: 0,
			provider: "cpu",
		},
	};
	recognizer = new sherpa.OfflineRecognizer(recognizerConfig);
	log(`model ready in ${((Date.now() - started) / 1000).toFixed(1)}s (${dir})`);
	return recognizer;
}

/** One utterance → text. Pure except for the lazy recognizer. */
function transcribe(samples, language) {
	const rec = getRecognizer();
	if (language) {
		// The language is a model-config knob in sherpa, not a per-decode
		// argument; rebuild only when it actually changes (cheap compared to
		// the model load, and dictation sessions rarely switch).
		const normalized = normalizeLanguage(language);
		if (normalized && normalized !== recognizerConfig.modelConfig.whisper.language) {
			recognizerConfig.modelConfig.whisper.language = normalized;
			recognizer = new sherpa.OfflineRecognizer(recognizerConfig);
		}
	}
	const stream = recognizer.createStream();
	stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples });
	recognizer.decode(stream);
	const result = recognizer.getResult(stream);
	const raw = String(result?.text ?? "").trim();
	// Only zh rounds get the traditional→simplified pass; English and mixed
	// rounds are returned untouched.
	return /[\u4e00-\u9fff]/.test(raw) ? toSimplified(raw) : raw;
}

function sendFinal(ws, text) {
	ws.send(
		JSON.stringify({
			type: "Results",
			channel_index: [0, 1],
			duration: 0,
			start: 0,
			is_final: true,
			speech_final: true,
			channel: { alternatives: [{ transcript: text, confidence: 1, words: [] }] },
		}),
	);
}

/** Cut the accumulated buffer into one transcribable utterance.
 *  Returns null when the buffer should be discarded (too short / silent).
 *  IMPORTANT: this function does NOT clear the caller's buffer — a Buffer is
 *  passed by value in JS (reassigning the parameter only rebinds the local),
 *  so clearing must happen at the call site. Doing it here silently cut the
 *  same 6.6 s recording twice, producing two identical results. */
function segment(buf, reason) {
	if (buf.length < MIN_UTTER_SEC * BYTES_PER_SEC) return null;
	const samples = pcmToSamples(buf);
	const level = rmsOf(samples);
	if (level < RMS_GATE / 2) {
		log(`drop (${reason}) level=${level.toFixed(4)} too quiet`);
		return null;
	}
	return samples;
}

const server = new WebSocketServer({ host: HOST, port: PORT }, () => {
	log(`listening on ws://${HOST}:${PORT}`);
	try {
		getRecognizer();
		log("warm");
	} catch (err) {
		log(`warm-up failed (dictation will stay unavailable): ${err.message}`);
	}
});

server.on("connection", (ws) => {
	let buf = Buffer.alloc(0);
	let silenceAccum = 0; // seconds of trailing quiet
	let language;
	const queue = []; // [{ samples, reason }]
	let draining = false;
	let closing = false;

	const stats = { last: 0 };

	/** Serial worker: one transcription at a time, in arrival order. It never
	 *  blocks the receive path — that is the whole point. */
	const pump = () => {
		if (draining) return;
		draining = true;
		const step = () => {
			if (queue.length === 0) {
				draining = false;
				if (closing) ws.close(1000, "closed");
				return;
			}
			const item = queue.shift();
			const started = Date.now();
			let text = "";
			try {
				text = transcribe(item.samples, language);
			} catch (err) {
				log(`transcribe failed: ${err.message}`);
				queueMicrotask(step);
				return;
			}
			const took = (Date.now() - started) / 1000;
			if (text) {
				log(`final (${item.reason}) ${took.toFixed(2)}s ${(item.samples.length / SAMPLE_RATE).toFixed(1)}s audio :: ${text}`);
				try {
					sendFinal(ws, text);
				} catch {
					ws.terminate();
					return;
				}
			} else {
				log(`final (${item.reason}) ${took.toFixed(2)}s ${(item.samples.length / SAMPLE_RATE).toFixed(1)}s audio :: <empty>`);
			}
			setImmediate(step);
		};
		step();
	};

	const pushSegment = (reason) => {
		const samples = segment(buf, reason);
		// Clear HERE, not inside segment(): a Buffer parameter is passed by
		// value, so clearing it in the callee never reaches this buffer.
		buf = Buffer.alloc(0);
		if (samples) queue.push({ samples, reason });
		pump();
	};

	ws.on("message", (data, isBinary) => {
		if (!isBinary) {
			// Control frames: CloseStream ends the utterance; the language
			// arrives on the query string, but keep a text escape hatch too.
			try {
				const msg = JSON.parse(data.toString());
				if (msg?.type === "CloseStream") {
					pushSegment("close");
					closing = true;
					if (queue.length === 0 && !draining) ws.close(1000, "closed");
				} else if (msg?.type === "Language" && typeof msg.language === "string") {
					language = msg.language;
				}
			} catch {
				/* ignore malformed control frames */
			}
			return;
		}
		const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
		buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);

		// Cheap silence tracking on the incoming chunk: quiet time is what
		// ends a sentence, and the client streams continuously. The counters
		// MUST reset after a cut — otherwise every following chunk keeps
		// clearing an empty buffer and the same utterance is "cut" again and
		// again, which is how one recording became three identical results.
		const samples = pcmToSamples(chunk);
		const level = rmsOf(samples);
		if (level < RMS_GATE) silenceAccum += chunk.length / BYTES_PER_SEC;
		else silenceAccum = 0;

		const seconds = buf.length / BYTES_PER_SEC;
		if (silenceAccum >= SILENCE_SEC) {
			silenceAccum = 0;
			pushSegment("silence");
		} else if (seconds >= MAX_UTTER_SEC) {
			silenceAccum = 0;
			pushSegment("max");
		}
	});

	ws.on("close", () => {
		buf = Buffer.alloc(0);
		queue.length = 0;
	});

	ws.on("error", () => {
		/* client went away; nothing to report */
	});

	// The language can also arrive as ?language=zh-CN (top-level protocol).
	ws.on("open", () => {});
});

log(`starting (model: ${process.env.LH_STT_MODEL_DIR ?? "models/whisper-base"})`);

// Keep the process alive on unhandled rejections from a single bad session —
// one broken connection must never take the dictation service down.
process.on("uncaughtException", (err) => log(`uncaught: ${err.message}`));
process.on("unhandledRejection", (err) => log(`unhandled: ${err}`));
