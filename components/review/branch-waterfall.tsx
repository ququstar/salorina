"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpenIcon, ChevronRightIcon, FileTextIcon, FolderUpIcon, GripVerticalIcon, LayersIcon, PlusIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import {
	clampWaterfallPreviewTop,
	computeWaterfallPlacement,
	type ReviewMaterialLeaf,
	type ReviewRailBucket,
	type ReviewRailCategory,
} from "@/lib/review-workbench";
import { useLocale } from "@/lib/i18n/locale-context";
import { MICRO_TRANSITION } from "@/lib/motion-tokens";
import { MaterialViewer, type MaterialViewTarget } from "@/components/material-viewer";
import { cn } from "@/lib/utils";

export const REVIEW_DRAG_MIME = "application/x-lh-review-leaf";

const COURSE_CATEGORIES: readonly ReviewRailCategory[] = ["notes", "lessons", "visuals"] as const;
const ALL_CATEGORIES: readonly ReviewRailCategory[] = ["notes", "lessons", "visuals", "external"] as const;
const PANEL_WIDTH = 284;
const PREVIEW_WIDTH = 264;
const PREVIEW_MAX_HEIGHT = 240;
const HOVER_CLOSE_MS = 120;

export interface BranchWaterfallRailProps {
	buckets: Record<ReviewRailCategory, ReviewRailBucket>;
	openedIds: ReadonlySet<string>;
	onOpenLeaf: (leaf: ReviewMaterialLeaf) => void;
	onDragStartLeaf?: (leaf: ReviewMaterialLeaf) => void;
	onPickExternalFiles?: () => void;
}

/**
 * Top spine rail + cascading SVG branch waterfall (Salorina 0.8 Review).
 * - L-shaped branch guides use a crisp 2px micro-chamfer corner matching the
 *   editorial border-radius ladder.
 * - Hovering / focusing a branch illuminates the SVG path via strokeDashoffset.
 * - Right-edge triggers clamp leftward within 12px of the viewport and flip the
 *   hover preview card to the left side automatically.
 */
export function BranchWaterfallRail({
	buckets,
	openedIds,
	onOpenLeaf,
	onDragStartLeaf,
	onPickExternalFiles,
}: BranchWaterfallRailProps) {
	const { t } = useLocale();
	const reducedMotion = useReducedMotion();

	const [openCategory, setOpenCategory] = useState<ReviewRailCategory | null>(null);
	const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(new Set());
	const [hoveredLeaf, setHoveredLeaf] = useState<ReviewMaterialLeaf | null>(null);
	const [lockedPreviewLeaf, setLockedPreviewLeaf] = useState<ReviewMaterialLeaf | null>(null);
	/** Owner rule 2026-11-28: every material surface can open the ORIGINAL in its own
	 *  closable window — the waterfall's leaves included (double-click stages it on the
	 *  desk, which is a different verb). */
	const [viewTarget, setViewTarget] = useState<MaterialViewTarget | null>(null);
	const [previewTop, setPreviewTop] = useState(0);
	const [placement, setPlacement] = useState<{ top: number; left: number; previewSide: "right" | "left" } | null>(null);

	const triggerRefs = useRef<Partial<Record<ReviewRailCategory, HTMLButtonElement | null>>>({});
	const panelRef = useRef<HTMLDivElement>(null);
	const hoverTimerRef = useRef<number | null>(null);
	const closeTimerRef = useRef<number | null>(null);

	const measurePreviewTop = (rowEl: HTMLElement | null) => {
		if (!rowEl || !panelRef.current) return;
		const rowRect = rowEl.getBoundingClientRect();
		const panelRect = panelRef.current.getBoundingClientRect();
		setPreviewTop(
			clampWaterfallPreviewTop({
				rowTop: rowRect.top,
				panelTop: panelRect.top,
				panelHeight: panelRect.height,
				previewHeight: PREVIEW_MAX_HEIGHT,
				viewportHeight: window.innerHeight,
				margin: 12,
			}),
		);
	};

	const clearHoverTimer = () => {
		if (hoverTimerRef.current !== null) {
			window.clearTimeout(hoverTimerRef.current);
			hoverTimerRef.current = null;
		}
	};

	const clearCloseTimer = () => {
		if (closeTimerRef.current !== null) {
			window.clearTimeout(closeTimerRef.current);
			closeTimerRef.current = null;
		}
	};

	const scheduleClosePreview = () => {
		clearCloseTimer();
		closeTimerRef.current = window.setTimeout(() => {
			setHoveredLeaf(null);
			closeTimerRef.current = null;
		}, HOVER_CLOSE_MS);
	};

	useEffect(() => () => {
		clearHoverTimer();
		clearCloseTimer();
	}, []);

	const closePanel = useCallback(() => {
		clearHoverTimer();
		clearCloseTimer();
		setOpenCategory(null);
		setHoveredLeaf(null);
		setLockedPreviewLeaf(null);
	}, []);

	const updatePlacement = useCallback((cat: ReviewRailCategory) => {
		const btn = triggerRefs.current[cat];
		if (!btn) return;
		const rect = btn.getBoundingClientRect();
		const computed = computeWaterfallPlacement({
			anchorLeft: rect.left,
			anchorRight: rect.right,
			viewportWidth: window.innerWidth,
			panelWidth: PANEL_WIDTH,
			previewWidth: PREVIEW_WIDTH,
			margin: 12,
		});
		setPlacement({
			top: Math.round(rect.bottom + 6),
			left: Math.round(computed.panelLeft),
			previewSide: computed.previewSide,
		});
	}, []);

	useLayoutEffect(() => {
		if (!openCategory) return;
		updatePlacement(openCategory);
		const onResize = () => updatePlacement(openCategory);
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [openCategory, updatePlacement]);

	// Close on outside click or Escape
	useEffect(() => {
		if (!openCategory) return;
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target as Node | null;
			if (!target) return;
			if (panelRef.current?.contains(target)) return;
			for (const cat of ALL_CATEGORIES) {
				if (triggerRefs.current[cat]?.contains(target)) return;
			}
			closePanel();
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				closePanel();
			}
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown, true);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown, true);
		};
	}, [openCategory, closePanel]);

	const toggleCategory = (cat: ReviewRailCategory) => {
		if (openCategory === cat) {
			closePanel();
			return;
		}
		clearHoverTimer();
		clearCloseTimer();
		setHoveredLeaf(null);
		setLockedPreviewLeaf(null);
		setOpenCategory(cat);
		const firstGroup = buckets[cat].groups[0];
		setExpandedGroups(firstGroup ? new Set([firstGroup.key]) : new Set());
	};

	const toggleGroup = (key: string) => {
		setExpandedGroups((prev) => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
	};

	const categoryLabel = (cat: ReviewRailCategory): string => {
		if (cat === "notes") return t("reviewDesk.rail.notes");
		if (cat === "lessons") return t("reviewDesk.rail.lessons");
		if (cat === "visuals") return t("reviewDesk.rail.visuals");
		return t("reviewDesk.rail.external");
	};

	const categoryIcon = (cat: ReviewRailCategory) => {
		if (cat === "notes") return <FileTextIcon className="size-3.5 shrink-0" />;
		if (cat === "lessons") return <BookOpenIcon className="size-3.5 shrink-0" />;
		if (cat === "visuals") return <LayersIcon className="size-3.5 shrink-0" />;
		return <FolderUpIcon className="size-3.5 shrink-0" />;
	};

	const renderCategoryTrigger = (cat: ReviewRailCategory) => {
		const isOpen = openCategory === cat;
		const count = buckets[cat].total;
		return (
			<button
				key={cat}
				ref={(el) => {
					triggerRefs.current[cat] = el;
				}}
				type="button"
				data-testid={`review-rail-${cat}`}
				aria-expanded={isOpen}
				onClick={() => toggleCategory(cat)}
				className={cn(
					"relative inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-xs transition-colors",
					isOpen
						? "bg-accent text-foreground"
						: "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
				)}
			>
				{categoryIcon(cat)}
				<span>{categoryLabel(cat)}</span>
				<span className="font-mono text-[10px] tabular-nums text-muted-foreground/80">{count}</span>
				{isOpen ? (
					<span
						aria-hidden="true"
						className="absolute bottom-0 left-2 right-2 h-[1.5px] bg-foreground"
					/>
				) : null}
			</button>
		);
	};

	const activeBucket = openCategory ? buckets[openCategory] : null;
	const activePreview = lockedPreviewLeaf ?? hoveredLeaf;
	const hasExternalItems = buckets.external.total > 0;

	return (
		<div
			data-testid="review-top-rail"
			className="flex items-center justify-between gap-2 border-b border-border bg-background/95 px-4 py-2"
		>
			<div data-testid="review-rail-course-cluster" className="flex flex-wrap items-center gap-1">
				{COURSE_CATEGORIES.map(renderCategoryTrigger)}
			</div>

			<div data-testid="review-rail-external-cluster" className="flex shrink-0 items-center gap-1">
				{hasExternalItems ? (
					<>
						{renderCategoryTrigger("external")}
						{onPickExternalFiles ? (
							<button
								type="button"
								data-testid="review-rail-upload"
								aria-label={t("reviewDesk.desk.addExternal")}
								title={t("reviewDesk.desk.addExternal")}
								onClick={onPickExternalFiles}
								className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-border/80 text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground"
							>
								<PlusIcon className="size-3" />
							</button>
						) : null}
					</>
				) : onPickExternalFiles ? (
					<button
						type="button"
						data-testid="review-rail-upload"
						onClick={onPickExternalFiles}
						className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[3px] border border-border/80 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground"
					>
						<FolderUpIcon className="size-3" />
						<span>{t("reviewDesk.rail.external")} +</span>
					</button>
				) : (
					renderCategoryTrigger("external")
				)}
			</div>

			<AnimatePresence initial={false}>
				{openCategory && activeBucket && placement ? (
					<motion.div
						ref={panelRef}
						style={{ top: placement.top, left: placement.left, width: PANEL_WIDTH }}
						data-testid="review-waterfall-panel"
						data-preview-side={placement.previewSide}
						initial={reducedMotion ? false : { opacity: 0, y: -4 }}
						animate={{ opacity: 1, y: 0 }}
						exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
						transition={reducedMotion ? { duration: 0 } : MICRO_TRANSITION}
						className="fixed z-40"
					>
						<div className="relative flex max-h-[55vh] flex-col rounded-[4px] border border-border bg-popover text-popover-foreground shadow-sm">
							<div className="flex items-center justify-between border-b border-border/70 px-3 py-1.5 text-[11px] text-muted-foreground">
								<span className="font-mono uppercase tracking-widest">{categoryLabel(openCategory)}</span>
								<span>{t("reviewDesk.rail.dragHint")}</span>
							</div>

							{activeBucket.groups.length === 0 ? (
								<div className="px-3 py-5 text-center text-xs text-muted-foreground">
									{t("reviewDesk.rail.empty")}
								</div>
							) : (
								<OverlayScrollArea thumbClassName="rounded-[2px]" className="max-h-[calc(55vh-34px)] px-2 py-2">
									<div className="flex flex-col gap-1.5">
										{activeBucket.groups.map((group) => {
											const isExpanded = expandedGroups.has(group.key);
											const hasActiveChild = group.items.some(
												(it) => it.id === activePreview?.id || openedIds.has(it.id),
											);
											return (
												<div key={group.key} className="relative">
													<button
														type="button"
														data-testid={`waterfall-group-${group.key}`}
														aria-expanded={isExpanded}
														onClick={() => toggleGroup(group.key)}
														className="flex w-full cursor-pointer items-center gap-1.5 rounded-[3px] px-1.5 py-1 text-left text-xs font-medium text-foreground/90 transition-colors hover:bg-accent/60"
													>
														<span
															aria-hidden="true"
															className={cn(
																"h-3 w-[1.5px] shrink-0 transition-colors",
																hasActiveChild || isExpanded ? "bg-foreground" : "bg-border",
															)}
														/>
														<ChevronRightIcon
															className={cn(
																"size-3 shrink-0 text-muted-foreground transition-transform duration-150",
																isExpanded && "rotate-90",
															)}
														/>
														<span className="min-w-0 flex-1 truncate uppercase tracking-wider text-[11px]">
															{group.label}
														</span>
														<span className="font-mono text-[10px] text-muted-foreground">
															{group.items.length}
														</span>
													</button>

													{isExpanded ? (
														<div className="relative ml-2 mt-0.5 flex flex-col">
															{/* Continuous vertical spine behind the L-branches */}
															<span
																aria-hidden="true"
																className="pointer-events-none absolute bottom-3 left-[9px] top-0 w-px bg-border/80"
															/>
															{group.items.map((leaf, idx) => {
																const active = activePreview?.id === leaf.id;
																const onDesk = openedIds.has(leaf.id);
																const isLast = idx === group.items.length - 1;
																return (
																	<div
																		key={leaf.id}
																		draggable
																		data-testid="waterfall-leaf"
																		onDragStart={(e) => {
																			e.dataTransfer.setData(REVIEW_DRAG_MIME, leaf.id);
																			e.dataTransfer.effectAllowed = "copy";
																			onDragStartLeaf?.(leaf);
																		}}
																		onMouseEnter={(e) => {
																			const rowEl = e.currentTarget;
																			clearCloseTimer();
																			clearHoverTimer();
																			hoverTimerRef.current = window.setTimeout(() => {
																				measurePreviewTop(rowEl);
																				setHoveredLeaf(leaf);
																			}, 140);
																		}}
																		onMouseLeave={() => {
																			clearHoverTimer();
																			if (!lockedPreviewLeaf) scheduleClosePreview();
																		}}
																		className={cn(
																			"group relative flex items-center gap-1.5 rounded-[3px] py-1 pl-6 pr-1.5 text-xs transition-colors",
																			active
																				? "bg-accent text-foreground"
																				: "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
																		)}
																	>
																		{/* 2px micro-chamfer L-shaped branch guide with strokeDashoffset illumination */}
																		<svg
																			aria-hidden="true"
																			viewBox="0 0 24 28"
																			className="pointer-events-none absolute left-0 top-0 h-7 w-6 overflow-visible"
																			fill="none"
																		>
																			{!isLast ? (
																				<path
																					d="M 9.5 14 L 9.5 28"
																					stroke="currentColor"
																					strokeWidth="1"
																					className="text-border/80"
																				/>
																			) : null}
																			<path
																				d="M 9.5 0 L 9.5 12 Q 9.5 14 11.5 14 L 21 14"
																				stroke="currentColor"
																				strokeWidth="1"
																				className="text-border/90"
																			/>
																			<path
																				d="M 9.5 0 L 9.5 12 Q 9.5 14 11.5 14 L 21 14"
																				stroke="currentColor"
																				strokeWidth="1.4"
																				pathLength={1}
																				strokeDasharray="1"
																				strokeDashoffset={active || onDesk ? 0 : 1}
																				className={cn(
																					"text-foreground",
																					!reducedMotion && "transition-[stroke-dashoffset] duration-200 ease-out",
																				)}
																			/>
																		</svg>

																		<GripVerticalIcon className="size-3 shrink-0 cursor-grab opacity-40 group-hover:opacity-80" />
																		<button
																			type="button"
																			onClick={(e) => {
																				measurePreviewTop(e.currentTarget.closest("[data-testid='waterfall-leaf']") as HTMLElement | null);
																				setLockedPreviewLeaf((cur) => (cur?.id === leaf.id ? null : leaf));
																			}}
																			onDoubleClick={() => {
																				onOpenLeaf(leaf);
																				closePanel();
																			}}
																			className="min-w-0 flex-1 cursor-pointer truncate text-left"
																		>
																			<span className={cn("block truncate", (active || onDesk) && "font-medium text-foreground")}>
																				{leaf.title}
																			</span>
																		</button>
																		<button
																			type="button"
																			data-testid="waterfall-open-leaf"
																			onClick={() => {
																				onOpenLeaf(leaf);
																				closePanel();
																			}}
																			className="shrink-0 cursor-pointer rounded-[2px] px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-accent/80 hover:text-foreground"
																		>
																			{t("reviewDesk.rail.openOnDesk")}
																		</button>
																	</div>
																);
															})}
														</div>
													) : null}
												</div>
											);
										})}
									</div>
								</OverlayScrollArea>
							)}

							{/* Side hover / locked preview card — automatically flips left when near right edge */}
							<AnimatePresence initial={false}>
								{activePreview ? (
									<motion.div
										data-testid="waterfall-preview-card"
										initial={reducedMotion ? false : { opacity: 0, x: placement.previewSide === "right" ? -4 : 4 }}
										animate={{ opacity: 1, x: 0 }}
										exit={reducedMotion ? undefined : { opacity: 0, x: placement.previewSide === "right" ? -4 : 4 }}
										transition={reducedMotion ? { duration: 0 } : MICRO_TRANSITION}
										onMouseEnter={() => {
											clearCloseTimer();
											clearHoverTimer();
										}}
										onMouseLeave={() => {
											if (!lockedPreviewLeaf) scheduleClosePreview();
										}}
										style={{
											top: previewTop,
											width: PREVIEW_WIDTH,
											...(placement.previewSide === "right"
												? { left: PANEL_WIDTH + 8 }
												: { right: PANEL_WIDTH + 8 }),
										}}
										className="absolute flex flex-col gap-2 rounded-[4px] border border-border bg-popover p-3 text-xs text-popover-foreground shadow-sm"
									>
										<div className="flex items-start justify-between gap-2">
											<div className="min-w-0">
												<div className="truncate font-medium text-foreground">{activePreview.title}</div>
												<div className="font-mono text-[10px] text-muted-foreground">{activePreview.subtitle}</div>
											</div>
										</div>
										{activePreview.imageDataUrl ? (
											// eslint-disable-next-line @next/next/no-img-element
											<img
												src={activePreview.imageDataUrl}
												alt={activePreview.title}
												className="max-h-36 w-full rounded-[3px] border border-border/60 object-contain bg-background"
											/>
										) : (
											<p className="line-clamp-5 whitespace-pre-wrap text-[11px] leading-relaxed text-muted-foreground">
												{activePreview.preview}
											</p>
										)}
										<div className="flex items-center justify-end gap-1.5 border-t border-border/60 pt-2">
											<button
												type="button"
												onClick={() => {
													onOpenLeaf(activePreview);
													closePanel();
												}}
												className="cursor-pointer rounded-[3px] border border-border bg-background px-2 py-1 text-[11px] text-foreground transition-colors hover:bg-accent"
											>
												{t("reviewDesk.rail.openOnDesk")}
											</button>
										</div>
									</motion.div>
								) : null}
							</AnimatePresence>
						</div>
					</motion.div>
				) : null}
			</AnimatePresence>
			<MaterialViewer target={viewTarget} onClose={() => setViewTarget(null)} />
		</div>
	);
}
