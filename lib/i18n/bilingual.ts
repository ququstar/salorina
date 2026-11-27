import { translate, type Locale, type MessageKey } from "./messages";

/**
 * Glossary terms show both languages in the Chinese UI ("强档 · Strong").
 * Buttons and sentences never do: the extra text does not fit the layout and
 * doubles what has to be maintained. Keep this list to NOUNS that users see
 * in docs or in the English UI.
 */
export const BILINGUAL_TERMS = new Set<string>([
	"agent.slot.strong",
	"agent.slot.cheap",
	"agent.slot.vision",
]);

/** "强档 · Strong" in zh, plain "Strong" in en. */
export function bi(locale: Locale, key: MessageKey): string {
	const localized = translate(locale, key);
	if (locale !== "zh-CN" || !BILINGUAL_TERMS.has(key)) return localized;
	const english = translate("en", key);
	return localized === english ? localized : `${localized} · ${english}`;
}
