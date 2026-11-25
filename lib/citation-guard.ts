/**
 * Pure citation origin guard for the right-hand citation pane.
 *
 * Boundary rule (agreed with SaltLAMP):
 * - Localhost / non-http(s) URLs never open in the external citation pane.
 * - External URLs are checked server-side via GET /api/citation/check?url=.
 * - Same-origin redirects within the cited host are allowed; cross-origin
 *   redirects or frame-blocking headers render the quiet Chinese isolation card.
 */

export interface CitationCheckResult {
	embeddable: boolean;
	finalUrl: string;
	reason?: string;
}

export interface CitationDecision {
	mode: "embed" | "isolate";
	finalUrl: string;
	reason?: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

export function isHttpExternalUrl(raw: string): boolean {
	try {
		const parsed = new URL(raw);
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
		if (LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) return false;
		return true;
	} catch {
		return false;
	}
}

export function isSameOriginUrl(baseUrl: string, candidateUrl: string): boolean {
	try {
		const a = new URL(baseUrl);
		const b = new URL(candidateUrl);
		return a.origin === b.origin;
	} catch {
		return false;
	}
}

export function decideCitationAction(requestedUrl: string, check: CitationCheckResult): CitationDecision {
	const finalUrl = check.finalUrl || requestedUrl;
	if (!isHttpExternalUrl(finalUrl)) {
		return {
			mode: "isolate",
			finalUrl,
			reason: check.reason ?? "本地或不受支持的地址不在外部引用侧栏中嵌入。",
		};
	}
	if (!check.embeddable) {
		return {
			mode: "isolate",
			finalUrl,
			reason: check.reason ?? "这个站点不允许被嵌进页面，请使用系统浏览器打开。",
		};
	}
	if (!isSameOriginUrl(requestedUrl, finalUrl)) {
		return {
			mode: "isolate",
			finalUrl,
			reason: "该链接跳转到了其他域名，为避免意外页面干扰已静默隔离。",
		};
	}
	return { mode: "embed", finalUrl };
}
