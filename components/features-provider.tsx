"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSettingsSaved } from "@/components/settings-signal";
import {
	FEATURES_DEFAULT,
	type FeaturesSettings,
	type ReviewFrequency,
	type StudyPreset,
	type UserSettings,
} from "@/src/core";
import type { FeatureFlagKey } from "@/lib/course-modes";

const FALLBACK_STORAGE_KEY = "lh:custom-flags";

function normalizeFeatures(raw?: FeaturesSettings | null): Required<FeaturesSettings> {
	return {
		...FEATURES_DEFAULT,
		...(raw ?? {}),
	};
}

function readLocalFallback(): Partial<FeaturesSettings> | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as unknown;
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Partial<FeaturesSettings>;
		}
	} catch {
		/* ignore invalid cache */
	}
	return null;
}

function writeLocalFallback(features: FeaturesSettings): void {
	if (typeof window === "undefined") return;
	try {
		localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(features));
	} catch {
		/* ignore storage quota errors */
	}
}

export interface FeaturesContextValue {
	features: Required<FeaturesSettings>;
	/** True when mounted inside <FeaturesProvider>; false in isolated SSR/unit tests. */
	mounted: boolean;
	loading: boolean;
	usingLocalFallback: boolean;
	updateFeatures: (patch: Partial<FeaturesSettings>) => Promise<boolean>;
	setStudyPreset: (preset: StudyPreset) => Promise<boolean>;
	setReviewFrequency: (freq: ReviewFrequency) => Promise<boolean>;
	toggleFeature: (key: FeatureFlagKey, next?: boolean) => Promise<boolean>;
}

const FeaturesContext = createContext<FeaturesContextValue>({
	features: FEATURES_DEFAULT,
	mounted: false,
	loading: false,
	usingLocalFallback: false,
	updateFeatures: async () => false,
	setStudyPreset: async () => false,
	setReviewFrequency: async () => false,
	toggleFeature: async () => false,
});

export function FeaturesProvider({ children }: { children: ReactNode }) {
	const [features, setFeatures] = useState<Required<FeaturesSettings>>(FEATURES_DEFAULT);
	const [loading, setLoading] = useState(true);
	const [usingLocalFallback, setUsingLocalFallback] = useState(false);

	const loadFromServer = useCallback(async () => {
		try {
			const res = await fetch("/api/settings");
			if (!res.ok) throw new Error(`status ${res.status}`);
			const body = (await res.json()) as { settings?: UserSettings | null };
			if (body?.settings?.features) {
				const resolved = normalizeFeatures(body.settings.features);
				setFeatures(resolved);
				writeLocalFallback(resolved);
				setUsingLocalFallback(false);
			} else {
				const fallback = readLocalFallback();
				setFeatures(normalizeFeatures(fallback));
			}
		} catch {
			const fallback = readLocalFallback();
			if (fallback) setFeatures(normalizeFeatures(fallback));
			setUsingLocalFallback(true);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void loadFromServer();
	}, [loadFromServer]);

	useSettingsSaved((section) => {
		if (section === "features") {
			void loadFromServer();
		}
	});

	const updateFeatures = useCallback(
		async (patch: Partial<FeaturesSettings>): Promise<boolean> => {
			const next = normalizeFeatures({ ...features, ...patch });
			setFeatures(next);
			writeLocalFallback(next);

			try {
				const res = await fetch("/api/settings/features", {
					method: "PUT",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(next),
				});
				if (res.status === 404) {
					setUsingLocalFallback(true);
					return true;
				}
				if (!res.ok) throw new Error(`status ${res.status}`);
				const body = (await res.json().catch(() => null)) as { settings?: UserSettings } | null;
				if (body?.settings?.features) {
					const stored = normalizeFeatures(body.settings.features);
					setFeatures(stored);
					writeLocalFallback(stored);
				}
				setUsingLocalFallback(false);
				return true;
			} catch {
				setUsingLocalFallback(true);
				return false;
			}
		},
		[features],
	);

	const setStudyPreset = useCallback((preset: StudyPreset) => updateFeatures({ studyPreset: preset }), [updateFeatures]);
	const setReviewFrequency = useCallback(
		(reviewFrequency: ReviewFrequency) => updateFeatures({ reviewFrequency }),
		[updateFeatures],
	);
	const toggleFeature = useCallback(
		(key: FeatureFlagKey, next?: boolean) => updateFeatures({ [key]: next ?? !features[key] }),
		[features, updateFeatures],
	);

	const value = useMemo<FeaturesContextValue>(
		() => ({
			features,
			mounted: true,
			loading,
			usingLocalFallback,
			updateFeatures,
			setStudyPreset,
			setReviewFrequency,
			toggleFeature,
		}),
		[features, loading, usingLocalFallback, updateFeatures, setStudyPreset, setReviewFrequency, toggleFeature],
	);

	return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>;
}

export function useFeatures(): FeaturesContextValue {
	return useContext(FeaturesContext);
}
