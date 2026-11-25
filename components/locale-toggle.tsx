"use client";

import { useLocale } from "@/lib/i18n/locale-context";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

export function LocaleToggle({ className }: { className?: string }) {
	const { locale, toggleLocale, t } = useLocale();
	const isZh = locale === "zh-CN";

	return (
		<Hint label={t("locale.toggleHint")} side="top">
			<button
				type="button"
				data-testid="locale-toggle"
				aria-label={t("locale.toggleHint")}
				onClick={toggleLocale}
				className={cn(
					"inline-flex h-7 min-w-7 cursor-pointer items-center gap-1 rounded-md px-2 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
					className,
				)}
			>
				<span className={cn("transition-colors", isZh ? "font-semibold text-foreground" : "opacity-60")}>中</span>
				<span className="opacity-35">/</span>
				<span className={cn("transition-colors", !isZh ? "font-semibold text-foreground" : "opacity-60")}>EN</span>
			</button>
		</Hint>
	);
}
