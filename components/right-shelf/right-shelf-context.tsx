"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useFeatures } from "@/components/features-provider";
import { useSidebar } from "@/components/sidebar";
import { getPresetSpec, type ShelfTab } from "@/lib/course-modes";
import { kbdEventForAction, type AssetFormat, type AssetKind } from "@/src/core";

export const LH_ASSET_MIME = "application/x-lh-asset";

export interface AssetDragPayload {
	kind: AssetKind;
	title: string;
	format: AssetFormat;
	content: string;
	courseId?: string;
	chatId?: string;
}

const MIN_MIDDLE_WIDTH = 940;
const LEFT_SIDEBAR_WIDTH = 288;

interface RightShelfContextValue {
	open: boolean;
	enabled: boolean;
	activeTab: ShelfTab;
	citationUrl: string | null;
	draggingAsset: boolean;
	assetsRevision: number;
	currentCourseId: string | null;
	toggle: () => void;
	openShelf: (tab?: ShelfTab) => void;
	closeShelf: () => void;
	setActiveTab: (tab: ShelfTab) => void;
	openCitation: (url: string) => void;
	closeCitation: () => void;
	setDraggingAsset: (dragging: boolean) => void;
	notifyAssetsChanged: () => void;
	setCurrentCourseId: (courseId: string | null) => void;
}

const noop = () => {};

const RightShelfContext = createContext<RightShelfContextValue>({
	open: false,
	enabled: false,
	activeTab: "bookshelf",
	citationUrl: null,
	draggingAsset: false,
	assetsRevision: 0,
	currentCourseId: null,
	toggle: noop,
	openShelf: noop,
	closeShelf: noop,
	setActiveTab: noop,
	openCitation: noop,
	closeCitation: noop,
	setDraggingAsset: noop,
	notifyAssetsChanged: noop,
	setCurrentCourseId: noop,
});

export function useRightShelf() {
	return useContext(RightShelfContext);
}

export function RightShelfProvider({ children }: { children: ReactNode }) {
	const { features, mounted: featuresMounted } = useFeatures();
	const { open: leftOpen } = useSidebar();
	const [open, setOpen] = useState(false);
	const [activeTab, setActiveTab] = useState<ShelfTab>("bookshelf");
	const [citationUrl, setCitationUrl] = useState<string | null>(null);
	const [draggingAsset, setDraggingAsset] = useState(false);
	const [assetsRevision, setAssetsRevision] = useState(0);
	const [currentCourseId, setCurrentCourseId] = useState<string | null>(null);

	const allowedDrawers = getPresetSpec(features.studyPreset).shelfTabs;
	const enabled = featuresMounted && features.rightShelf && allowedDrawers.length > 0;

	// Ensure activeTab stays within the current StudyPreset's visible drawers.
	useEffect(() => {
		if (allowedDrawers.length > 0 && !allowedDrawers.includes(activeTab)) {
			setActiveTab(allowedDrawers[0]!);
		}
	}, [allowedDrawers, activeTab]);

	// Dynamic auto-collapse when middle reading width drops below 940px.
	useEffect(() => {
		if (!open) return;
		const checkWidth = () => {
			const availableMiddle = window.innerWidth - (leftOpen ? LEFT_SIDEBAR_WIDTH : 0);
			if (availableMiddle < MIN_MIDDLE_WIDTH) setOpen(false);
		};
		checkWidth();
		window.addEventListener("resize", checkWidth);
		return () => window.removeEventListener("resize", checkWidth);
	}, [open, leftOpen]);

	const toggle = useCallback(() => {
		if (!enabled) return;
		setOpen((v) => !v);
	}, [enabled]);

	const openShelf = useCallback(
		(tab?: ShelfTab) => {
			if (!enabled) return;
			if (tab) setActiveTab(tab);
			setCitationUrl(null);
			setOpen(true);
		},
		[enabled],
	);

	const closeShelf = useCallback(() => {
		setOpen(false);
	}, []);

	const openCitation = useCallback(
		(url: string) => {
			if (!enabled || !features.citationSidebar) {
				window.open(url, "_blank", "noopener,noreferrer");
				return;
			}
			setCitationUrl(url);
			setOpen(true);
		},
		[enabled, features.citationSidebar],
	);

	const closeCitation = useCallback(() => {
		setCitationUrl(null);
	}, []);

	const notifyAssetsChanged = useCallback(() => {
		setAssetsRevision((n) => n + 1);
	}, []);

	useEffect(() => {
		const event = kbdEventForAction("toggle-right-shelf");
		const onToggle = () => toggle();
		window.addEventListener(event, onToggle);
		return () => window.removeEventListener(event, onToggle);
	}, [toggle]);

	return (
		<RightShelfContext.Provider
			value={{
				open: enabled && open,
				enabled,
				activeTab,
				citationUrl,
				draggingAsset,
				assetsRevision,
				currentCourseId,
				toggle,
				openShelf,
				closeShelf,
				setActiveTab,
				openCitation,
				closeCitation,
				setDraggingAsset,
				notifyAssetsChanged,
				setCurrentCourseId,
			}}
		>
			{children}
		</RightShelfContext.Provider>
	);
}
