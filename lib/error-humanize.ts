/**
 * Pure chat error humanizer for student-facing degradation messages.
 *
 * Keeps raw provider/network details tucked away in an optional collapsible
 * detail field while giving the student calm, actionable guidance.
 */

export interface HumanizedError {
	headline: string;
	detail?: string;
}

export function humanizeChatError(rawMessage: string, locale: "zh-CN" | "en"): HumanizedError {
	const raw = rawMessage.trim();
	const lower = raw.toLowerCase();

	if (
		/\b503\b/.test(lower) ||
		lower.includes("overloaded") ||
		lower.includes("service unavailable") ||
		lower.includes("capacity") ||
		lower.includes("temporarily unavailable")
	) {
		return {
			headline:
				locale === "zh-CN"
					? "老师这会儿累了，稍后再试"
					: "The teacher is busy right now — please try again shortly.",
			...(raw ? { detail: raw } : {}),
		};
	}

	if (/\b429\b/.test(lower) || lower.includes("rate limit") || lower.includes("too many requests")) {
		return {
			headline:
				locale === "zh-CN"
					? "提问太快啦，歇几秒再试"
					: "Too many requests — pause a few seconds and retry.",
			...(raw ? { detail: raw } : {}),
		};
	}

	if (
		lower.includes("failed to fetch") ||
		lower.includes("network") ||
		lower.includes("econnrefused") ||
		lower.includes("etimedout") ||
		lower.includes("enotfound") ||
		lower.includes("fetch failed")
	) {
		return {
			headline:
				locale === "zh-CN"
					? "连不上老师了，检查一下网络或稍后重试"
					: "Could not reach the server — check your connection and retry.",
			...(raw ? { detail: raw } : {}),
		};
	}

	return {
		headline:
			locale === "zh-CN"
				? "这一步出了点小状况，可以点重试再试一次"
				: "Something went wrong with this step — try again.",
		...(raw ? { detail: raw } : {}),
	};
}
