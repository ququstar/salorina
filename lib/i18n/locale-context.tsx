"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { translate, type Locale, type MessageKey } from "./messages";

const STORAGE_KEY = "lh:locale";

export interface LocaleContextValue {
	locale: Locale;
	/** True when wrapped in <LocaleProvider>; false in isolated SSR/unit tests. */
	mounted: boolean;
	setLocale: (next: Locale) => void;
	toggleLocale: () => void;
	t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

/**
 * Default context stays "en" so isolated renderToStaticMarkup unit tests
 * outside RootLayout remain 100% unchanged, while the mounted app runs in
 * zh-CN by default and supports instant bilingual switching.
 */
const LocaleContext = createContext<LocaleContextValue>({
	locale: "en",
	mounted: false,
	setLocale: () => {},
	toggleLocale: () => {},
	t: (key, vars) => translate("en", key, vars),
});

export function LocaleProvider({
	children,
	defaultLocale = "zh-CN",
}: {
	children: ReactNode;
	defaultLocale?: Locale;
}) {
	const [locale, setLocaleState] = useState<Locale>(defaultLocale);

	useEffect(() => {
		try {
			const stored = localStorage.getItem(STORAGE_KEY);
			if (stored === "zh-CN" || stored === "en") {
				setLocaleState(stored);
				document.documentElement.lang = stored;
				return;
			}
		} catch {
			/* ignore storage errors */
		}
		document.documentElement.lang = defaultLocale;
	}, [defaultLocale]);

	const setLocale = useCallback((next: Locale) => {
		setLocaleState(next);
		try {
			localStorage.setItem(STORAGE_KEY, next);
		} catch {
			/* ignore storage errors */
		}
		if (typeof document !== "undefined") {
			document.documentElement.lang = next;
		}
	}, []);

	const toggleLocale = useCallback(() => {
		setLocale(locale === "zh-CN" ? "en" : "zh-CN");
	}, [locale, setLocale]);

	const value = useMemo<LocaleContextValue>(
		() => ({
			locale,
			mounted: true,
			setLocale,
			toggleLocale,
			t: (key, vars) => translate(locale, key, vars),
		}),
		[locale, setLocale, toggleLocale],
	);

	return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
	return useContext(LocaleContext);
}
