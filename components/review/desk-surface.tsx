"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileImageIcon, FileTextIcon, UploadIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { MessageResponse } from "@/components/ai-elements/message";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import { REVIEW_DRAG_MIME } from "@/components/review/branch-waterfall";
import {
	splitDeskBlocks,
	type AnchoredPrompt,
	type DeskMaterial,
	type ReviewMaterialLeaf,
} from "@/lib/review-workbench";
import { useLocale } from "@/lib/i18n/locale-context";
import { MICRO_TRANSITION } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface DeskSurfaceProps {
	materials: readonly DeskMaterial[];
	activeMaterialId: string | null;
	quickPicks: readonly ReviewMaterialLeaf[];
	onSelectMaterial: (id: string) => void;
	onCloseMaterial: (id: string) => void;
	onOpenLeaf: (leaf: ReviewMaterialLeaf) => void;
	onDropLeafId: (leafId: string) => void;
	onDropExternalFiles: (files: FileList | File[]) => void;
	onPointAsk: (anchor: AnchoredPrompt) => void;
	onPickExternalFiles: () => void;
}

/**
 * Primary review desk canvas (68% width):
 * - Empty state: spreads recent course materials + external draft drop zone.
 * - Reading state: renders open materials with click/selection point-to-ask
 *   ("问问" | "讲讲") and jump-back highlight from the TutorMargin.
 */
export function DeskSurface({
	materials,
	activeMaterialId,
	quickPicks,
	onSelectMaterial,
	onCloseMaterial,
	onOpenLeaf,
	onDropLeafId,
	onDropExternalFiles,
	onPointAsk,
	onPickExternalFiles,
}: DeskSurfaceProps) {
	const { t } = useLocale();
	const reducedMotion = useReducedMotion();
	const controller = useOptionalInteractionLayers();
	const sectionRef = useRef<HTMLElement>(null);
	const [dragOver, setDragOver] = useState(false);
	const [pointedBlock, setPointedBlock] = useState<{
		materialId: string;
		blockIndex: number;
		excerpt: string;
	} | null>(null);
	const blockRefs = useRef<Map<string, HTMLElement>>(new Map());
	const quickGridRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!pointedBlock) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			if (!isInteractionScopeEligible(sectionRef.current, controller)) return;
			controller?.claimEscape(e);
			e.preventDefault();
			e.stopPropagation();
			setPointedBlock(null);
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [pointedBlock, controller]);

	const activeMaterial = useMemo(
		() => materials.find((m) => m.id === activeMaterialId) ?? materials[0] ?? null,
		[materials, activeMaterialId],
	);

	const blocks = useMemo(
		() => (activeMaterial && !activeMaterial.imageDataUrl ? splitDeskBlocks(activeMaterial.content) : []),
		[activeMaterial],
	);

	// Staggered WAAPI entry for empty-desk material cards (house timing <= 0.42s)
	useEffect(() => {
		if (activeMaterial || !quickGridRef.current) return;
		if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
			return;
		}
		const cards = Array.from(quickGridRef.current.querySelectorAll<HTMLElement>("[data-quick-card]"));
		cards.forEach((card, i) => {
			card.animate?.(
				[
					{ opacity: 0, transform: "translateY(4px)" },
					{ opacity: 1, transform: "translateY(0)" },
				],
				{
					duration: 260,
					delay: Math.min(i * 55, 165),
					easing: "cubic-bezier(0.22, 1, 0.36, 1)",
					fill: "backwards",
				},
			);
		});
	}, [activeMaterial, quickPicks.length]);

	// Scroll to anchor when TutorMargin requests jump-back
	useEffect(() => {
		if (!activeMaterial || activeMaterial.activeBlockIndex === undefined || activeMaterial.activeBlockIndex === null) {
			return;
		}
		const key = `${activeMaterial.id}:${activeMaterial.activeBlockIndex}`;
		const el = blockRefs.current.get(key);
		if (el) {
			el.scrollIntoView({ behavior: "smooth", block: "center" });
		}
	}, [activeMaterial?.id, activeMaterial?.activeBlockIndex]);

	const triggerPointAction = (mode: "ask" | "explain") => {
		if (!activeMaterial) return;
		if (activeMaterial.imageDataUrl) {
			onPointAsk({
				mode,
				materialId: activeMaterial.id,
				materialTitle: activeMaterial.title,
				excerpt: `[Image: ${activeMaterial.title}]`,
				blockIndex: 0,
			});
			return;
		}
		if (!pointedBlock) return;
		onPointAsk({
			mode,
			materialId: activeMaterial.id,
			materialTitle: activeMaterial.title,
			excerpt: pointedBlock.excerpt,
			blockIndex: pointedBlock.blockIndex,
		});
		setPointedBlock(null);
	};

	return (
		<section
			ref={sectionRef}
			data-testid="review-desk-surface"
			onDragOver={(e) => {
				e.preventDefault();
				e.dataTransfer.dropEffect = "copy";
				if (!dragOver) setDragOver(true);
			}}
			onDragLeave={(e) => {
				if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
				setDragOver(false);
			}}
			onDrop={(e) => {
				e.preventDefault();
				setDragOver(false);
				const leafId = e.dataTransfer.getData(REVIEW_DRAG_MIME);
				if (leafId) {
					onDropLeafId(leafId);
					return;
				}
				if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
					onDropExternalFiles(e.dataTransfer.files);
				}
			}}
			className={cn(
				"relative flex min-h-0 min-w-0 flex-1 flex-col bg-background transition-colors",
				dragOver && "ring-1 ring-inset ring-foreground/60",
			)}
		>
			{dragOver ? (
				<div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-[4px] border border-dashed border-foreground/60 bg-background/85 text-xs font-medium text-foreground">
					{t("reviewDesk.desk.dropHere")}
				</div>
			) : null}

			{!activeMaterial ? (
				<OverlayScrollArea thumbClassName="rounded-[2px]" className="flex-1 px-6 py-6">
					<div className="mx-auto flex max-w-2xl flex-col gap-5">
						<div className="space-y-1">
							<h2 className="text-base font-medium text-foreground">{t("reviewDesk.desk.emptyTitle")}</h2>
							<p className="text-xs leading-relaxed text-muted-foreground">{t("reviewDesk.desk.emptyDesc")}</p>
						</div>

						{quickPicks.length > 0 ? (
							<div ref={quickGridRef} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
								{quickPicks.slice(0, 6).map((leaf) => (
									<button
										key={leaf.id}
										type="button"
										data-quick-card=""
										data-testid="review-quick-pick"
										onClick={() => onOpenLeaf(leaf)}
										className="flex cursor-pointer flex-col gap-1 rounded-[4px] border border-border bg-card p-3 text-left transition-colors hover:border-foreground/50 hover:bg-accent/40"
									>
										<div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
											{leaf.imageDataUrl ? (
												<FileImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
											) : (
												<FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
											)}
											<span className="truncate">{leaf.title}</span>
										</div>
										<span className="font-mono text-[10px] text-muted-foreground">{leaf.subtitle}</span>
										<p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
											{leaf.preview}
										</p>
									</button>
								))}
							</div>
						) : null}

						<button
							type="button"
							data-testid="review-desk-dropzone"
							onClick={onPickExternalFiles}
							className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[4px] border border-dashed border-border px-4 py-8 text-xs text-muted-foreground transition-colors hover:border-foreground/50 hover:text-foreground"
						>
							<UploadIcon className="size-4 opacity-70" />
							<span>{t("reviewDesk.desk.addExternal")}</span>
						</button>
					</div>
				</OverlayScrollArea>
			) : (
				<>
					{/* Minimal open-material strip (only when >= 1 material is spread on the desk) */}
					<div className="flex items-center gap-1 border-b border-border/70 bg-card/40 px-3 py-1.5">
						<div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
							{materials.map((mat) => {
								const selected = mat.id === activeMaterial.id;
								return (
									<div
										key={mat.id}
										className={cn(
											"inline-flex max-w-[200px] shrink-0 items-center gap-1 rounded-[3px] border px-2 py-0.5 text-xs transition-colors",
											selected
												? "border-foreground/50 bg-background text-foreground"
												: "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
										)}
									>
										<button
											type="button"
											onClick={() => {
												onSelectMaterial(mat.id);
												setPointedBlock(null);
											}}
											className="min-w-0 flex-1 cursor-pointer truncate text-left"
										>
											{mat.title}
										</button>
										<button
											type="button"
											aria-label={`Close ${mat.title}`}
											onClick={() => onCloseMaterial(mat.id)}
											className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
										>
											<XIcon className="size-3" />
										</button>
									</div>
								);
							})}
						</div>
						<span className="hidden shrink-0 text-[11px] text-muted-foreground/80 xl:inline">
							{t("reviewDesk.desk.pointHint")}
						</span>
					</div>

					<OverlayScrollArea thumbClassName="rounded-[2px]" className="flex-1 px-6 py-5">
						<div className="mx-auto max-w-2xl">
							{activeMaterial.loading ? (
								<div className="py-12 text-center text-xs text-muted-foreground">Loading…</div>
							) : activeMaterial.error ? (
								<div className="rounded-[4px] border border-border bg-card p-4 text-xs text-error">
									{activeMaterial.error}
								</div>
							) : activeMaterial.imageDataUrl ? (
								<div className="flex flex-col items-center gap-3">
									{/* eslint-disable-next-line @next/next/no-img-element */}
									<img
										src={activeMaterial.imageDataUrl}
										alt={activeMaterial.title}
										className="max-h-[62vh] w-auto rounded-[4px] border border-border bg-card object-contain"
									/>
									<div
										data-testid="point-to-ask-bar"
										className="inline-flex items-center gap-1 rounded-[2px] border border-border bg-popover p-1 shadow-sm"
									>
										<button
											type="button"
											data-testid="point-ask-btn"
											onClick={() => triggerPointAction("ask")}
											className="cursor-pointer rounded-[2px] px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
										>
											{t("reviewDesk.desk.pointAsk")}
										</button>
										<span className="h-3 w-px bg-border" aria-hidden="true" />
										<button
											type="button"
											data-testid="point-explain-btn"
											onClick={() => triggerPointAction("explain")}
											className="cursor-pointer rounded-[2px] px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
										>
											{t("reviewDesk.desk.pointExplain")}
										</button>
									</div>
								</div>
							) : (
								<div className="flex flex-col gap-2">
									{blocks.map((block, idx) => {
										const isPointed =
											pointedBlock?.materialId === activeMaterial.id &&
											pointedBlock.blockIndex === idx;
										const isJumped = activeMaterial.activeBlockIndex === idx;
										return (
											<div
												key={`${activeMaterial.id}-${idx}`}
												ref={(node) => {
													const key = `${activeMaterial.id}:${idx}`;
													if (node) blockRefs.current.set(key, node);
													else blockRefs.current.delete(key);
												}}
												data-testid="desk-block"
												onClick={() => {
													const sel = window.getSelection()?.toString().trim();
													setPointedBlock({
														materialId: activeMaterial.id,
														blockIndex: idx,
														excerpt: sel && sel.length >= 2 ? sel : block,
													});
												}}
												className={cn(
													"relative cursor-pointer rounded-[3px] border border-transparent px-2.5 py-1.5 transition-colors duration-200",
													isPointed || isJumped
														? "border-border/80 bg-accent/45"
														: "hover:border-border/50 hover:bg-accent/20",
												)}
											>
												<AnimatePresence initial={false}>
													{isPointed ? (
														<motion.div
															data-testid="point-to-ask-bar"
															data-placement={idx === 0 ? "inside" : "above"}
															initial={reducedMotion ? false : { opacity: 0, y: 2 }}
															animate={{ opacity: 1, y: 0 }}
															exit={reducedMotion ? undefined : { opacity: 0, y: 2 }}
															transition={reducedMotion ? { duration: 0 } : MICRO_TRANSITION}
															onClick={(e) => e.stopPropagation()}
															className={cn(
																"absolute right-2 z-10 inline-flex items-center gap-0.5 rounded-[2px] border border-border bg-popover p-0.5 shadow-sm",
																idx === 0 ? "top-1.5" : "-top-8",
															)}
														>
															<button
																type="button"
																data-testid="point-ask-btn"
																onClick={() => triggerPointAction("ask")}
																className="cursor-pointer rounded-[2px] px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
															>
																{t("reviewDesk.desk.pointAsk")}
															</button>
															<span className="h-3 w-px bg-border" aria-hidden="true" />
															<button
																type="button"
																data-testid="point-explain-btn"
																onClick={() => triggerPointAction("explain")}
																className="cursor-pointer rounded-[2px] px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
															>
																{t("reviewDesk.desk.pointExplain")}
															</button>
														</motion.div>
													) : null}
												</AnimatePresence>
												<div className="text-sm [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
													<MessageResponse>{block}</MessageResponse>
												</div>
											</div>
										);
									})}
								</div>
							)}
						</div>
					</OverlayScrollArea>
				</>
			)}
		</section>
	);
}
