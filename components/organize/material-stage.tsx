"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
	BookOpenIcon,
	CheckIcon,
	ChevronDownIcon,
	ChevronUpIcon,
	FilePlus2Icon,
	FileTextIcon,
	ImageIcon,
	LayersIcon,
	MessageSquareIcon,
	SendHorizontalIcon,
	SparklesIcon,
	SquareIcon,
	XIcon,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { MaterialViewer, type MaterialViewTarget } from "@/components/material-viewer";
import {
	finishDictation,
	isDictationActive,
	joinDictation,
	useDictationTarget,
	type Dictation,
} from "@/components/dictation";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import {
	OrganizeDictationBar,
	toPrimaryOrganizeDictation,
	toSideOrganizeDictation,
} from "@/components/organize/organize-dictation";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import {
	enterOrganizeAction,
	formatCollapsedMasterSummary,
	nextMasterExpandedOnScroll,
	ORGANIZE_EXPAND_DIST,
	type OrganizeMaterialBuckets,
	type OrganizeMaterialItem,
} from "@/lib/organize-workbench";
import { useLocale } from "@/lib/i18n/locale-context";
import { MICRO_TRANSITION, STUDY_SPRING } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";
import { actionForBinding, eventBinding } from "@/src/core";

export interface OrganizeMessageEntry {
	id: string;
	role: "user" | "assistant";
	text: string;
}

export interface MaterialStageProps {
	buckets: OrganizeMaterialBuckets;
	selectedIds: ReadonlySet<string>;
	focusedMaterialId: string | null;
	busy: boolean;
	compacting?: boolean;
	sideReplies: ReadonlyMap<string, string>;
	dictation?: Dictation;
	onToggleSelect: (id: string) => void;
	onClearSelected?: () => void;
	onFocusMaterial: (id: string | null) => void;
	onStartOrganize: (instruction: string) => void;
	onSendSideAsk: (material: OrganizeMaterialItem, question: string) => void;
	onStop?: () => void;
	onDropExternalFiles: (files: FileList | File[]) => void;
	onPickExternalFiles: () => void;
	/** Demo mode: 发起整理 advances the stage WITHOUT calling the model. */
	demoMode?: boolean;
	onToggleDemoMode?: () => void;
}

/**
 * Organize (整理) Stage 1 — Material Staging Desk + Morphing Master/Side Dialog.
 *
 * - Top/main area: Lecture summary cards (hover preview, click to stage)
 * - Secondary tray: Saved demos / visuals / models / notes
 * - External drop zone: Drag/add external files (indexed on-demand, never floods context)
 * - Morphing dialog: Anchored at the bottom as collapsible master organize bar;
 *   scroll-away hysteresis folds it smoothly, preserving draft & chips via `hidden`.
 *   When a single material is focused for side-ask, it springs (`layoutId`) right
 *   beside/below that card with per-card draft persistence and scoped dictation.
 */
export function MaterialStage({
	buckets,
	selectedIds,
	focusedMaterialId,
	busy,
	compacting = false,
	sideReplies,
	dictation,
	onToggleSelect,
	onClearSelected,
	onFocusMaterial,
	onStartOrganize,
	onSendSideAsk,
	onStop,
	onDropExternalFiles,
	onPickExternalFiles,
	demoMode,
	onToggleDemoMode,
}: MaterialStageProps) {
	const { locale } = useLocale();
	const zh = locale !== "en";
	const reducedMotion = useReducedMotion();
	const controller = useOptionalInteractionLayers();

	const [hoveredId, setHoveredId] = useState<string | null>(null);
	/** Right-click opens the ORIGINAL of a material in its own closable window
	 *  (owner rule 2026-11-28: a title alone does not tell you what it is). */
	const [viewTarget, setViewTarget] = useState<MaterialViewTarget | null>(null);
	// Owner report 2026-11-28: the hover summary used to be an in-flow expansion
	// inside the card, so showing it grew the card and pushed the whole grid row
	// down. It now floats below the card; this timer just keeps it from blinking
	// when the pointer crosses the small gap under the card.
	const hoverCloseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const cancelHoverClose = () => {
		if (hoverCloseRef.current) {
			clearTimeout(hoverCloseRef.current);
			hoverCloseRef.current = null;
		}
	};
	const scheduleHoverClose = (id: string) => {
		cancelHoverClose();
		hoverCloseRef.current = setTimeout(() => {
			hoverCloseRef.current = null;
			setHoveredId((cur) => (cur === id ? null : cur));
		}, 220);
	};
	useEffect(() => cancelHoverClose, []);
	const [masterInput, setMasterInput] = useState("");
	const [sideDrafts, setSideDrafts] = useState<Record<string, string>>({});
	const [masterExpanded, setMasterExpanded] = useState(true);
	const [dragOver, setDragOver] = useState(false);

	const masterInputRef = useRef("");
	const sideDraftsRef = useRef<Record<string, string>>({});
	const masterExpandedRef = useRef(true);
	masterExpandedRef.current = masterExpanded;
	const collapsedByScrollRef = useRef(false);
	const expandIntentRef = useRef(false);
	const expandIntentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const geometryAtRef = useRef(0);
	const growthAtRef = useRef(0);
	const submittingMasterRef = useRef(false);
	const submittingSideRef = useRef(false);

	const stageScrollRef = useRef<HTMLDivElement | null>(null);
	const masterDialogRef = useRef<HTMLDivElement | null>(null);
	const masterTextareaRef = useRef<HTMLTextAreaElement | null>(null);
	const sideInputRef = useRef<HTMLTextAreaElement>(null);
	const sideDialogRef = useRef<HTMLDivElement | null>(null);
	const sideLayerId = useId();
	const mountedRef = useRef(true);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const allMaterials = [
		...buckets.lectures,
		...buckets.visuals,
		...buckets.notes,
		...buckets.external,
	];
	const selectedMaterials = allMaterials.filter((m) => selectedIds.has(m.id));
	const focusedMaterial = focusedMaterialId
		? allMaterials.find((m) => m.id === focusedMaterialId) ?? null
		: null;
	const focusedId = focusedMaterial?.id ?? null;

	const primaryDictation = dictation ? toPrimaryOrganizeDictation(dictation) : undefined;

	const focusedMaterialRef = useRef(focusedMaterial);
	focusedMaterialRef.current = focusedMaterial;
	const rawDictationRef = useRef(dictation);
	rawDictationRef.current = dictation;
	const primaryDictationActiveRef = useRef(Boolean(primaryDictation?.active));
	primaryDictationActiveRef.current = Boolean(primaryDictation?.active);

	const updateMasterInput = useCallback((next: string) => {
		masterInputRef.current = next;
		setMasterInput(next);
	}, []);

	const updateSideDraft = useCallback((materialId: string, next: string) => {
		if (!mountedRef.current) return;
		const nextMap = { ...sideDraftsRef.current, [materialId]: next };
		sideDraftsRef.current = nextMap;
		setSideDrafts(nextMap);
	}, []);

	const appendMasterDictation = useCallback((spoken: string) => {
		if (!mountedRef.current) return;
		const next = joinDictation(masterInputRef.current, spoken);
		masterInputRef.current = next;
		setMasterInput(next);
	}, []);

	// Claim primary dictation target when Stage 1 master dock is the active primary surface
	useDictationTarget(appendMasterDictation, !focusedMaterial);

	// Auto-unfold master bar if primary dictation activates while collapsed
	useEffect(() => {
		if (primaryDictation?.active && !focusedMaterial && !masterExpandedRef.current) {
			collapsedByScrollRef.current = false;
			masterExpandedRef.current = true;
			setMasterExpanded(true);
		}
	}, [primaryDictation?.active, focusedMaterial]);

	useEffect(() => {
		return () => {
			if (expandIntentTimerRef.current) clearTimeout(expandIntentTimerRef.current);
		};
	}, []);

	// Scroll-away hysteresis attached directly to OverlayScrollArea's DOM element
	// (OverlayScrollArea overwrites JSX onScroll prop, so we listen via scrollRef).
	useEffect(() => {
		const el = stageScrollRef.current;
		if (!el) return;
		let prevW = el.clientWidth;
		let prevH =
			el.firstElementChild instanceof HTMLElement
				? el.firstElementChild.scrollHeight
				: el.scrollHeight;

		const ro =
			typeof ResizeObserver !== "undefined"
				? new ResizeObserver(() => {
						const nextW = el.clientWidth;
						const nextH =
							el.firstElementChild instanceof HTMLElement
								? el.firstElementChild.scrollHeight
								: el.scrollHeight;
						if (Math.abs(nextW - prevW) > 1) {
							prevW = nextW;
							geometryAtRef.current = Date.now();
						}
						if (nextH > prevH + 0.5) {
							growthAtRef.current = Date.now();
						}
						prevH = nextH;
					})
				: null;
		if (ro) {
			ro.observe(el);
			if (el.firstElementChild) ro.observe(el.firstElementChild);
		}

		const onScroll = () => {
			const now = Date.now();
			if (now - geometryAtRef.current < 400 || now - growthAtRef.current < 400) return;
			if (expandIntentRef.current) {
				if (el.scrollTop < ORGANIZE_EXPAND_DIST) {
					expandIntentRef.current = false;
				} else {
					return;
				}
			}
			const activeEl = typeof document !== "undefined" ? document.activeElement : null;
			const dockFocused = Boolean(
				masterDialogRef.current && activeEl && masterDialogRef.current.contains(activeEl),
			);
			const suppressed =
				Boolean(focusedMaterialRef.current) ||
				dockFocused ||
				Boolean(primaryDictationActiveRef.current);

			const next = nextMasterExpandedOnScroll({
				expanded: masterExpandedRef.current,
				scrollTop: el.scrollTop,
				suppressed,
				collapsedByScroll: collapsedByScrollRef.current,
			});
			collapsedByScrollRef.current = next.collapsedByScroll;
			if (next.expanded !== masterExpandedRef.current) {
				masterExpandedRef.current = next.expanded;
				setMasterExpanded(next.expanded);
			}
		};

		el.addEventListener("scroll", onScroll, { passive: true });
		return () => {
			ro?.disconnect();
			el.removeEventListener("scroll", onScroll);
		};
	}, []);

	const switchFocusMaterial = useCallback(
		async (nextId: string | null) => {
			const curId = focusedMaterialRef.current?.id;
			const raw = rawDictationRef.current;
			if (curId && raw?.active && raw.destinationId === `organize:side:${curId}`) {
				try {
					await raw.finishFor(`organize:side:${curId}`);
				} catch {
					/* canceled during navigation */
				}
			}
			onFocusMaterial(nextId);
		},
		[onFocusMaterial],
	);

	// Register Side-Ask as a shared InteractionLayer popup so document-level Esc
	// owns non-textarea focus (dictation-toggle, close button, blurred body)
	// before KeyboardShortcuts can fire lh:kbd-abort-turn.
	useLayoutEffect(() => {
		if (!controller || !focusedId) return;
		return controller.register({
			id: sideLayerId,
			kind: "popup",
			rootRef: sideDialogRef,
			onClose: (reason) => {
				if (reason !== "escape") return "blocked";
				if (rawDictationRef.current?.active || isDictationActive()) {
					if (rawDictationRef.current?.active) rawDictationRef.current.cancel();
					else window.dispatchEvent(new CustomEvent("lh:kbd-cancel-dictation"));
					return "handled-without-close";
				}
				void switchFocusMaterial(null);
				return "closed";
			},
		});
	}, [controller, sideLayerId, focusedId, switchFocusMaterial]);

	// Focus side textarea when morphing to a card; when no InteractionLayersProvider
	// is present (standalone tests), bind fallback Esc on document (before window).
	useEffect(() => {
		if (!focusedId) return;
		const frame = requestAnimationFrame(() => sideInputRef.current?.focus());
		if (controller) {
			return () => cancelAnimationFrame(frame);
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			if (rawDictationRef.current?.active || isDictationActive()) {
				e.preventDefault();
				e.stopPropagation();
				if (rawDictationRef.current?.active) rawDictationRef.current.cancel();
				else window.dispatchEvent(new CustomEvent("lh:kbd-cancel-dictation"));
				return;
			}
			e.preventDefault();
			e.stopPropagation();
			void switchFocusMaterial(null);
		};
		document.addEventListener("keydown", onKey);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("keydown", onKey);
		};
	}, [focusedId, controller, switchFocusMaterial]);

	const handleExpandMaster = () => {
		collapsedByScrollRef.current = false;
		expandIntentRef.current = true;
		if (expandIntentTimerRef.current) clearTimeout(expandIntentTimerRef.current);
		expandIntentTimerRef.current = setTimeout(() => {
			expandIntentRef.current = false;
		}, 450);
		masterExpandedRef.current = true;
		setMasterExpanded(true);
		requestAnimationFrame(() => masterTextareaRef.current?.focus());
	};

	const handleCollapseMaster = () => {
		collapsedByScrollRef.current = false;
		expandIntentRef.current = false;
		masterExpandedRef.current = false;
		setMasterExpanded(false);
	};

	const masterCanSend = busy
		? Boolean(masterInput.trim() || primaryDictation?.active)
		: selectedMaterials.length > 0 || Boolean(masterInput.trim()) || Boolean(primaryDictation?.active);
	const masterAction = enterOrganizeAction({
		busy,
		canSend: masterCanSend,
		hasStop: Boolean(onStop),
	});

	const submitMaster = async () => {
		if (submittingMasterRef.current || compacting) return;
		if (masterAction === "stop") {
			onStop?.();
			return;
		}
		if (masterAction !== "send") return;
		submittingMasterRef.current = true;
		try {
			if (primaryDictation?.active || isDictationActive()) {
				await finishDictation();
				if (primaryDictation?.active) await primaryDictation.finish();
			}
		} catch {
			submittingMasterRef.current = false;
			return;
		}
		submittingMasterRef.current = false;
		const text = masterInputRef.current.trim();
		if (selectedMaterials.length === 0 && !text) return;
		updateMasterInput("");
		onStartOrganize(text);
	};

	const submitSideAsk = async (item: OrganizeMaterialItem, sideDictation?: Dictation) => {
		if (submittingSideRef.current || compacting) return;
		const draft = sideDraftsRef.current[item.id] ?? "";
		const canSend = Boolean(draft.trim() || sideDictation?.active);
		const action = enterOrganizeAction({ busy, canSend, hasStop: Boolean(onStop) });
		if (action === "stop") {
			onStop?.();
			return;
		}
		if (action !== "send") return;
		submittingSideRef.current = true;
		try {
			if (sideDictation?.active) {
				await sideDictation.finish();
			}
		} catch {
			submittingSideRef.current = false;
			return;
		}
		submittingSideRef.current = false;
		const flushed = (sideDraftsRef.current[item.id] ?? "").trim();
		if (!flushed) return;
		updateSideDraft(item.id, "");
		onSendSideAsk(item, flushed);
	};

	const dialogTransition = reducedMotion ? { duration: 0 } : STUDY_SPRING;
	const barTransition = reducedMotion ? { duration: 0 } : MICRO_TRANSITION;

	/**
	 * Column stacks instead of CSS multi-column: `columns-*` re-balances whenever a
	 * card's height changes, so hovering the LAST card of a column made cards jump
	 * between columns ("卡来卡去", owner report 2026-11-28). Explicit stacks split
	 * row-first (index % count) and a growing preview can only ever push its own
	 * column down — which is also the original left-to-right reading order.
	 */
	const [autoColumns, setAutoColumns] = useState(1);
	useEffect(() => {
		const two = window.matchMedia("(min-width: 640px)");
		const three = window.matchMedia("(min-width: 1024px)");
		const sync = () => setAutoColumns(three.matches ? 3 : two.matches ? 2 : 1);
		sync();
		two.addEventListener?.("change", sync);
		three.addEventListener?.("change", sync);
		return () => {
			two.removeEventListener?.("change", sync);
			three.removeEventListener?.("change", sync);
		};
	}, []);

	/** Owner request 2026-11-28: the grid density is the learner's call. `null`
	 *  keeps the breakpoint default; an explicit 1–4 wins and is remembered. */
	const COLUMNS_KEY = "lh.organize.materialColumns";
	const [columnsPref, setColumnsPref] = useState<number | null>(null);
	useEffect(() => {
		try {
			const stored = Number(window.localStorage.getItem(COLUMNS_KEY));
			if (Number.isInteger(stored) && stored >= 1 && stored <= 4) setColumnsPref(stored);
		} catch {
			// private mode / no storage: keep the automatic default
		}
	}, []);
	const chooseColumns = (next: number | null) => {
		setColumnsPref(next);
		try {
			if (next) window.localStorage.setItem(COLUMNS_KEY, String(next));
			else window.localStorage.removeItem(COLUMNS_KEY);
		} catch {
			// remember-for-next-time is a nicety, never a requirement
		}
	};
	const columnCount = Math.max(1, Math.min(4, columnsPref ?? autoColumns));

	function renderCardColumns(items: readonly OrganizeMaterialItem[]) {
		return (
			<div className="flex items-start gap-2.5">
				{Array.from({ length: columnCount }, (_, column) => (
					<div key={column} className="flex min-w-0 flex-1 flex-col gap-2.5">
						{items.filter((_, index) => index % columnCount === column).map(renderMaterialCard)}
					</div>
				))}
			</div>
		);
	}

	const renderMaterialCard = (item: OrganizeMaterialItem) => {
		const isSelected = selectedIds.has(item.id);
		const isFocused = focusedMaterialId === item.id;
		const isHovered = hoveredId === item.id;
		const reply = sideReplies.get(item.id);
		const sideValue = sideDrafts[item.id] ?? "";

		const sideDictation =
			isFocused && dictation
				? toSideOrganizeDictation(dictation, item.id, (spoken) => {
						const cur = sideDraftsRef.current[item.id] ?? "";
						updateSideDraft(item.id, joinDictation(cur, spoken));
					})
				: undefined;
		const sideAction = enterOrganizeAction({
			busy,
			canSend: Boolean(sideValue.trim() || sideDictation?.active),
			hasStop: Boolean(onStop),
		});

		const KindIcon =
			item.kind === "lecture"
				? BookOpenIcon
				: item.kind === "visual"
					? LayersIcon
					: item.kind === "external" && item.imageDataUrl
						? ImageIcon
						: FileTextIcon;

		return (
			<div
				key={item.id}
				className={cn("relative flex flex-col", isHovered && !isFocused && "z-20")}
				// Hover lives on the WRAPPER, not the card: the preview floats out of
				// flow below the card, and a short close delay keeps it stable while
				// the pointer crosses the gap (owner report 2026-11-28: an in-flow
				// preview animated `height: 0 -> auto`, which grew the card and
				// pushed every sibling card in the row).
				onMouseEnter={() => {
					cancelHoverClose();
					setHoveredId(item.id);
				}}
				onMouseLeave={() => scheduleHoverClose(item.id)}
			>
				<div
					data-testid={`organize-card-${item.kind}`}
					data-selected={isSelected ? "true" : "false"}
					data-focused={isFocused ? "true" : "false"}
					onContextMenu={(e) => {
						e.preventDefault();
						setViewTarget({
							title: item.title,
							subtitle: item.subtitle,
							summary: item.summary,
							sourceKind: item.sourceKind,
							refId: item.refId,
							content: item.inlineContent,
							imageDataUrl: item.imageDataUrl,
							format: item.assetFormat,
						});
					}}
					onClick={() => onToggleSelect(item.id)}
					role="button"
					tabIndex={0}
					onKeyDown={(e) => {
						if (e.key === "Enter" || e.key === " ") {
							e.preventDefault();
							onToggleSelect(item.id);
						}
					}}
					className={cn(
						"group relative flex cursor-pointer flex-col gap-1.5 rounded-lg border p-3 text-left",
						"transition-[background-color,border-color,box-shadow] duration-200 ease-out",
						isHovered && !isFocused && "shadow-sm",
						isFocused
							? "border-primary bg-card ring-1 ring-primary/30"
							: isSelected
								? "border-primary/70 bg-accent/40"
								: "border-border/80 bg-card/60 hover:border-muted-foreground/50 hover:bg-card",
					)}
				>
					<div className="flex items-start justify-between gap-2">
						<div className="flex min-w-0 items-center gap-1.5">
							<KindIcon className="size-3.5 shrink-0 text-muted-foreground" />
							<span className="truncate font-ui text-xs font-medium text-foreground">
								{item.title}
							</span>
						</div>
						<div className="flex shrink-0 items-center gap-1">
							<button
								type="button"
								data-testid="organize-card-side-ask"
								title={zh ? "针对这份材料侧问" : "Ask about this material"}
								onClick={(e) => {
									e.stopPropagation();
									void switchFocusMaterial(isFocused ? null : item.id);
								}}
								className={cn(
									"cursor-pointer rounded-sm px-1.5 py-0.5 font-ui text-[10px] transition-colors",
									isFocused
										? "bg-primary/15 text-primary"
										: "text-muted-foreground opacity-70 hover:bg-accent hover:text-foreground group-hover:opacity-100",
								)}
							>
								{zh ? "侧问" : "Ask"}
							</button>
							<span
								aria-hidden
								className={cn(
									"flex size-4 items-center justify-center rounded-sm border transition-colors",
									isSelected
										? "border-primary bg-primary text-primary-foreground"
										: "border-border/90 bg-background/60 text-transparent",
								)}
							>
								<CheckIcon className="size-2.5" />
							</span>
						</div>
					</div>

					<div className="font-mono text-[10px] text-muted-foreground">
						{item.subtitle}
					</div>

					{item.imageDataUrl && (
						<div className="mt-1 overflow-hidden rounded-sm border border-border/60 bg-background">
							{/* eslint-disable-next-line @next/next/no-img-element */}
							<img
								src={item.imageDataUrl}
								alt={item.title}
								className="h-20 w-full object-cover"
							/>
						</div>
					)}

					{/* Hover summary preview: IN FLOW below the card, so the cards beneath
					    (same column) slide down — but the negative bottom margin makes the
					    shift smaller than the panel itself, i.e. the panel overlaps the
					    next card a little instead of fully displacing it. Height animates
					    from 0, so the push is a transition, never a jump (owner report
					    2026-11-28: it used to appear as one instant block). */}
				</div>

				<AnimatePresence initial={false}>
					{isHovered && !isFocused && item.summary ? (
						<motion.div
							initial={reducedMotion ? false : { height: 0, opacity: 0, marginBottom: 0 }}
							animate={{ height: "auto", opacity: 1, marginBottom: -26 }}
							exit={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0, marginBottom: 0 }}
							transition={reducedMotion ? { duration: 0 } : { duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
							className="relative z-10 overflow-hidden"
						>
							<div
								data-testid={`organize-card-preview-${item.kind}`}
								className="mt-1.5 max-h-28 overflow-hidden rounded-sm border border-border/70 bg-popover px-2.5 py-2 font-ui text-[11px] leading-relaxed text-muted-foreground shadow-sm"
							>
								{item.summary}
							</div>
						</motion.div>
					) : null}
				</AnimatePresence>

				{/* Morphing Side Dialog — springs directly from the master bottom dock */}
				{isFocused && (
					<motion.div
						ref={sideDialogRef}
						layoutId="organize-dialog-shell"
						transition={dialogTransition}
						data-testid="organize-side-dialog"
						onKeyDown={(e) => {
							if (
								sideDictation &&
								actionForBinding(eventBinding(e.nativeEvent)) === "toggle-dictation"
							) {
								e.preventDefault();
								e.stopPropagation();
								if (sideDictation.blocked || compacting) return;
								sideDictation.toggle();
							}
						}}
						className="relative z-20 mt-2 rounded-sm border border-primary/70 bg-card p-3 shadow-sm"
					>
						{/* Crisp 2px directional pointer connecting back to the selected card */}
						<div
							aria-hidden
							className="absolute -top-1.5 left-6 size-2.5 rotate-45 border-l border-t border-primary/70 bg-card"
						/>
						<div className="mb-2 flex items-center justify-between gap-2">
							<div className="flex min-w-0 items-center gap-1.5 font-ui text-[11px] font-medium text-primary">
								<MessageSquareIcon className="size-3 shrink-0" />
								<span className="truncate">
									{zh ? `侧问 · ${item.title}` : `Side-ask · ${item.title}`}
								</span>
							</div>
							<button
								type="button"
								data-testid="organize-side-close"
								onClick={() => void switchFocusMaterial(null)}
								className="flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 font-ui text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
							>
								<span>{zh ? "回统筹" : "Dock"}</span>
								<XIcon className="size-3" />
							</button>
						</div>

						{reply && (
							<div className="mb-2 max-h-40 overflow-y-auto rounded-sm border border-border/60 bg-background/70 px-2.5 py-2 text-xs">
								<ToolContentResponse>{reply}</ToolContentResponse>
							</div>
						)}

						<div className="flex flex-col gap-2">
							<textarea
								ref={sideInputRef}
								data-testid="organize-side-input"
								value={sideValue}
								onChange={(e) => updateSideDraft(item.id, e.target.value)}
								onKeyDown={(e) => {
									if (
										e.nativeEvent.isComposing ||
										!isInteractionScopeEligible(e.currentTarget, controller)
									) {
										return;
									}
									if (e.key === "Escape") {
										controller?.claimEscape(e);
										e.preventDefault();
										e.stopPropagation();
										if (sideDictation?.active || isDictationActive()) {
											(sideDictation?.active ? sideDictation : dictation)?.cancel();
										} else {
											void switchFocusMaterial(null);
										}
										return;
									}
									if (
										e.key === "Enter" &&
										(!e.shiftKey || e.metaKey || e.ctrlKey)
									) {
										e.preventDefault();
										e.stopPropagation();
										void submitSideAsk(item, sideDictation);
									}
								}}
								rows={2}
								placeholder={
									zh
										? "只针对这份材料问一句（例如：它和上一讲的分界在哪？）"
										: "Ask specifically about this material…"
								}
								className="field-sizing-content lh-input max-h-36 min-h-[44px] w-full resize-none rounded-sm border border-border bg-background px-2.5 py-1.5 text-foreground outline-none focus:border-primary/70"
							/>
							<div className="flex items-center justify-between gap-2">
								{sideDictation ? (
									<OrganizeDictationBar
										dictation={sideDictation}
										disabled={compacting}
									/>
								) : (
									<span className="font-ui text-[10px] text-muted-foreground">
										{zh ? "↵ 发送 · ⇧↵ 换行" : "↵ send · ⇧↵ newline"}
									</span>
								)}
								<button
									type="button"
									data-testid="organize-side-send-btn"
									aria-label={
										sideAction === "stop"
											? zh
												? "停止生成"
												: "Stop"
											: zh
												? "发送侧问"
												: "Ask"
									}
									disabled={compacting || sideAction === "none"}
									onClick={() => void submitSideAsk(item, sideDictation)}
									className={cn(
										"flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-2.5 font-ui text-xs font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-40",
										sideAction === "stop"
											? "border border-border bg-secondary text-foreground hover:bg-accent"
											: "bg-primary text-primary-foreground",
									)}
								>
									{sideAction === "stop" ? (
										<>
											<SquareIcon className="size-3" />
											{zh ? "停止" : "Stop"}
										</>
									) : (
										<>
											<SendHorizontalIcon className="size-3.5" />
											{zh ? "问" : "Ask"}
										</>
									)}
								</button>
							</div>
						</div>
					</motion.div>
				)}
			</div>
		);
	};

	const isEmpty = allMaterials.length === 0;
	const showMasterExpanded = masterExpanded && !focusedMaterial;
	const showMasterCollapsed = !masterExpanded && !focusedMaterial;
	const visibleChips = selectedMaterials.slice(0, 2);
	const hiddenChipCount = Math.max(0, selectedMaterials.length - visibleChips.length);

	return (
		<div
			data-testid="organize-material-stage"
			onDragOver={(e) => {
				e.preventDefault();
				if (!dragOver) setDragOver(true);
			}}
			onDragLeave={(e) => {
				if (e.currentTarget === e.target) setDragOver(false);
			}}
			onDrop={(e) => {
				e.preventDefault();
				setDragOver(false);
				if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
					onDropExternalFiles(e.dataTransfer.files);
				}
			}}
			className={cn(
				"relative flex min-h-0 flex-1 flex-col overflow-hidden transition-colors",
				dragOver && "bg-primary/5",
			)}
		>
			<MaterialViewer target={viewTarget} onClose={() => setViewTarget(null)} />
			<OverlayScrollArea
				scrollRef={stageScrollRef}
				thumbClassName="rounded-[2px]"
				// Owner report 2026-11-28: hovering the LAST row pushed everything above
				// up instead of growing downward — that is scroll anchoring reacting to
				// content appearing below the viewport. The tail padding below absorbs
				// the growth of the hover preview (max-h-28 + gap), so nothing needs to
				// move; anchoring off keeps the viewport pinned either way.
				className="min-h-0 flex-1 [overflow-anchor:none]"
			>
				<div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-5 pb-52 [overflow-anchor:none]">
					{/* Grid density control: the learner picks how wide the cards are. */}
					<div className="-mb-3 flex items-center justify-end gap-1 font-ui text-[10px] text-muted-foreground">
						<span className="uppercase tracking-wider">{zh ? "栅格" : "Columns"}</span>
						{([null, 1, 2, 3, 4] as const).map((value) => {
							const active = columnsPref === value;
							return (
								<button
									key={String(value ?? "auto")}
									type="button"
									data-testid={`organize-columns-${value ?? "auto"}`}
									aria-pressed={active}
									title={
										value === null
											? zh
												? "随窗口自动"
												: "Follow the window"
											: zh
												? `${value} 列`
												: `${value} columns`
									}
									onClick={() => chooseColumns(value)}
									className={cn(
										"cursor-pointer rounded-sm px-1.5 py-0.5 font-mono tabular-nums transition-colors",
										active
											? "bg-accent text-foreground"
											: "text-muted-foreground/70 hover:bg-accent/60 hover:text-foreground",
									)}
								>
									{value ?? (zh ? "自动" : "Auto")}
								</button>
							);
						})}
					</div>

					{/* Section 1: Lecture Summaries */}
					<section aria-label={zh ? "专讲课摘要" : "Lecture summaries"}>
						<div className="mb-2.5 flex items-center justify-between">
							<div className="flex items-center gap-2">
								<BookOpenIcon className="size-3.5 text-muted-foreground" />
								<h2 className="font-ui text-xs font-medium uppercase tracking-wider text-muted-foreground">
									{zh ? "专讲课摘要 · 悬停预览 / 点选收入" : "Lecture Summaries · Hover preview / Click to stage"}
								</h2>
								<span className="font-mono text-[10px] tabular-nums text-muted-foreground/80">
									({buckets.lectures.length})
								</span>
							</div>
							<button
								type="button"
								onClick={onPickExternalFiles}
								className="flex cursor-pointer items-center gap-1 rounded-sm px-2 py-1 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<FilePlus2Icon className="size-3.5" />
								{zh ? "添外部文件" : "Add external file"}
							</button>
						</div>

						{buckets.lectures.length > 0 ? (
							renderCardColumns(buckets.lectures)
						) : (
							<div className="rounded-sm border border-dashed border-border/80 px-4 py-5 font-ui text-xs text-muted-foreground">
								{zh
									? "本课暂无前置专讲记录。你可以直接拖入外部 Markdown/图片，或在下方统筹框说明想整理的主题。"
									: "No prior lectures in this course yet. Drop external files or describe what to organize below."}
							</div>
						)}
					</section>

					{/* Section 2: Saved Demos / Visuals / Models */}
					<section aria-label={zh ? "已存演示与图表" : "Saved demos and figures"}>
						<div className="mb-2.5 flex items-center gap-2">
							<LayersIcon className="size-3.5 text-muted-foreground" />
							<h2 className="font-ui text-xs font-medium uppercase tracking-wider text-muted-foreground">
								{zh ? "已存演示 / 图表 / 模型（交由老师整合）" : "Saved Demos / Figures / Models"}
							</h2>
							<span className="font-mono text-[10px] tabular-nums text-muted-foreground/80">
								({buckets.visuals.length})
							</span>
						</div>

						{buckets.visuals.length > 0 ? (
							renderCardColumns(buckets.visuals)
						) : (
							<div className="rounded-sm border border-dashed border-border/60 px-4 py-3.5 font-ui text-xs text-muted-foreground/80">
								{zh
									? "暂无已保存的交互演示或图表资产。"
									: "No saved demos or figures yet."}
							</div>
						)}
					</section>

					{/* Section 3: Saved Notes & Externally Dropped Files */}
					{(buckets.notes.length > 0 || buckets.external.length > 0 || isEmpty) && (
						<section aria-label={zh ? "笔记与外部素材" : "Notes and external files"}>
							<div className="mb-2.5 flex items-center justify-between">
								<div className="flex items-center gap-2">
									<FileTextIcon className="size-3.5 text-muted-foreground" />
									<h2 className="font-ui text-xs font-medium uppercase tracking-wider text-muted-foreground">
										{zh ? "笔记与外部文件（按需索引，不撑爆上下文）" : "Notes & External Files (on-demand indexed)"}
									</h2>
									<span className="font-mono text-[10px] tabular-nums text-muted-foreground/80">
										({buckets.notes.length + buckets.external.length})
									</span>
								</div>
							</div>
							{renderCardColumns([...buckets.notes, ...buckets.external])}
						</section>
					)}
				</div>
			</OverlayScrollArea>

			{/* Collapsed Slim Master Bar — clickable to unfold without losing draft */}
			{showMasterCollapsed && (
				<motion.div
					initial={reducedMotion ? false : { opacity: 0, y: 6 }}
					animate={{ opacity: 1, y: 0 }}
					transition={barTransition}
					className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center bg-gradient-to-t from-background via-background/95 to-transparent px-4 pb-3 pt-4"
				>
					<button
						type="button"
						data-testid="organize-master-bar"
						onClick={handleExpandMaster}
						className="pointer-events-auto flex w-full max-w-3xl cursor-pointer items-center gap-2.5 rounded-sm border border-border bg-card px-3.5 py-2 text-left text-xs shadow-sm transition-colors hover:border-primary/60 hover:bg-card"
					>
						<ChevronUpIcon className="size-3.5 shrink-0 text-muted-foreground" />
						<span className="shrink-0 font-ui font-medium text-foreground">
							{zh ? "整理台" : "Organize"}
						</span>
						<span className="shrink-0 rounded-[2px] border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
							{selectedMaterials.length}
						</span>
						<span className="min-w-0 flex-1 truncate font-ui text-muted-foreground">
							{formatCollapsedMasterSummary(masterInput, selectedMaterials.length, zh)}
						</span>
						<span className="shrink-0 font-ui text-[11px] font-medium text-primary">
							{zh ? "展开" : "Expand"}
						</span>
					</button>
				</motion.div>
			)}

			{/* Home Master Dialog Box — kept mounted via plain `hidden` wrapper so draft/cursor/undo survive collapse and side-ask */}
			<div
				hidden={!showMasterExpanded}
				className={cn(
					"pointer-events-none absolute inset-x-0 bottom-0 z-20 justify-center bg-gradient-to-t from-background via-background/95 to-transparent px-4 pb-4 pt-6",
					showMasterExpanded ? "flex" : "hidden",
				)}
			>
				<motion.div
					ref={masterDialogRef}
					layoutId={showMasterExpanded ? "organize-dialog-shell" : undefined}
					transition={dialogTransition}
					data-testid="organize-master-dialog"
					onKeyDown={(e) => {
						if (e.nativeEvent.isComposing) return;
						if (
							primaryDictation &&
							actionForBinding(eventBinding(e.nativeEvent)) === "toggle-dictation"
						) {
							if (!isInteractionScopeEligible(e.currentTarget, controller)) return;
							e.preventDefault();
							e.stopPropagation();
							if (!primaryDictation.blocked && !compacting) primaryDictation.toggle();
						}
					}}
					className="pointer-events-auto flex w-full max-w-3xl flex-col gap-2"
				>
					{/* Header row: staged count + collapse button (1 button) */}
					<div className="flex items-center justify-between gap-2 px-0.5">
						<span className="font-ui text-[11px] tabular-nums text-muted-foreground">
							{zh
								? `整理指令 · 已收 ${selectedMaterials.length} 份`
								: `Organize brief · ${selectedMaterials.length} staged`}
						</span>
						<button
							type="button"
							data-testid="organize-master-collapse"
							onClick={handleCollapseMaster}
							aria-label={zh ? "收起整理台" : "Collapse organize dock"}
							className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 py-0.5 font-ui text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							<span className="whitespace-nowrap">{zh ? "收起" : "Collapse"}</span>
							<ChevronDownIcon className="size-3" />
						</button>
					</div>

					{/* Staged materials chip tray (strictly <= 3 buttons) */}
					<div data-testid="organize-staged-chips" className="flex min-h-8 flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-card px-2 py-1.5">
						{selectedMaterials.length === 0 ? (
							<span className="font-ui text-[11px] text-muted-foreground/70">
								{zh ? "点选上方材料；下面写「怎么整理」，提问请用主输入框" : "Pick cards above; describe HOW to organize here — ask questions in the main composer"}
							</span>
						) : (
							<>
								{visibleChips.map((m) => (
									<button
										key={m.id}
										type="button"
										onClick={() => onToggleSelect(m.id)}
										title={zh ? "点击移出整理台" : "Remove from stage"}
										className="flex cursor-pointer items-center gap-1 rounded-sm border border-border/80 bg-background px-1.5 py-0.5 font-ui text-[11px] text-foreground transition-colors hover:border-destructive/60"
									>
										<span className="max-w-[140px] truncate">{m.title}</span>
										<XIcon className="size-2.5 text-muted-foreground" />
									</button>
								))}
								{hiddenChipCount > 0 && (
									<>
										<span className="rounded-sm border border-border/60 bg-background/60 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
											+{hiddenChipCount}
										</span>
										<button
											type="button"
											data-testid="organize-clear-staged-btn"
											onClick={() => {
												if (onClearSelected) {
													onClearSelected();
												} else {
													for (const m of selectedMaterials) onToggleSelect(m.id);
												}
											}}
											className="cursor-pointer rounded-sm px-1.5 py-0.5 font-ui text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
										>
											{zh ? "清空" : "Clear"}
										</button>
									</>
								)}
							</>
						)}
					</div>

					{/* Master prompt + Dictation + Primary Action (<= 2 buttons in action row) */}
					<div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-card px-2 py-1.5">
						<textarea
							ref={masterTextareaRef}
							data-testid="organize-master-input"
							value={masterInput}
							onChange={(e) => updateMasterInput(e.target.value)}
							onKeyDown={(e) => {
								if (e.nativeEvent.isComposing) return;
								if (e.key === "Escape") {
									if (!isInteractionScopeEligible(e.currentTarget, controller)) return;
									if (primaryDictation?.active || isDictationActive()) {
										controller?.claimEscape(e);
										e.preventDefault();
										e.stopPropagation();
										primaryDictation?.cancel();
									}
									return;
								}
								if (
									e.key === "Enter" &&
									(!e.shiftKey || e.metaKey || e.ctrlKey)
								) {
									e.preventDefault();
									void submitMaster();
								}
							}}
							rows={2}
							placeholder={
								zh
									? "怎么整理？（例：做成概念对比表，标出易混边界）"
									: "How should I organize? (e.g. a comparison table with the tricky boundaries)"
							}
							className="field-sizing-content lh-input max-h-40 min-h-[36px] w-full resize-none border-0 bg-transparent px-1 py-1 text-foreground outline-none placeholder:text-muted-foreground/60"
						/>
						<div className="flex items-center gap-2">
							<div className="min-w-0 flex-1">
							{primaryDictation ? (
								<OrganizeDictationBar
									dictation={primaryDictation}
									disabled={compacting}
								/>
							) : (
								<span className="font-ui text-[10px] text-muted-foreground/60">
									{zh ? "↵ 发起 · ⇧↵ 换行" : "↵ start · ⇧↵ newline"}
								</span>
							)}
							</div>
							{onToggleDemoMode ? (
								<button
									type="button"
									data-testid="organize-demo-toggle"
									aria-pressed={Boolean(demoMode)}
									title={zh ? "演示：不调用模型，用占位老师稿走完后两阶段" : "Demo: skip the model and walk the later stages with a placeholder draft"}
									onClick={onToggleDemoMode}
									className={cn(
										"mr-1 cursor-pointer rounded-sm border px-2 py-0.5 font-ui text-[10px] transition-colors",
										demoMode
											? "border-primary/60 bg-primary/10 text-primary"
											: "border-border/70 text-muted-foreground hover:border-border hover:text-foreground",
									)}
								>
									{zh ? "演示" : "Demo"}
								</button>
							) : null}
							<button
								type="button"
								data-testid="organize-start-btn"
								aria-label={
									masterAction === "stop"
										? zh
											? "停止生成"
											: "Stop"
										: zh
											? "发起整理"
											: "Start Organize"
								}
								disabled={compacting || masterAction === "none"}
								onClick={() => void submitMaster()}
								className={cn(
									"flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-2.5 font-ui text-[11px] font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-40",
									masterAction === "stop"
										? "border border-border bg-secondary text-foreground hover:bg-accent"
										: "bg-primary text-primary-foreground",
								)}
							>
								{masterAction === "stop" ? (
									<>
										<SquareIcon className="size-3.5" />
										{zh ? "停止" : "Stop"}
									</>
								) : (
									<>
										<SparklesIcon className="size-3.5" />
										{zh ? "发起整理" : "Start Organize"}
									</>
								)}
							</button>
						</div>
					</div>
				</motion.div>
			</div>
		</div>
	);
}
