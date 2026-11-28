"use client";

import { useEffect } from "react";
import { MoonIcon, SunIcon } from "lucide-react";
import { useAppearance } from "@/components/settings/appearance";
import { notifySettingsSaved } from "@/components/settings-signal";
import { Hint } from "@/components/ui/hint";
import { useLocale } from "@/lib/i18n/locale-context";
import type { UserSettings } from "@/src/core";

const LAST_DARK_KEY = "lh:last-dark-theme";
const LAST_LIGHT_KEY = "lh:last-light-theme";

function rememberTheme(mode: "dark" | "light", id: string): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(mode === "dark" ? LAST_DARK_KEY : LAST_LIGHT_KEY, id);
	} catch {
		/* storage unavailable */
	}
}

function readRememberedTheme(mode: "dark" | "light"): string | null {
	if (typeof window === "undefined") return null;
	try {
		return window.localStorage.getItem(mode === "dark" ? LAST_DARK_KEY : LAST_LIGHT_KEY);
	} catch {
		return null;
	}
}

/**
 * Quiet Sun / Moon theme-mode switcher for the sidebar footer.
 * Remembers the user's last dark and light presets and switches via the
 * canonical /api/settings/appearance route so both CSS vars and Electron
 * native chrome stay in sync.
 */
export function ThemeModeToggle() {
	const { activeTheme, resolvedMode, themes, delta, onAppearanceChange } = useAppearance();
	const { t } = useLocale();

	useEffect(() => {
		rememberTheme(activeTheme.mode, activeTheme.id);
	}, [activeTheme.id, activeTheme.mode]);

	const toggleMode = async () => {
		const targetMode = resolvedMode === "dark" ? "light" : "dark";
		const remembered = readRememberedTheme(targetMode);
		const candidate =
			(remembered ? themes.find((item) => item.id === remembered && item.mode === targetMode) : undefined) ??
			themes.find((item) => item.id === (targetMode === "light" ? "sage-paper" : "default")) ??
			themes.find((item) => item.mode === targetMode);
		if (!candidate) return;

		const prevDelta = delta;
		const nextAppearance = { ...(delta ?? {}), theme: candidate.id };
		// Briefly enable color cross-fade on major surfaces (cleared after 220ms).
		if (typeof document !== "undefined") {
			document.documentElement.dataset.themeTransitioning = "1";
			window.setTimeout(() => {
				delete document.documentElement.dataset.themeTransitioning;
			}, 220);
		}
		onAppearanceChange(nextAppearance);
		try {
			const res = await fetch("/api/settings/appearance", {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(nextAppearance),
			});
			if (!res.ok) throw new Error(`status ${res.status}`);
			const body = (await res.json().catch(() => null)) as { settings?: UserSettings } | null;
			if (body?.settings?.appearance) {
				onAppearanceChange(body.settings.appearance);
			}
			notifySettingsSaved("appearance");
		} catch {
			onAppearanceChange(prevDelta);
		}
	};

	const label = resolvedMode === "dark" ? t("theme.switchToLight") : t("theme.switchToDark");

	useEffect(() => {
		const onToggle = () => void toggleMode();
		window.addEventListener("lh:toggle-theme-mode", onToggle);
		return () => window.removeEventListener("lh:toggle-theme-mode", onToggle);
	});

	return (
		<Hint label={label} side="top">
			<button
				type="button"
				data-testid="theme-mode-toggle"
				aria-label={label}
				onClick={() => void toggleMode()}
				className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground"
			>
				{resolvedMode === "dark" ? (
					<SunIcon key="sun" className="lh-icon-swap size-3.5" />
				) : (
					<MoonIcon key="moon" className="lh-icon-swap size-3.5" />
				)}
			</button>
		</Hint>
	);
}
