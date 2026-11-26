/**
 * The bundled local dictation bridge (salt fork, 2026-11-26).
 *
 * The bridge is a CHILD PROCESS of the desktop app: it is spawned after this
 * server process exists, so it can never set `LH_DICTATION_WS` in the server's
 * environment. Its port IS the contract. Everything that has to answer "can
 * this app dictate right now?" asks here, not the environment:
 *
 *   - `/api/stt/health`  — greys the mic out, or points it at the bridge
 *   - `/api/stt/token`   — hands the renderer `{ token: "local", url }`, which
 *                          is what actually makes the WebSocket connect
 *
 * Two separate routes learning the same rule separately is exactly how 0.7.0
 * shipped a working bridge next to a UI that said "no local dictation
 * service": health knew about the port and the token route still demanded a
 * Deepgram key.
 */
import net from "node:net";

const PROBE_TIMEOUT_MS = 800;

/** Where the bundled bridge listens unless something overrides it. */
export function builtinDictationPort(env: Record<string, string | undefined> = process.env): number {
	return Number(env.LH_STT_PORT ?? 47811);
}

/** The URL the renderer should open when the bundled bridge answers. */
export function builtinDictationUrl(port: number): string {
	return `ws://127.0.0.1:${port}/v1/listen`;
}

/**
 * A TCP connect, not a WebSocket handshake: it proves the port is open (the
 * failure mode that actually happens) without speaking the protocol and
 * without leaking a request into the service's log.
 */
export function probeTcp(host: string, port: number): Promise<boolean> {
	return new Promise((resolve) => {
		let settled = false;
		const socket = net.createConnection({ host, port });
		const done = (ok: boolean) => {
			if (settled) return;
			settled = true;
			socket.destroy();
			resolve(ok);
		};
		const timer = setTimeout(() => done(false), PROBE_TIMEOUT_MS);
		socket.once("connect", () => {
			clearTimeout(timer);
			done(true);
		});
		socket.once("error", () => {
			clearTimeout(timer);
			done(false);
		});
	});
}

/** The bundled bridge's URL when it is listening right now, else undefined. */
export async function reachableBuiltinDictationUrl(
	env: Record<string, string | undefined> = process.env,
): Promise<string | undefined> {
	const port = builtinDictationPort(env);
	if (!Number.isFinite(port) || port <= 0) return undefined;
	return (await probeTcp("127.0.0.1", port)) ? builtinDictationUrl(port) : undefined;
}
