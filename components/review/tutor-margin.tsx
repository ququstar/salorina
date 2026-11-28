"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpIcon, CornerUpLeftIcon, PanelRightCloseIcon, PanelRightOpenIcon, SquareIcon, XIcon } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { MessageResponse } from "@/components/ai-elements/message";
import { BrailleSpinner } from "@/components/braille-spinner";
import { DictationBar, type Dictation } from "@/components/dictation";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import { actionForBinding, eventBinding } from "@/src/core";
import {
	enterReviewMarginAction,
	type AttachedContextSource,
	type ReviewWorkbenchError,
} from "@/lib/review-workbench";
import { useLocale } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

export interface ReviewMarginMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
}

export interface TutorMarginProps {
	messages: readonly ReviewMarginMessage[];
	attachedSources: readonly AttachedContextSource[];
	busy: boolean;
	compacting?: boolean;
	collapsed: boolean;
	onToggleCollapsed: () => void;
	onToggleSource: (id: string) => void;
	onSendText: (text: string) => unknown;
	onJumpToAnchor?: (materialTitle: string, blockIndex: number) => void;
	/** REV-2: abort the in-flight turn (`busy && !canSend` → Stop). */
	onStop?: () => void;
	error?: ReviewWorkbenchError | null;
	preparationError?: string | null;
	retryable?: boolean;
	onRetryFailedTurn?: () => void;
	onDismissError?: () => void;
	/** REV-1: `review-margin`-scoped dictation (native mic + RMS meter). */
	dictation?: Dictation;
	/** Draft lifted to `ReviewWorkbench` (REV-1/draft lifting); without these
	 *  props the composer owns a local draft, so the component still renders
	 *  standalone in tests. */
	draft?: string;
	onDraftChange?: (value: string) => void;
	/** Synchronous read of the live draft — a dictation flush lands before the
	 *  re-render, and a submit must never send the pre-flush text. */
	readDraft?: () => string;
}

function parseAnchorHeader(text: string): { mode: string; title: string; blockIndex: number; body: string } | null {
	const match = /^【复盘 · ([^】]+)】\n指向材料：《([^》]+)》第 (\d+) 段\n> ([^\n]+)\n?([\s\S]*)$/.exec(text.trim());
	if (match) {
		return {
			mode: match[1]!,
			title: match[2]!,
			blockIndex: Math.max(0, Number(match[3]!) - 1),
			body: (match[5] || match[4] || "").trim(),
		};
	}
	const enMatch = /^\[Review · ([^\]]+)\]\nPointed at: "([^"]+)" \(block #(\d+)\)\n> ([^\n]+)\n?([\s\S]*)$/.exec(text.trim());
	if (enMatch) {
		return {
			mode: enMatch[1]!,
			title: enMatch[2]!,
			blockIndex: Math.max(0, Number(enMatch[3]!) - 1),
			body: (enMatch[5] || enMatch[4] || "").trim(),
		};
	}
	return null;
}

/**
 * Right-hand independent question box + attached NotebookLM-style context source
 * chips + compact review transcript with jump-back anchor chips.
 */
export function TutorMargin({
	messages,
	attachedSources,
	busy,
	compacting = false,
	collapsed,
	onToggleCollapsed,
	onToggleSource,
	onSendText,
	onJumpToAnchor,
	onStop,
	error,
	preparationError,
	retryable,
	onRetryFailedTurn,
	onDismissError,
	dictation,
	draft: draftProp,
	onDraftChange,
	readDraft,
}: TutorMarginProps) {
	const { t } = useLocale();
	const controller = useOptionalInteractionLayers();
	const asideRef = useRef<HTMLElement>(null);
	// Controlled when the workbench owns the draft; locally owned otherwise so
	// the composer still works when rendered on its own.
	const [localDraft, setLocalDraft] = useState("");
	const draft = draftProp ?? localDraft;
	const draftRef = useRef(draft);
	draftRef.current = draft;
	const dictationRef = useRef(dictation);
	dictationRef.current = dictation;
	const compactingRef = useRef(compacting);
	compactingRef.current = compacting;
	const changeDraft = (value: string) => {
		draftRef.current = value;
		if (onDraftChange) onDraftChange(value);
		else setLocalDraft(value);
	};
	const reducedMotion = useReducedMotion();

	const liveDraft = readDraft?.() ?? draft;
	const canSend = !compacting && Boolean(liveDraft.trim() || dictation?.active);
	const marginAction = compacting
		? "none"
		: enterReviewMarginAction({
				busy,
				hasDraft: Boolean(liveDraft.trim()),
				dictationActive: Boolean(dictation?.active),
				hasStop: Boolean(onStop),
			});

	const submit = async () => {
		if (compacting) return;
		const currentDraft = readDraft?.() ?? draftRef.current;
		const action = enterReviewMarginAction({
			busy,
			hasDraft: Boolean(currentDraft.trim()),
			dictationActive: Boolean(dictation?.active),
			hasStop: Boolean(onStop),
		});
		if (action !== "send") return;
		// REV-1: flush the spoken tail into the draft BEFORE building the
		// payload (organize-workbench's back-to-selecting does the same).
		if (dictation?.active) {
			try {
				await dictation.finish();
			} catch {
				return; // canceled mid-flush: never send a stale draft
			}
		}
		const sent = readDraft?.() ?? draftRef.current;
		if (!sent.trim()) return;
		// R2 item 6: the host can REFUSE the interjection (chat.tsx:874-878
		// `prepareText` → `Promise.resolve(false)` for pendingRef / pluginOwnsDock
		// / activeProblem / compacting). Only clear on acceptance, or the
		// dictated tail would be swallowed silently.
		const accepted = await onSendText(sent.trim());
		if (accepted === false) return;
		changeDraft("");
	};

	// F1 (R2): while the review surface is mounted, ⌘D belongs to the margin.
	// The global manager (keyboard-shortcuts.tsx:168) listens in the BUBBLE
	// phase; claiming in the CAPTURE phase runs first and stops it, so
	// `lh:kbd-toggle-dictation` never fires — that event only toggles the
	// PRIMARY controller (dictation.tsx:122-130), i.e. the hidden main composer.
	const hasDictation = Boolean(dictation);
	useEffect(() => {
		if (!hasDictation) return;
		const claim = (event: KeyboardEvent) => {
			if (event.defaultPrevented) return;
			if (actionForBinding(eventBinding(event)) !== "toggle-dictation") return;
			// R2 invariant: while the review surface is mounted, ⌘D belongs to the
			// margin and must NEVER fall through to the primary controller. So the
			// key is swallowed FIRST, then we decide whether this scope may act: an
			// open interaction layer (corner deck, modal) makes the margin
			// ineligible, but it still swallows instead of toggling "main".
			event.preventDefault();
			event.stopPropagation();
			if (!isInteractionScopeEligible(asideRef.current, controller)) return;
			const current = dictationRef.current;
			if (!current || current.blocked || (compactingRef.current && !current.active)) return; // never fall through to "main"
			current.toggle();
		};
		window.addEventListener("keydown", claim, true);
		return () => window.removeEventListener("keydown", claim, true);
	}, [hasDictation, controller]);

	const enabledSourceCount = attachedSources.filter((source) => source.enabled).length;

	return (
		<aside
			ref={asideRef}
			data-testid="review-tutor-margin"
			data-collapsed={collapsed ? "true" : undefined}
			className={cn(
				"flex min-h-0 shrink-0 flex-col border-l border-border bg-card/35",
				!reducedMotion && "transition-[width] duration-200",
				collapsed ? "w-9" : "w-[34%] min-w-[290px] max-w-[440px]",
			)}
		>
			{collapsed ? (
				<div data-testid="review-margin-rail" className="flex flex-col items-center gap-2 px-1 py-2">
					<button
						type="button"
						data-testid="review-margin-expand"
						aria-label={t("reviewDesk.margin.expand")}
						title={t("reviewDesk.margin.expand")}
						onClick={onToggleCollapsed}
						className="flex size-7 cursor-pointer items-center justify-center rounded-[3px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					>
						<PanelRightOpenIcon className="size-4" />
					</button>
					<span data-testid="review-margin-rail-count" className="font-mono text-[10px] tabular-nums text-muted-foreground">
						{messages.length}
					</span>
					{enabledSourceCount > 0 ? (
						<span
							data-testid="review-margin-rail-sources"
							className="font-mono text-[10px] tabular-nums text-muted-foreground/70"
						>
							{enabledSourceCount}
						</span>
					) : null}
					{busy ? <BrailleSpinner className="h-3" /> : null}
				</div>
			) : null}
			<div
				data-testid="review-margin-body"
				hidden={collapsed}
				className={cn("min-h-0 flex-1 flex-col", collapsed ? "hidden" : "flex")}
			>
			<div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
				<div className="flex items-center gap-2 text-xs font-medium text-foreground">
					<span>{t("reviewDesk.margin.title")}</span>
					{busy ? <BrailleSpinner className="h-3" /> : null}
				</div>
				{/* Owner audit 2026-11-28: the same trap as organize — typing in the box turned
				    the action into 发送 and the Stop affordance vanished while a turn still
				    ran. The header keeps one, independent of what is typed. */}
				{busy && onStop ? (
					<button
						type="button"
						data-testid="review-margin-stop-header"
						aria-label={t("dictation.stop")}
						title={t("dictation.stop")}
						onClick={onStop}
						className="flex size-6 cursor-pointer items-center justify-center rounded-[3px] bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20"
					>
						<SquareIcon className="size-3" fill="currentColor" />
					</button>
				) : null}
				<button
					type="button"
					data-testid="review-margin-collapse"
					aria-label={t("reviewDesk.margin.collapse")}
					title={t("reviewDesk.margin.collapse")}
					onClick={onToggleCollapsed}
					className="flex size-6 cursor-pointer items-center justify-center rounded-[3px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				>
					<PanelRightCloseIcon className="size-3.5" />
				</button>
			</div>

			{(error || preparationError) ? (
				<div
					role="alert"
					data-testid="review-error-banner"
					className="mx-3 mt-2 flex shrink-0 items-start justify-between gap-2 rounded-[3px] border border-destructive/50 bg-destructive/10 px-2.5 py-2 text-xs text-foreground"
				>
					<div className="min-w-0 flex-1">
						<p className="font-medium text-destructive">{error?.headline ?? preparationError}</p>
						{error && preparationError ? (
							<p className="mt-0.5 text-muted-foreground">{preparationError}</p>
						) : null}
						{error?.detail ? (
							<details className="mt-1 text-muted-foreground">
								<summary className="cursor-pointer select-none hover:text-foreground">
									{t("chat.errorDetails")}
								</summary>
								<pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px]">
									{error.detail}
								</pre>
							</details>
						) : null}
					</div>
					<div className="flex shrink-0 items-center gap-1">
						{retryable && onRetryFailedTurn ? (
							<button
								type="button"
								data-testid="retry-failed-turn"
								onClick={onRetryFailedTurn}
								className="cursor-pointer rounded-[3px] border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
							>
								{t("chat.retry")}
							</button>
						) : null}
						{onDismissError ? (
							<button
								type="button"
								data-testid="review-dismiss-error"
								onClick={onDismissError}
								aria-label={t("plan.close")}
								className="cursor-pointer rounded-[3px] p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<XIcon className="size-3" />
							</button>
						) : null}
					</div>
				</div>
			) : null}

			{/* Independent always-ready question box */}
			<div className="border-b border-border/70 p-3">
				<div className="flex flex-col gap-1.5 rounded-[4px] border border-border bg-background p-2">
					<textarea
						rows={2}
						value={draft}
						data-testid="review-margin-input"
						placeholder={t("reviewDesk.margin.placeholder")}
						onChange={(e) => changeDraft(e.target.value)}
						onKeyDown={(e) => {
							// IME: the repo convention (plugin-question-keys.ts:24) —
							// some Chromium/Safari paths report keyCode 229 with
							// isComposing false. Enter commits the composition, never
							// the message.
							if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
							if (e.key === "Escape") {
								if (dictation?.active) {
									controller?.claimEscape(e);
									e.preventDefault();
									e.stopPropagation();
									dictation.cancel();
								}
								return;
							}
							if (e.key === "Enter" && (!e.shiftKey || e.metaKey || e.ctrlKey)) {
								e.preventDefault();
								void submit();
							}
						}}
						className="field-sizing-content lh-input max-h-48 w-full resize-none border-0 bg-transparent leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/60"
					/>
					<div className="flex items-center justify-between gap-2">
						<div className={cn("flex min-w-0 items-center", dictation?.active ? "flex-1" : "shrink-0")}>
							{dictation ? <DictationBar dictation={dictation} disabled={compacting} editorial /> : null}
						</div>
						<div className="flex shrink-0 items-center gap-1">
							{marginAction === "stop" && onStop ? (
								<button
									type="button"
									data-testid="review-margin-stop"
									aria-label={t("composer.stop")}
									title={t("composer.stop")}
									onClick={onStop}
									className="inline-flex cursor-pointer items-center gap-1 rounded-[3px] bg-destructive/10 px-2 py-1 text-[11px] font-medium text-destructive transition-colors hover:bg-destructive/20"
								>
									<SquareIcon className="size-3" fill="currentColor" />
								</button>
							) : (
								<button
									type="button"
									data-testid="review-margin-send"
									aria-label={t("composer.send")}
									disabled={!canSend}
									onClick={() => void submit()}
									className="inline-flex cursor-pointer items-center gap-1 rounded-[3px] bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
								>
									<ArrowUpIcon className="size-3" />
								</button>
							)}
						</div>
					</div>
				</div>

				{/* NotebookLM-style attached context source chips */}
				<div className="mt-2.5 flex flex-col gap-1">
					<div className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground/75">
						{t("reviewDesk.margin.sources")}
					</div>
					{attachedSources.length === 0 ? (
						<div className="text-[11px] text-muted-foreground/70">{t("reviewDesk.margin.noSources")}</div>
					) : (
						<div className="flex flex-wrap gap-1">
							{attachedSources.map((src) => (
								<button
									key={src.id}
									type="button"
									data-testid="review-context-chip"
									aria-pressed={src.enabled}
									onClick={() => onToggleSource(src.id)}
									className={cn(
										"inline-flex max-w-[160px] cursor-pointer items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[11px] transition-colors",
										src.enabled
											? "border-foreground/50 bg-accent/70 text-foreground"
											: "border-border/60 bg-transparent text-muted-foreground/70 line-through hover:text-muted-foreground",
									)}
								>
									<span className="truncate">{src.title}</span>
								</button>
							))}
						</div>
					)}
				</div>
			</div>

			{/* Compact tutor transcript */}
			<OverlayScrollArea thumbClassName="rounded-[2px]" className="flex-1 px-3 pt-3 pb-14">
				{messages.length === 0 ? (
					<p className="px-1 py-4 text-xs leading-relaxed text-muted-foreground">
						{t("reviewDesk.margin.emptyChat")}
					</p>
				) : (
					<div className="flex flex-col gap-3">
						{messages.map((m) => {
							const anchor = m.role === "user" ? parseAnchorHeader(m.text) : null;
							return (
								<div
									key={m.id}
									className={cn(
										"flex flex-col gap-1 text-xs leading-relaxed",
										m.role === "user"
											? "rounded-[4px] border border-border/80 bg-background px-2.5 py-2"
											: "px-0.5 text-foreground",
									)}
								>
									{anchor ? (
										<>
											<div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1 text-[10px] text-muted-foreground">
												<span className="truncate font-medium text-foreground/90">
													{anchor.mode} · {anchor.title}
												</span>
												{onJumpToAnchor ? (
													<button
														type="button"
														onClick={() => onJumpToAnchor(anchor.title, anchor.blockIndex)}
														className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 text-muted-foreground hover:text-foreground"
													>
														<CornerUpLeftIcon className="size-2.5" />
														<span>{t("reviewDesk.margin.jumpAnchor")}</span>
													</button>
												) : null}
											</div>
											<div className="whitespace-pre-wrap text-foreground/90">{anchor.body}</div>
										</>
									) : m.role === "assistant" ? (
										<div className="text-xs [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
											<MessageResponse>{m.text}</MessageResponse>
										</div>
									) : (
										<div className="whitespace-pre-wrap text-foreground">{m.text}</div>
									)}
								</div>
							);
						})}
					</div>
				)}
			</OverlayScrollArea>
			</div>
		</aside>
	);
}
