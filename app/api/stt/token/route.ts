/**
 * POST-less BYOK mint: the renderer never holds the real Deepgram key.
 *
 * The key lives server-side only (auth.json → process.env in the desktop
 * app; .env.local in dev — same seam as OPENROUTER_API_KEY). A dictation
 * run starts here: mint a short-lived access token (TTL 300s — a run can
 * outlast the 30s default), the renderer opens its WebSocket to Deepgram
 * with it, and audio flows renderer → Deepgram directly, never through
 * this server. The token is only checked at the WebSocket handshake, so
 * long dictation sessions survive the TTL fine (Deepgram docs).
 *
 * NOTE: the key needs ≥ Member permission in the Deepgram console to call
 * /auth/grant (their docs, token-based auth FAQ) — plain read/transcribe
 * keys return FORBIDDEN here.
 */
import { keyValue } from "@/src/server";
import { reachableBuiltinDictationUrl } from "@/src/server/local-dictation";

/**
 * Local bridge (2026-11-19): LH_DICTATION_WS, when set, points at a
 * speech-to-text service on this machine that speaks Deepgram's shape.
 * We then skip the grant entirely — no cloud key needed, no audio leaves
 * the box. `url` is echoed to the renderer, which prefers it over the
 * hard-coded Deepgram endpoint. Unset the variable and everything falls
 * back to the original cloud path, unchanged.
 */
export async function GET() {
	const localWs = process.env.LH_DICTATION_WS?.trim();
	if (localWs) {
		return Response.json({ token: "local", url: localWs });
	}

	// The BUNDLED bridge (salt fork, 2026-11-26) is a child of this app, so it
	// cannot set LH_DICTATION_WS before this server starts. Health already
	// probes its port; this route must answer the same way, or the mic greys
	// out correctly and then fails with "needs a Deepgram key" on the one
	// click that matters — that was 0.7.0's exact behavior.
	const builtin = await reachableBuiltinDictationUrl();
	if (builtin) {
		return Response.json({ token: "local", url: builtin });
	}

	const key = keyValue("DEEPGRAM_API_KEY");
	if (!key) {
		return Response.json(
			{ message: "No DEEPGRAM_API_KEY — add it to auth.json (desktop) or .env.local (dev)." },
			{ status: 503 },
		);
	}

	try {
		const res = await fetch("https://api.deepgram.com/v1/auth/grant", {
			method: "POST",
			headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" },
			body: JSON.stringify({ ttl_seconds: 300 }),
		});
		if (!res.ok) {
			const detail = await res.text();
			return Response.json(
				{ message: `Deepgram token grant failed (${res.status}): ${detail.slice(0, 200)}` },
				{ status: 502 },
			);
		}
		const data = (await res.json()) as { access_token?: string };
		if (!data.access_token) {
			return Response.json({ message: "Deepgram grant returned no token" }, { status: 502 });
		}
		return Response.json({ token: data.access_token });
	} catch {
		return Response.json({ message: "Deepgram unreachable" }, { status: 502 });
	}
}
