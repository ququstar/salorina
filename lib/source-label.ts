/**
 * Pure domain and link-classification helpers for editorial source references
 * (salt 0.7.9).
 */

const SOURCE_LABELS = new Set([
	"source",
	"sources",
	"ref",
	"reference",
	"link",
	"origin",
	"来源",
	"出处",
	"原文",
	"链接",
	"参考",
	"参考资料",
]);

/** Extract a clean, human-readable domain from an http(s) URL (strips leading www.). */
export function sourceDomain(url: string): string {
	try {
		const parsed = new URL(url);
		return parsed.hostname.replace(/^www\./i, "");
	} catch {
		return url.length > 40 ? `${url.slice(0, 39)}…` : url;
	}
}

/**
 * True when an external markdown link reads as a citation/source chip rather
 * than ordinary prose anchor text:
 * - label is a generic source word ("Source", "来源", "出处", …)
 * - label is the URL itself or its bare domain
 * - label is a bracketed or bare citation number like "[1]" or "2"
 */
export function isSourceLikeLink(text: string, href: string): boolean {
	const trimmed = text.trim();
	if (!trimmed) return false;
	const lower = trimmed.toLowerCase();
	if (SOURCE_LABELS.has(lower)) return true;
	if (/^https?:\/\//i.test(trimmed)) return true;
	if (/^\[?\d{1,3}\]?$/.test(trimmed)) return true;
	const domain = sourceDomain(href).toLowerCase();
	if (domain && (lower === domain || lower === `www.${domain}`)) return true;
	return false;
}
