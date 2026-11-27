"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { PanelRightCloseIcon, PanelRightOpenIcon, Trash2Icon } from "lucide-react";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import { useFeatures } from "@/components/features-provider";
import { CitationPane } from "@/components/right-shelf/citation-pane";
import { AssetPreviewCard, type PreviewAnchor } from "@/components/right-shelf/asset-preview";
import { LH_ASSET_MIME, useRightShelf, type AssetDragPayload } from "@/components/right-shelf/right-shelf-context";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { getPresetSpec, type ShelfTab } from "@/lib/course-modes";
import { useLocale } from "@/lib/i18n/locale-context";
import type { MessageKey } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import type { AssetKind, AssetListItem } from "@/src/core";

const KIND_FILTERS: readonly { id: AssetKind | "all"; zh: string; en: string }[] = [
	{ id: "all", zh: "全部", en: "All" },
	{ id: "demo", zh: "演示", en: "Demos" },
	{ id: "visual", zh: "图解", en: "Figures" },
	{ id: "brief", zh: "资料", en: "Briefs" },
	{ id: "note", zh: "笔记", en: "Notes" },
];

/**
 * Collapsed toggle mirroring SidebarToggle (size-9 ghost icon button, size-4 glyph),
 * permanently mounted while enabled so its width + opacity animate in lockstep
 * with RightShelf's 200ms slide (no hard pop/jump on the header row).
 */
export function RightShelfToggle({ className }: { className?: string }) {
	const { open, enabled, toggle } = useRightShelf();
	const { t } = useLocale();
	if (!enabled) return null;
	return (
		<span
			className={cn(
				"sidebar-motion lh-no-drag relative flex h-9 shrink-0 overflow-hidden duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
				open ? "pointer-events-none w-0 -ml-2 opacity-0" : "w-9 opacity-100",
				className,
			)}
		>
			<Hint label={t("shelf.open")} action="toggle-right-shelf" side="bottom">
				<Button
					variant="ghost"
					size="icon"
					aria-label={t("shelf.open")}
					aria-hidden={open}
					tabIndex={open ? -1 : 0}
					data-testid="right-shelf-toggle"
					onClick={toggle}
					className={cn(
						"sidebar-motion shrink-0 duration-200",
						open ? "pointer-events-none opacity-0" : "opacity-100",
					)}
				>
					<PanelRightOpenIcon className="size-4" />
				</Button>
			</Hint>
		</span>
	);
}

/**
 * Right-hand organizer shelf cloned 1:1 from SideThreadPanel geometry +
 * v0.7.0 session-kind-filter tabs + OverlayScrollArea sharp flat rows.
 */
export function RightShelf() {
	const {
		open,
		enabled,
		activeTab,
		citationUrl,
		draggingAsset,
		assetsRevision,
		currentCourseId,
		closeShelf,
		setActiveTab,
		closeCitation,
		notifyAssetsChanged,
	} = useRightShelf();
	const { features } = useFeatures();
	const { locale, t } = useLocale();
	const router = useRouter();

	const [assets, setAssets] = useState<AssetListItem[]>([]);
	const [loading, setLoading] = useState(false);
	const [reviewItems, setReviewItems] = useState<Array<{
		id: string;
		source: "practice" | "quiz" | "deck";
		prompt: string;
		hint?: string;
		severity: "urgent" | "fuzzy";
		chatId: string;
		chatTitle: string;
	}>>([]);
	const [reviewLoading, setReviewLoading] = useState(false);
	const [kindFilter, setKindFilter] = useState<AssetKind | "all">("all");
	// Hover preview (2026-11-27): the row truncates its title, so a short dwell
	// opens a native-looking card with the real title and a preview of content.
	const [preview, setPreview] = useState<PreviewAnchor | null>(null);
	const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const schedulePreview = useCallback((id: string, el: HTMLElement) => {
		if (previewTimer.current) clearTimeout(previewTimer.current);
		previewTimer.current = setTimeout(() => {
			const rect = el.getBoundingClientRect();
			setPreview({ id, rect: { top: rect.top, left: rect.left, height: rect.height } });
		}, 300);
	}, []);
	const cancelPreview = useCallback(() => {
		if (previewTimer.current) clearTimeout(previewTimer.current);
		previewTimer.current = null;
		setPreview(null);
	}, []);
	useEffect(() => {
		const onScroll = () => {
			if (previewTimer.current) clearTimeout(previewTimer.current);
			setPreview(null);
		};
		window.addEventListener("scroll", onScroll, true);
		return () => window.removeEventListener("scroll", onScroll, true);
	}, []);
	const [dropActive, setDropActive] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);

	const drawers = useMemo<readonly ShelfTab[]>(
		() => getPresetSpec(features.studyPreset).shelfTabs,
		[features.studyPreset],
	);

	const fetchAssets = useCallback(async () => {
		if (!open || (activeTab !== "folder" && activeTab !== "bookshelf")) return;
		setLoading(true);
		try {
			const params = new URLSearchParams();
			if (activeTab === "bookshelf" && currentCourseId) {
				params.set("courseId", currentCourseId);
			} else if (activeTab === "folder" && kindFilter !== "all") {
				params.set("kind", kindFilter);
			}
			const qs = params.toString();
			const res = await fetch(`/api/assets${qs ? `?${qs}` : ""}`, { cache: "no-store" });
			if (res.ok) {
				const data = (await res.json()) as { assets?: AssetListItem[] };
				setAssets(data.assets ?? []);
			}
		} catch {
			/* keep previous snapshot */
		} finally {
			setLoading(false);
		}
	}, [open, activeTab, currentCourseId, kindFilter]);

	useEffect(() => {
		void fetchAssets();
	}, [fetchAssets, assetsRevision]);

	const fetchReviewQueue = useCallback(async () => {
		if (!open || activeTab !== "review-desk") return;
		setReviewLoading(true);
		try {
			const qs = currentCourseId ? `?courseId=${encodeURIComponent(currentCourseId)}` : "";
			const res = await fetch(`/api/review${qs}`, { cache: "no-store" });
			if (res.ok) {
				const data = (await res.json()) as { items?: typeof reviewItems };
				setReviewItems(data.items ?? []);
			}
		} catch {
			/* keep previous snapshot */
		} finally {
			setReviewLoading(false);
		}
	}, [open, activeTab, currentCourseId]);

	useEffect(() => {
		void fetchReviewQueue();
	}, [fetchReviewQueue, assetsRevision]);

	const handleDropPayload = useCallback(
		async (e: DragEvent) => {
			if (!Array.from(e.dataTransfer.types).includes(LH_ASSET_MIME)) return;
			e.preventDefault();
			e.stopPropagation();
			setDropActive(false);
			setSaveError(null);
			const raw = e.dataTransfer.getData(LH_ASSET_MIME);
			if (!raw) return;
			try {
				const payload = JSON.parse(raw) as AssetDragPayload;
				const res = await fetch("/api/assets", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						kind: payload.kind,
						title: payload.title,
						format: payload.format,
						content: payload.content,
						...(payload.courseId ?? currentCourseId ? { courseId: payload.courseId ?? currentCourseId } : {}),
						...(payload.chatId ? { chatId: payload.chatId } : {}),
					}),
				});
				if (!res.ok) throw new Error(`status ${res.status}`);
				notifyAssetsChanged();
			} catch {
				setSaveError(t("asset.saveFailed"));
			}
		},
		[currentCourseId, notifyAssetsChanged, t],
	);

	const handleDeleteAsset = async (id: string) => {
		setAssets((prev) => prev.filter((a) => a.id !== id));
		try {
			await fetch(`/api/assets/${id}`, { method: "DELETE" });
			notifyAssetsChanged();
		} catch {
			void fetchAssets();
		}
	};

	const dropHandlers = {
		onDragOver: (e: DragEvent) => {
			if (!Array.from(e.dataTransfer.types).includes(LH_ASSET_MIME)) return;
			e.preventDefault();
			e.stopPropagation();
			e.dataTransfer.dropEffect = "copy";
			setDropActive(true);
		},
		onDragLeave: (e: DragEvent) => {
			if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
			setDropActive(false);
		},
		onDrop: (e: DragEvent) => void handleDropPayload(e),
	};

	if (!enabled) return null;

	return (
		<>
			{/* Subtle right-edge drop strip while collapsed and dragging an artifact card. */}
			{!open && draggingAsset && (
				<div
					data-testid="right-shelf-edge-drop"
					{...dropHandlers}
					className={cn(
						"lh-panel-enter fixed inset-y-0 right-0 z-40 flex items-center justify-center border-l border-border bg-accent/60 transition-[width,background-color] duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
						dropActive ? "w-14 bg-accent" : "w-5",
					)}
				>
					{dropActive && (
						<span className="writing-mode-vertical text-[11px] text-foreground">
							{t("shelf.dropHint")}
						</span>
					)}
				</div>
			)}

			{/* Permanently mounted outer frame mirroring SessionsSidebar's w-72 ↔ w-0 slide. */}
			<aside
				aria-label={t("shelf.title")}
				aria-hidden={!open}
				data-testid="right-shelf"
				{...dropHandlers}
				className={cn(
					"sidebar-motion shrink-0 overflow-hidden duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
					open ? "w-[22rem]" : "w-0",
				)}
			>
				<div
					className={cn(
						"flex h-full w-[22rem] flex-col border-l border-border bg-background transition-colors duration-150",
						dropActive && "bg-accent/25",
					)}
				>
					{/* Top bar mirrors SessionsSidebar header (px-4 py-3 + size-icon ghost button + size-4 glyph). */}
					<div className="lh-drag lh-wco-gutter flex items-center justify-between gap-2 px-4 py-3">
						<span className="lh-label-zh-auto font-ui text-xs uppercase tracking-wider text-muted-foreground">
							{t("shelf.title")}
						</span>
						<Hint label={t("shelf.close")} action="toggle-right-shelf" side="left">
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label={t("shelf.close")}
								tabIndex={open ? 0 : -1}
								data-testid="right-shelf-close"
								onClick={closeShelf}
								className="lh-no-drag shrink-0"
							>
								<PanelRightCloseIcon className="size-4" />
							</Button>
						</Hint>
					</div>

					{citationUrl ? (
						<div key="citation-view" className="lh-panel-enter flex min-h-0 flex-1 flex-col">
							<CitationPane url={citationUrl} onBack={closeCitation} />
						</div>
					) : (
						<>
							{/* Drawer tabs: exact v0.7.0 session-kind-filter segmented control grammar. */}
							<div className="pb-2">
								<div
									className="mx-3 flex items-center gap-0.5 rounded-md border border-border/60 bg-background p-0.5"
									data-testid="right-shelf-tabs"
								>
									{drawers.map((drawer) => (
										<button
											key={drawer}
											type="button"
											tabIndex={open ? 0 : -1}
											data-testid={`shelf-tab-${drawer}`}
											onClick={() => setActiveTab(drawer)}
											className={cn(
												"lh-label-zh-auto flex-1 cursor-pointer rounded-sm px-1.5 py-1 text-[11px] uppercase tracking-wider transition-colors duration-150",
												activeTab === drawer
													? "bg-accent text-foreground"
													: "text-muted-foreground hover:text-foreground",
											)}
										>
											{t(`shelf.${drawer}.short` as MessageKey)}
										</button>
									))}
								</div>
							</div>

							{saveError && (
								<p role="alert" className="mx-3 mb-2 text-xs text-error">
									{saveError}
								</p>
							)}

							{activeTab === "folder" && (
								<div className="lh-panel-enter mx-3 mb-2 flex flex-wrap gap-1">
									{KIND_FILTERS.map((f) => (
										<button
											key={f.id}
											type="button"
											tabIndex={open ? 0 : -1}
											onClick={() => setKindFilter(f.id)}
											className={cn(
												"cursor-pointer rounded-sm px-2 py-0.5 text-[11px] transition-colors duration-150",
												kindFilter === f.id
													? "bg-accent text-foreground"
													: "text-muted-foreground hover:text-foreground",
											)}
										>
											{locale === "zh-CN" ? f.zh : f.en}
										</button>
									))}
								</div>
							)}

							<OverlayScrollArea data-testid="right-shelf-body" className="border-t border-border/60">
								<div key={activeTab} className="lh-panel-enter">
									{activeTab === "stationery" ? (
										<div className="flex flex-col">
											<p className="px-3 py-3 text-xs text-muted-foreground">{t("shelf.stationeryTip")}</p>
											<button
												type="button"
												onClick={() => router.push("/chat/new")}
												className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent"
											>
												<span>{t("nav.newTeach")}</span>
											</button>
											<button
												type="button"
												onClick={() => router.push("/chat/new?mode=practice")}
												className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent"
											>
												<span>{t("nav.newPractice")}</span>
											</button>
											<button
												type="button"
												onClick={() => router.push("/")}
												className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent"
											>
												<span>{t("nav.home")}</span>
											</button>
										</div>
									) : activeTab === "review-desk" ? (
										reviewLoading ? (
											<div className="px-3 py-4 text-xs text-muted-foreground">{t("course.loading")}</div>
										) : reviewItems.length === 0 ? (
											<div className="px-3 py-4 text-xs text-muted-foreground">
												<p>{t("shelf.reviewEmpty")}</p>
												<button
													type="button"
													onClick={() =>
														router.push(
															`/chat/new?courseType=review${currentCourseId ? `&courseId=${encodeURIComponent(currentCourseId)}` : ""}`,
														)
													}
													className="mt-3 cursor-pointer rounded-md border border-border px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-accent"
												>
													{t("shelf.reviewStart")}
												</button>
											</div>
										) : (
											<div className="flex flex-col" data-testid="review-desk-list">
												<div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2 text-xs text-muted-foreground">
													<span>{t("shelf.reviewCount", { count: reviewItems.length })}</span>
													<button
														type="button"
														onClick={() =>
															router.push(
																`/chat/new?courseType=review${currentCourseId ? `&courseId=${encodeURIComponent(currentCourseId)}` : ""}`,
															)
														}
														className="cursor-pointer rounded-sm px-1.5 py-0.5 text-foreground transition-colors hover:bg-accent"
													>
														{t("shelf.reviewStart")}
													</button>
												</div>
												{reviewItems.map((item) => (
													<button
														key={item.id}
														type="button"
														title={t("shelf.reviewOpenChat")}
														onClick={() => router.push(`/chat/${item.chatId}`)}
														className="flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-accent"
													>
														<div className="flex items-center gap-2">
															<span
																className="inline-block size-1.5 shrink-0 rounded-full"
																style={{
																	backgroundColor:
																		item.severity === "urgent" ? "var(--lh-error)" : "var(--lh-warning)",
																}}
																aria-hidden
															/>
															<span className="min-w-0 flex-1 truncate font-prose text-sm text-foreground">
																{item.prompt}
															</span>
														</div>
														{item.hint && (
															<span className="truncate pl-3.5 text-xs text-muted-foreground">{item.hint}</span>
														)}
														<span className="truncate pl-3.5 font-mono text-[11px] text-muted-foreground/75">
															{item.chatTitle}
														</span>
													</button>
												))}
											</div>
										)
									) : loading ? (
										<div className="px-3 py-4 text-xs text-muted-foreground">{t("course.loading")}</div>
									) : assets.length === 0 ? (
										<div className="px-3 py-4 text-xs leading-relaxed text-muted-foreground">
											{t("shelf.emptyAssets")}
										</div>
									) : (
										<div className="flex flex-col">
											{assets.map((asset) => (
												<div
													key={asset.id}
													data-testid={`shelf-asset-${asset.id}`}
													title={asset.title}
													onMouseEnter={(event) => schedulePreview(asset.id, event.currentTarget)}
													onMouseLeave={cancelPreview}
													onFocus={(event) => schedulePreview(asset.id, event.currentTarget)}
													onBlur={cancelPreview}
													className="group flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-accent"
												>
													<div className="min-w-0 flex-1">
														<div className="truncate font-prose text-sm text-foreground">{asset.title}</div>
														<div className="truncate font-mono text-[11px] text-muted-foreground">
															{(locale === "zh-CN"
																? KIND_FILTERS.find((f) => f.id === asset.kind)?.zh
																: asset.kind) ?? asset.kind} · {asset.format}
														</div>
													</div>
													<button
														type="button"
														aria-label={t("shelf.deleteAsset")}
														title={t("shelf.deleteAsset")}
														onClick={() => void handleDeleteAsset(asset.id)}
														className="hidden cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:text-error group-hover:inline-flex"
													>
														<Trash2Icon className="size-3.5" />
													</button>
												</div>
											))}
										</div>
									)}
								</div>
							</OverlayScrollArea>
						</>
					)}
				</div>
				{preview && <AssetPreviewCard anchor={preview} onClose={cancelPreview} />}
		</aside>
		</>
	);
}

