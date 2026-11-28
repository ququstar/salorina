"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { LayersIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import {
	formatReviewDeckSubmission,
	type ActiveReviewDeck,
	type ReviewCardResult,
	type ReviewRating,
} from "@/lib/review-deck-state";
import { useLocale } from "@/lib/i18n/locale-context";
import { MICRO_TRANSITION, STUDY_SPRING } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";

export interface CornerCard {
	id: string;
	front: string;
	back: string;
	source: "deck" | "queue";
}

export interface CornerDeckProps {
	activeDeck: ActiveReviewDeck | null;
	queueCards: readonly CornerCard[];
	onSubmitDeck?: (formattedMessage: string) => void;
}

/**
 * Quiet bottom-right flashcard stack for Review mode (never hijacks the whole
 * screen). New cards settle with a tiny y:-3→0 motion; flipping uses a crisp
 * 0.2s vertical slip (no 3D rotateY).
 */
export function CornerDeck({ activeDeck, queueCards, onSubmitDeck }: CornerDeckProps) {
	const { t } = useLocale();
	const reducedMotion = useReducedMotion();
	const controller = useOptionalInteractionLayers();
	const layerId = useId();

	const deckCards: CornerCard[] = (activeDeck?.input.cards ?? []).map((c, idx) => ({
		id: c.id || `deck:${activeDeck?.toolCallId ?? "x"}:${idx}`,
		front: c.front,
		back: c.back,
		source: "deck",
	}));
	const cards = deckCards.length > 0 ? deckCards : [...queueCards];

	const [open, setOpen] = useState(false);
	const [index, setIndex] = useState(0);
	const [flipped, setFlipped] = useState(false);
	const [results, setResults] = useState<ReviewCardResult[]>([]);
	const [bumpKey, setBumpKey] = useState(0);
	const prevCountRef = useRef(cards.length);
	const popoverRef = useRef<HTMLDivElement | null>(null);
	const triggerRef = useRef<HTMLButtonElement | null>(null);

	useEffect(() => {
		if (cards.length > prevCountRef.current) {
			setBumpKey((k) => k + 1);
		}
		prevCountRef.current = cards.length;
		setIndex((i) => (cards.length === 0 ? 0 : Math.min(i, cards.length - 1)));
	}, [cards.length]);

	const current = cards[index] ?? null;

	const gradeCurrent = useCallback(
		(rating: ReviewRating) => {
			if (!current) return;
			const nextResults: ReviewCardResult[] = [
				...results.filter((r) => r.id !== current.id),
				{ id: current.id, front: current.front, back: current.back, rating, ms: 0 },
			];
			setResults(nextResults);
			setFlipped(false);

			if (index + 1 < cards.length) {
				setIndex(index + 1);
				return;
			}
			// Finished a live deck from the teacher → submit compact summary back
			if (activeDeck && deckCards.length > 0 && onSubmitDeck) {
				onSubmitDeck(
					formatReviewDeckSubmission({
						toolCallId: activeDeck.toolCallId,
						title: activeDeck.input.title,
						results: nextResults,
					}),
				);
				setResults([]);
				setIndex(0);
				setOpen(false);
				return;
			}
			setIndex(0);
		},
		[current, results, index, cards.length, activeDeck, deckCards.length, onSubmitDeck],
	);

	// Register open CornerDeck popover as an InteractionLayer popup so Esc closes
	// it without firing global turn-abort and modals above it block key leakage.
	useLayoutEffect(() => {
		if (!controller || !open) return;
		return controller.register({
			id: layerId,
			kind: "popup",
			rootRef: popoverRef,
			anchorRef: triggerRef,
			onClose: (reason) => {
				if (reason !== "escape") return "blocked";
				setOpen(false);
				return "closed";
			},
		});
	}, [controller, layerId, open]);

	// Keyboard shortcuts while the corner card is expanded (aligned with ReviewDock:
	// Space/Enter flips when unflipped; 1=solid, 2=fuzzy, 3=forgot when flipped).
	useEffect(() => {
		if (!open) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.defaultPrevented) return;
			if (e.key === "Escape") {
				if (!controller) {
					if (!isInteractionScopeEligible(popoverRef.current, null)) return;
					e.preventDefault();
					e.stopPropagation();
					setOpen(false);
				}
				return;
			}
			if (!isInteractionScopeEligible(popoverRef.current, controller)) return;
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const target = e.target as HTMLElement | null;
			if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
				return;
			}
			if (cards.length === 0) return;
			if (!flipped && (e.key === " " || e.key === "Enter")) {
				e.preventDefault();
				setFlipped(true);
				return;
			}
			if (!flipped) return;
			if (e.key === "1") {
				e.preventDefault();
				gradeCurrent("solid");
			} else if (e.key === "2") {
				e.preventDefault();
				gradeCurrent("fuzzy");
			} else if (e.key === "3") {
				e.preventDefault();
				gradeCurrent("forgot");
			}
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open, flipped, cards.length, controller, gradeCurrent]);

	return (
		<div className="pointer-events-none absolute bottom-4 right-4 z-30 flex flex-col items-end">
			<AnimatePresence initial={false}>
				{open ? (
					<motion.div
						ref={popoverRef}
						data-testid="review-corner-deck-popover"
						initial={reducedMotion ? false : { opacity: 0, y: 6 }}
						animate={{ opacity: 1, y: 0 }}
						exit={reducedMotion ? undefined : { opacity: 0, y: 4 }}
						transition={reducedMotion ? { duration: 0 } : MICRO_TRANSITION}
						className="pointer-events-auto mb-2 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-[4px] border border-border bg-popover p-3.5 text-popover-foreground shadow-sm"
					>
					<div className="flex items-center justify-between border-b border-border/70 pb-2 text-xs">
						<span className="font-mono uppercase tracking-widest text-muted-foreground">
							{t("reviewDesk.deck.label")}
							{cards.length > 0 ? ` · ${index + 1}/${cards.length}` : ""}
						</span>
						<button
							type="button"
							aria-label={t("reviewDesk.deck.close")}
							onClick={() => setOpen(false)}
							className="cursor-pointer rounded-[2px] p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
						>
							<XIcon className="size-3.5" />
						</button>
					</div>

					{!current ? (
						<p className="py-4 text-center text-xs text-muted-foreground">{t("reviewDesk.deck.empty")}</p>
					) : (
						<>
							<motion.div
								key={`${current.id}-${flipped ? "back" : "front"}`}
								initial={reducedMotion ? false : { opacity: 0, y: 6 }}
								animate={{ opacity: 1, y: 0 }}
								transition={reducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
								className="min-h-[96px] rounded-[3px] border border-border/70 bg-background p-3 text-xs leading-relaxed"
							>
								<ToolContentResponse>{flipped ? current.back : current.front}</ToolContentResponse>
							</motion.div>

							<div className="flex items-center justify-between gap-2">
								{!flipped ? (
									<button
										type="button"
										data-testid="corner-deck-flip"
										onClick={() => setFlipped(true)}
										className="w-full cursor-pointer rounded-[3px] border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
									>
										{t("reviewDesk.deck.flip")} (Space)
									</button>
								) : (
									<div className="grid w-full grid-cols-3 gap-1.5">
										{(
											[
												["solid", "1", t("reviewDesk.deck.solid")],
												["fuzzy", "2", t("reviewDesk.deck.fuzzy")],
												["forgot", "3", t("reviewDesk.deck.forgot")],
											] as const
										).map(([rating, keyNum, label]) => (
											<button
												key={rating}
												type="button"
												data-testid={`corner-deck-rate-${rating}`}
												onClick={() => gradeCurrent(rating)}
												className={cn(
													"cursor-pointer rounded-[3px] border border-border bg-background px-2 py-1 text-xs text-foreground transition-colors hover:bg-accent",
												)}
											>
												<span className="mr-1 font-mono text-[10px] text-muted-foreground">{keyNum}</span>
												{label}
											</button>
										))}
									</div>
								)}
							</div>
						</>
					)}
					</motion.div>
				) : null}
			</AnimatePresence>

			<motion.button
				ref={triggerRef}
				key={bumpKey}
				type="button"
				data-testid="review-corner-deck-trigger"
				initial={bumpKey > 0 && !reducedMotion ? { y: -3 } : false}
				animate={{ y: 0 }}
				transition={reducedMotion ? { duration: 0 } : STUDY_SPRING}
				onClick={() => setOpen((v) => !v)}
				className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-[3px] border border-border bg-card px-2.5 py-1.5 text-xs text-foreground shadow-sm transition-colors hover:border-foreground/60 hover:bg-accent"
			>
				<LayersIcon className="size-3.5 text-muted-foreground" />
				<span>{t("reviewDesk.deck.label")}</span>
				<span className="font-mono text-[11px] text-muted-foreground">{cards.length}</span>
			</motion.button>
		</div>
	);
}
