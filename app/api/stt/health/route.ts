/**
 * Dictation health (salt fork, contract 6, 2026-11-25).
 *
 * The stock token route answers `{ token: "local", url }` the moment
 * LH_DICTATION_WS is set — it never asks whether that service is alive.
 * When the bridge is down the renderer then opens a WebSocket, fails, and
 * reports Deepgram-branded errors ("Deepgram connection lost (1006)") for a
 * path that has nothing to do with Deepgram, sometimes steering a Chinese
 * student to a cloud key they do not need.
 *
 * This route answers the honest question instead: is there a dictation
 * service this app can actually reach right now?
 *
 *   { available: true,  mode: "local", url }   local bridge reachable
 *   { available: true,  mode: "cloud" }        no bridge, Deepgram key present
 *   { available: false, mode: "none", reason } nothing usable — the button
 *                                              greys out, no brand leakage
 *
 * The probe is a TCP connect, not a WebSocket handshake: it proves the port
 * is open (the failure mode that actually happens) without speaking the
 * protocol and without leaking a request into the service's logs.
 */
import { keyValue } from "@/src/server";
import { probeTcp, reachableBuiltinDictationUrl } from "@/src/server/local-dictation";

export async function GET() {
	const localWs = process.env.LH_DICTATION_WS?.trim();

	if (localWs) {
		let host = "127.0.0.1";
		let port = 0;
		try {
			const parsed = new URL(localWs);
			host = parsed.hostname || host;
			port = Number(parsed.port || (parsed.protocol === "wss:" ? 443 : 80));
		} catch {
			// A malformed LH_DICTATION_WS must not fall through to the cloud
			// path: the user asked for local. Report it honestly.
			return Response.json({
				available: false,
				mode: "none",
				reason: "本地听写地址格式不对（LH_DICTATION_WS）",
			});
		}
		const alive = port > 0 && (await probeTcp(host, port));
		if (alive) {
			return Response.json({ available: true, mode: "local", url: localWs });
		}
		return Response.json({
			available: false,
			mode: "none",
			reason: "本地听写服务没在跑（端口不通），暂时用不了语音",
		});
	}

	// The bundled bridge is a CHILD of this app, started after this server
	// process — so it cannot set an env var the server would see. Its port is
	// the contract (src/server/local-dictation.ts): probe it directly and
	// answer the real question ("can this app reach a local dictation service
	// right now?"), not "was a variable set?". Without this the packaged app
	// started its own bridge, logged "warm", and the UI still said no local
	// service existed.
	const builtin = await reachableBuiltinDictationUrl();
	if (builtin) {
		return Response.json({ available: true, mode: "local", url: builtin });
	}

	const key = keyValue("DEEPGRAM_API_KEY");
	if (key) {
		return Response.json({ available: true, mode: "cloud" });
	}
	return Response.json({
		available: false,
		mode: "none",
		reason: "没有本地听写服务，也没有配置云端听写",
	});
}
