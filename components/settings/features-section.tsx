"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon } from "lucide-react";
import { MenuShell } from "@/components/menu-shell";
import { useInteractionLayers } from "@/components/interaction-layers";
import { SettingsGroup, SettingsMenuTrigger, SettingsRow, Toggle } from "@/components/settings/controls";
import { useFeatures } from "@/components/features-provider";
import { ORDERED_STUDY_PRESETS, type FeatureFlagKey } from "@/lib/course-modes";
import { useLocale } from "@/lib/i18n/locale-context";
import type { MessageKey } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import {
	FEATURES_DEFAULT,
	type FeaturesSettings,
	type ReviewFrequency,
	type StudyPreset,
} from "@/src/core";

const CORE_FLAGS: readonly FeatureFlagKey[] = [
	"courseLibrary",
	"rightShelf",
	"feynmanDock",
	"citationSidebar",
	"sessionContinuity",
	"dictation",
] as const;

const ENHANCED_FLAGS: readonly FeatureFlagKey[] = ["challengeButton", "assetAutoSave"] as const;

const REVIEW_FREQUENCIES: readonly ReviewFrequency[] = ["standard", "gentle", "off"] as const;

export function FeaturesSection({
	features: propFeatures,
	onSectionChange,
}: {
	features?: FeaturesSettings;
	onSectionChange?: (next: FeaturesSettings) => boolean | Promise<boolean>;
}) {
	const { features: ctxFeatures, updateFeatures, usingLocalFallback } = useFeatures();
	const { locale, setLocale, t } = useLocale();
	const interactions = useInteractionLayers();
	const presetTriggerRef = useRef<HTMLSpanElement>(null);
	const [presetOpen, setPresetOpen] = useState(false);

	const resolved: Required<FeaturesSettings> = {
		...FEATURES_DEFAULT,
		...(propFeatures ?? ctxFeatures),
	};

	useEffect(() => {
		if (!presetOpen) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="features-preset-menu"]'))) {
				return;
			}
			const target = e.target as Node;
			if (presetTriggerRef.current?.contains(target)) return;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			if (target instanceof Element && target.closest('[role="dialog"]')) {
				setPresetOpen(false);
			}
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [presetOpen, interactions]);

	const commit = (patch: Partial<FeaturesSettings>) => {
		const next: FeaturesSettings = { ...resolved, ...patch };
		if (onSectionChange) {
			void onSectionChange(next);
			return;
		}
		void updateFeatures(patch);
	};

	const renderFlagRow = (key: FeatureFlagKey) => {
		const labelKey = `feature.${key}.label` as MessageKey;
		const hintKey = `feature.${key}.hint` as MessageKey;
		return (
			<SettingsRow key={key} label={t(labelKey)} hint={t(hintKey)} testid={`feature-row-${key}`}>
				<Toggle
					checked={resolved[key]}
					label={t(labelKey)}
					onChange={(next) => commit({ [key]: next })}
				/>
			</SettingsRow>
		);
	};

	const activePresetName = t(`preset.${resolved.studyPreset}.name` as MessageKey);
	const activePresetDesc = t(`preset.${resolved.studyPreset}.desc` as MessageKey);
	const activeFreqDesc = t(`reviewFreq.${resolved.reviewFrequency}.desc` as MessageKey);

	return (
		<div className="flex flex-col gap-1">
			{usingLocalFallback && (
				<p className="border-b border-border/60 pb-2 text-xs text-muted-foreground">
					{t("settings.features.localFallback")}
				</p>
			)}

			<SettingsGroup label={t("settings.features.presetGroup")} testid="group-study-preset">
				<SettingsRow
					label={activePresetName}
					hint={activePresetDesc}
					testid="row-study-preset"
				>
					<span ref={presetTriggerRef} className="shrink-0">
						<SettingsMenuTrigger
							value={activePresetName}
							data-testid="features-preset-trigger"
							aria-expanded={presetOpen}
							onClick={() => setPresetOpen((v) => !v)}
							className="w-36"
						/>
					</span>
				</SettingsRow>

				{presetOpen && (
					<MenuShell
						anchorRef={presetTriggerRef}
						testid="features-preset-menu"
						preferredSide="down"
						align="right"
						onClose={() => {
							setPresetOpen(false);
							return "closed";
						}}
						menuClass="flex w-68 flex-col gap-0.5 rounded-xl border border-border bg-card p-1.5 text-xs shadow-xl"
					>
						{ORDERED_STUDY_PRESETS.map((preset) => {
							const active = resolved.studyPreset === preset.id;
							const nameKey = `preset.${preset.id}.name` as MessageKey;
							const descKey = `preset.${preset.id}.desc` as MessageKey;
							return (
								<button
									key={preset.id}
									type="button"
									data-testid={`preset-card-${preset.id}`}
									onClick={() => {
										setPresetOpen(false);
										commit({ studyPreset: preset.id as StudyPreset });
									}}
									className={cn(
										"flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
										active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/70 hover:text-foreground",
									)}
								>
									<span className="min-w-0 flex-1">
										<span className="block font-medium text-foreground">{t(nameKey)}</span>
										<span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{t(descKey)}</span>
									</span>
									{active && <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-(--lh-accent)" />}
								</button>
							);
						})}
					</MenuShell>
				)}

				<SettingsRow
					label={t("settings.features.cadenceGroup")}
					hint={activeFreqDesc}
					testid="group-review-cadence"
				>
					<div className="inline-flex shrink-0 items-center gap-0.5 rounded-sm border border-border/60 bg-background p-0.5">
						{REVIEW_FREQUENCIES.map((freq) => {
							const active = resolved.reviewFrequency === freq;
							const shortLabel =
								freq === "standard"
									? locale === "zh-CN"
										? "标准"
										: "Standard"
									: freq === "gentle"
										? locale === "zh-CN"
											? "宽松"
											: "Gentle"
										: locale === "zh-CN"
											? "仅手动"
											: "Manual";
							return (
								<button
									key={freq}
									type="button"
									data-testid={`review-freq-${freq}`}
									onClick={() => commit({ reviewFrequency: freq })}
									className={cn(
										"cursor-pointer rounded-sm px-2 py-1 text-xs transition-colors",
										active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
									)}
								>
									{shortLabel}
								</button>
							);
						})}
					</div>
				</SettingsRow>
			</SettingsGroup>

			<SettingsGroup label={t("settings.features.languageGroup")} testid="group-language">
				<SettingsRow label={t("locale.label")} testid="row-interface-locale">
					<div className="inline-flex items-center gap-0.5 rounded-sm border border-border/60 bg-background p-0.5">
						{(["zh-CN", "en"] as const).map((loc) => (
							<button
								key={loc}
								type="button"
								data-testid={`locale-option-${loc}`}
								onClick={() => setLocale(loc)}
								className={cn(
									"cursor-pointer rounded-sm px-2.5 py-1 text-xs transition-colors",
									locale === loc
										? "bg-accent font-medium text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{loc === "zh-CN" ? t("locale.zh") : t("locale.en")}
							</button>
						))}
					</div>
				</SettingsRow>
			</SettingsGroup>

			<SettingsGroup label={t("feature.group.core")} testid="group-features-core">
				{CORE_FLAGS.map(renderFlagRow)}
			</SettingsGroup>

			<SettingsGroup label={t("feature.group.enhanced")} testid="group-features-enhanced">
				{ENHANCED_FLAGS.map(renderFlagRow)}
			</SettingsGroup>
		</div>
	);
}
