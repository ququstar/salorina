"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { joinDictation, useDictationTarget } from "@/components/dictation";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import { PathInput } from "@/components/path-input";
import { ToolContentResponse } from "@/components/ai-elements/message";
import { StatusBadge } from "@/components/ui/status-badge";
import type { ViewReaderRef } from "@/components/session-view-readers";
import {
	formatReviewDeckSubmission,
	type ReviewCardResult,
	type ReviewDeckInput,
	type ReviewDeckSubmission,
	type ReviewRating,
} from "@/lib/review-deck-state";
import { useLocale } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

export interface ReviewDockProps {
	viewReader?: ViewReaderRef<string>;
	workingRef?: { current: string };
	callId: string;
	input: ReviewDeckInput;
	expanded: boolean;
	onExpand: () => void;
	onSubmitSummary: (formattedMessage: string) => void;
	onEscape?: () => void;
	compactionRunning?: boolean;
}

/**
 * In-place spaced-review flashcard dock modeled on Quantum Country's
 * Mnemonic Medium + LearnHarness native DockOverlay grammar:
 * - Zero-scroll, fixed-position bottom action bar: Space flips in place;
 *   1 / 2 / 3 grades solid / fuzzy / forgot and advances immediately with
 *   zero LLM round-trip per card.
 * - True DOM persistence (`hidden={!expanded}`), dictation target, and
 *   `workingRef` sync for side-thread awareness.
 * - Submits one compact structured summary once the whole deck finishes.
 */
export function ReviewDock({
	viewReader,
	workingRef,
	callId,
	input,
	expanded,
	onExpand,
	onSubmitSummary,
	onEscape,
	compactionRunning = false,
}: ReviewDockProps) {
	const { t } = useLocale();
	const controller = useOptionalInteractionLayers();
	const rootRef = useRef<HTMLDivElement>(null);

	const [index, setIndex] = useState(0);
	const [revealed, setRevealed] = useState(false);
	const [note, setNote] = useState("");
	const [results, setResults] = useState<ReviewCardResult[]>([]);
	const cardStartedAtRef = useRef<number>(Date.now());
	const noteRef = useRef(note);
	noteRef.current = note;

	const card = input.cards[index];
	const total = input.cards.length;

	useLayoutEffect(() => {
		if (!workingRef) return;
		workingRef.current = card
			? `[${index + 1}/${total}] ${card.front}${note ? `\n${note}` : ""}`
			: "";
	}, [workingRef, card, index, total, note]);

	useLayoutEffect(() => {
		if (!viewReader) return;
		const read = () => noteRef.current;
		viewReader.current = read;
		return () => {
			if (viewReader.current === read) viewReader.current = null;
		};
	}, [viewReader]);

	useDictationTarget(
		useCallback((spoken: string) => {
			const next = joinDictation(noteRef.current, spoken);
			noteRef.current = next;
			setNote(next);
		}, []),
		expanded && !revealed,
	);

	const gradeCurrent = useCallback(
		(rating: ReviewRating) => {
			if (!card || compactionRunning) return;
			const ms = Math.max(100, Date.now() - cardStartedAtRef.current);
			const trimmedNote = noteRef.current.trim();
			const entry: ReviewCardResult = {
				id: card.id,
				front: card.front,
				back: card.back,
				...(card.mistakeHint ? { mistakeHint: card.mistakeHint } : {}),
				rating,
				ms,
				...(trimmedNote ? { note: trimmedNote } : {}),
			};
			const nextResults = [...results, entry];
			noteRef.current = "";
			setNote("");
			if (index + 1 >= total) {
				setResults(nextResults);
				onSubmitSummary(
					formatReviewDeckSubmission({
						toolCallId: callId,
						title: input.title,
						results: nextResults,
					}),
				);
			} else {
				setResults(nextResults);
				setIndex(index + 1);
				setRevealed(false);
				cardStartedAtRef.current = Date.now();
			}
		},
		[card, compactionRunning, results, index, total, onSubmitSummary, callId, input.title],
	);

	// Zero-hunt global keyboard shortcuts while expanded and not typing in the note box.
	useEffect(() => {
		if (!expanded) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (!isInteractionScopeEligible(rootRef.current, controller)) return;
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const target = e.target as HTMLElement | null;
			const typing =
				target?.tagName === "TEXTAREA" ||
				target?.tagName === "INPUT" ||
				target?.isContentEditable;
			if (typing) return;

			if (!revealed && (e.key === " " || e.key === "Enter")) {
				e.preventDefault();
				setRevealed(true);
				return;
			}
			if (revealed) {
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
			}
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [expanded, revealed, controller, gradeCurrent]);

	if (!card) return null;

	const bar = (
		<button
			type="button"
			data-testid="review-dock-bar"
			onClick={onExpand}
			className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
		>
			<ChevronRightIcon className="size-4 shrink-0 rotate-90" />
			<span className="font-medium">{t("review.barLabel")}</span>
			<span className="min-w-0 flex-1 truncate">{input.title}</span>
			<span className="shrink-0 font-mono text-xs tabular-nums">
				{index + 1}/{total}
			</span>
		</button>
	);

	return (
		<div ref={rootRef} data-testid="review-dock" data-call={callId}>
			{!expanded && bar}
			<div hidden={!expanded}>
				{/* 1px hairline deck progress rail */}
				<div className="h-px w-full bg-border/40" aria-hidden>
					<div
						className="h-full bg-foreground/45 transition-[width] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
						style={{ width: `${Math.round(((index + (revealed ? 0.5 : 0)) / total) * 100)}%` }}
					/>
				</div>
				<div
					key={card.id}
					data-dock-scroll-area=""
					className="lh-panel-enter max-h-[var(--dock-max-h,42vh)] overflow-y-auto px-4 pt-3 pb-2"
				>
					<div className="mb-1.5 flex items-center justify-between gap-2">
						<span className="lh-label-zh-auto text-xs font-medium uppercase tracking-wide text-muted-foreground">
							{t("review.title")} · {input.title}
						</span>
						<span className="font-mono text-xs tabular-nums text-muted-foreground" data-testid="review-progress">
							{index + 1} / {total}
						</span>
					</div>

					<div className="lh-prose text-[15px] text-foreground" data-testid="review-card-front">
						<ToolContentResponse>{card.front}</ToolContentResponse>
					</div>

					{revealed && (
						<div
							data-testid="review-card-back"
							className="lh-card-enter mt-3 border-t border-border/60 pt-2.5"
						>
							<div className="lh-label-zh-auto mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
								{t("review.answerLabel")}
							</div>
							<div className="lh-prose text-[15px] text-foreground">
								<ToolContentResponse>{card.back}</ToolContentResponse>
							</div>
							{card.mistakeHint && (
								<p className="mt-2 text-xs text-muted-foreground" data-testid="review-mistake-hint">
									{t("review.mistakeHintPrefix")}
									{card.mistakeHint}
								</p>
							)}
						</div>
					)}
				</div>

				{/* Optional quick recall scratchpad — stays quiet & single-box */}
				{!revealed && (
					<div className="mx-1.5 mb-1.5 rounded-[10px] border border-border/70 bg-background/60 transition-colors focus-within:border-primary/50">
						<PathInput
							value={note}
							onValueChange={(value) => {
								noteRef.current = value;
								setNote(value);
							}}
							onKeyDown={(e) => {
								if (!isInteractionScopeEligible(e.currentTarget, controller)) return;
								if (e.key === "Escape" && onEscape) {
									controller?.claimEscape(e);
									e.preventDefault();
									e.stopPropagation();
									onEscape();
									return;
								}
								if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
									e.preventDefault();
									setRevealed(true);
								}
							}}
							placeholder={t("review.notePlaceholder")}
							className="lh-input min-h-10 w-full resize-none border-0 bg-transparent px-2.5 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
						/>
					</div>
				)}

				{/* Fixed-position action bar: zero eye/pointer hunting across cards */}
				<div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2">
					{!revealed ? (
						<>
							<span className="font-ui text-xs text-muted-foreground">{t("review.flipHint")}</span>
							<Button
								type="button"
								size="sm"
								data-testid="review-flip"
								onClick={() => setRevealed(true)}
								className="ml-auto h-8 rounded-[6px] px-3.5 text-xs font-medium"
							>
								{t("review.flip")}
							</Button>
						</>
					) : (
						<div className="flex w-full items-center gap-1.5" data-testid="review-grade-bar">
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={compactionRunning}
								data-testid="review-rate-solid"
								onClick={() => gradeCurrent("solid")}
								className="h-8 flex-1 rounded-[6px] text-xs font-medium"
							>
								<span className="mr-1 font-mono text-[11px] text-muted-foreground">1</span>
								{t("review.rate.solid")}
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={compactionRunning}
								data-testid="review-rate-fuzzy"
								onClick={() => gradeCurrent("fuzzy")}
								className="h-8 flex-1 rounded-[6px] text-xs font-medium"
							>
								<span className="mr-1 font-mono text-[11px] text-muted-foreground">2</span>
								{t("review.rate.fuzzy")}
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={compactionRunning}
								data-testid="review-rate-forgot"
								onClick={() => gradeCurrent("forgot")}
								className="h-8 flex-1 rounded-[6px] text-xs font-medium"
							>
								<span className="mr-1 font-mono text-[11px] text-muted-foreground">3</span>
								{t("review.rate.forgot")}
							</Button>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

const RATING_COLOR: Record<ReviewRating, string> = {
	solid: "var(--lh-success)",
	fuzzy: "var(--lh-warning)",
	forgot: "var(--lh-error)",
};

/**
 * Quiet persisted transcript record for a completed ReviewDock deck —
 * mirrors AnsweredCard / ConcludeCard geometry (rounded-xl border bg-card p-4)
 * so 5 flashcards condense into one scannable summary instead of spamming chat.
 */
export function ReviewSummaryCard({ submission }: { submission: ReviewDeckSubmission }) {
	const { t } = useLocale();
	const [openId, setOpenId] = useState<string | null>(null);
	const solid = submission.results.filter((r) => r.rating === "solid").length;
	const fuzzy = submission.results.filter((r) => r.rating === "fuzzy").length;
	const forgot = submission.results.filter((r) => r.rating === "forgot").length;

	return (
		<div data-testid="review-summary-card" className="lh-card-enter my-2 rounded-xl border bg-card p-4">
			<div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
				<span className="lh-label-zh-auto uppercase tracking-wide">{t("review.summaryLabel")}</span>
				<span className="text-foreground">{submission.title}</span>
				<span className="ml-auto flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
					{solid > 0 && <StatusBadge text={`${solid} ${t("review.rate.solid")}`} color={RATING_COLOR.solid} />}
					{fuzzy > 0 && <StatusBadge text={`${fuzzy} ${t("review.rate.fuzzy")}`} color={RATING_COLOR.fuzzy} />}
					{forgot > 0 && <StatusBadge text={`${forgot} ${t("review.rate.forgot")}`} color={RATING_COLOR.forgot} />}
				</span>
			</div>
			<ul className="flex flex-col divide-y divide-border/40 text-sm">
				{submission.results.map((item) => {
					const expanded = openId === item.id;
					return (
						<li key={item.id} className="py-1.5 first:pt-0 last:pb-0">
							<button
								type="button"
								onClick={() => setOpenId(expanded ? null : item.id)}
								className="flex w-full cursor-pointer items-center gap-2 text-left text-foreground/90 hover:text-foreground"
							>
								<span
									className="inline-block size-1.5 shrink-0 rounded-full"
									style={{ backgroundColor: RATING_COLOR[item.rating] }}
									aria-hidden
								/>
								<span className="min-w-0 flex-1 truncate">{item.front}</span>
								<span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
									{(item.ms / 1000).toFixed(1)}s
								</span>
								<ChevronDownIcon
									className={cn(
										"size-3.5 shrink-0 text-muted-foreground transition-transform",
										expanded && "rotate-180",
									)}
								/>
							</button>
							{expanded && (
								<div className="lh-card-enter mt-1.5 pl-3.5 text-xs text-muted-foreground">
									<div className="text-foreground/80">{item.back}</div>
									{item.mistakeHint && (
										<div className="mt-1">
											{t("review.mistakeHintPrefix")}
											{item.mistakeHint}
										</div>
									)}
									{item.note && (
										<div className="mt-1 italic text-foreground/60">
											{t("review.yourNotePrefix")}
											{item.note}
										</div>
									)}
								</div>
							)}
						</li>
					);
				})}
			</ul>
		</div>
	);
}
