/**
 * Citation preflight (salt fork, contract 5, 2026-11-25).
 *
 * A pure front-end `<iframe>` cannot see what this route can: the 3xx
 * redirect chain (a short link resolves somewhere else, and the panel must
 * say where), `X-Frame-Options`, and `Content-Security-Policy
 * frame-ancestors`. Without a preflight the student gets either a browser
 * refusal or a silent white rectangle — and a white rectangle reads as "the
 * citation is fake", which is the one thing a citation must never look like.
 *
 *   GET /api/citation/check?url=…
 *   → { embeddable: boolean, finalUrl: string, reason?: string }
 *
 * `embeddable` means "this URL will render inside our panel". It is false
 * for pages that forbid framing (XFO DENY, CSP frame-ancestors) — those get
 * a Chinese explanation card instead of a blank frame.
 *
 * Same-domain policy (design §7): the boundary is the CITATION'S OWN domain.
 * Redirects that stay on it are fine; a redirect to another domain is the
 * caller's decision (the panel blocks cross-domain navigation, but the
 * preflight itself only reports where the chain lands).
 *
 * ssrf: safeFetch (tools/safe-fetch.ts) refuses non-public addresses after
 * DNS, so a citation cannot be turned into a probe of loopback/LAN/cloud
 * metadata. Bodies are never read — headers only.
 */
import { createAddressCheckedAgent, isPublicAddress, safeFetch } from "@/src/agent/tools/safe-fetch.ts";

const TIMEOUT_MS = 8000;

/**
 * TUN fake-IP allowance (2026-11-25, found while testing this route).
 *
 * With a TUN client (Clash/mihomo in fake-IP mode) the local DNS answers
 * EVERY public hostname with an address inside 198.18.0.0/15 (RFC 2544
 * benchmarking space) and the TUN forwards the real connection. The stock
 * `isPublicAddress` calls that range non-public, so every citation would
 * report "打不开这个网址" on such a machine while `node fetch` works fine.
 *
 * Allowing 198.18/15 here does NOT open SSRF: loopback, RFC1918, link-local
 * and cloud metadata stay refused, and 198.18/15 is not routable to a home
 * LAN — a request to it is carried by the TUN to the real destination.
 * safe-fetch is left untouched: only this preflight opts in.
 */
const allowFakeIp = createAddressCheckedAgent((address) => {
	const bare = address.replace(/^\[|\]$/g, "");
	if (bare.startsWith("198.18.") || bare.startsWith("198.19.")) return true;
	return isPublicAddress(address);
});

function refusal(url: string, reason: string) {
	return Response.json({ embeddable: false, finalUrl: url, reason });
}

export async function GET(request: Request) {
	const raw = new URL(request.url).searchParams.get("url");
	if (!raw) return Response.json({ error: "missing url" }, { status: 400 });

	let target: URL;
	try {
		target = new URL(raw);
	} catch {
		return refusal(raw, "这不是一个有效的网址");
	}
	if (target.protocol !== "http:" && target.protocol !== "https:") {
		return refusal(raw, "只支持 http / https 网址");
	}

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const res = await safeFetch(
			target.toString(),
			{
				method: "GET",
				redirect: "follow",
				signal: controller.signal,
				headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
			},
			allowFakeIp,
		);
		const finalUrl = res.url || target.toString();
		// Headers only: never pull the page body through this route.
		try {
			await res.body?.cancel();
		} catch {
			/* cancel is best-effort */
		}

		const xfo = (res.headers.get("x-frame-options") ?? "").toLowerCase();
		const csp = (res.headers.get("content-security-policy") ?? "").toLowerCase();
		const frameAncestors = /frame-ancestors\s+([^;]+)/i.exec(csp)?.[1]?.trim() ?? "";

		let reason = "";
		if (xfo.includes("deny")) {
			reason = "这个站点禁止被嵌进任何页面";
		} else if (xfo.includes("sameorigin")) {
			reason = "这个站点只允许自己的页面嵌它";
		} else if (/frame-ancestors/i.test(csp)) {
			if (frameAncestors.includes("'none'")) reason = "这个站点的 CSP 禁止被嵌入";
			else if (frameAncestors.includes("'self'")) reason = "这个站点的 CSP 只允许同源嵌入";
			else if (!frameAncestors.includes("*")) reason = "这个站点的 CSP 限制了嵌入来源";
		}

		if (reason) return Response.json({ embeddable: false, finalUrl, reason });
		return Response.json({ embeddable: true, finalUrl });
	} catch (error) {
		const aborted = error instanceof Error && error.name === "AbortError";
		return refusal(
			target.toString(),
			aborted ? "打开这个网址超时了" : "打不开这个网址，来源可能已经失效",
		);
	} finally {
		clearTimeout(timer);
	}
}
