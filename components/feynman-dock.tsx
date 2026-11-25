"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ChevronRightIcon, CornerDownLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { joinDictation, useDictationTarget } from "@/components/dictation";
import { useEnterSubmits } from "@/components/enter-submits";
import { useOptionalInteractionLayers } from "@/components/interaction-layers";
import { isInteractionScopeEligible } from "@/components/plugin-input-focus";
import { PathInput } from "@/components/path-input";
import type { ViewReaderRef } from "@/components/session-view-readers";
import { useLocale } from "@/lib/i18n/locale-context";

export interface FeynmanKeyPoint {
	id: string;
	label: string;
	status: "pending" | "covered" | "missed" | "confused";
	note?: string;
}

export interface FeynmanDockInput {
	topic: string;
	phase: "start" | "update" | "end";
	keyPoints: readonly FeynmanKeyPoint[];
	followUps: readonly string[];
}

export interface FeynmanDockProps {
	viewReader?: ViewReaderRef<string>;
	workingRef?: { current: string };
	callId: string;
	input: FeynmanDockInput;
	hasRetell?: boolean;
	expanded: boolean;
	onExpand: () => void;
	onSubmit: (text: string) => void;
	onExit?: () => void;
	onEscape?: () => void;
	compactionRunning?: boolean;
}

/**
 * Feynman teach-back dock cloned 1:1 from PracticeDock's visual and
 * interaction grammar:
 * - True DOM persistence via `hidden={!expanded}` so draft & undo stack survive scrolling.
 * - Anti-spoiler checklist: `keyPoints` stay collapsed before the first retell submission
 *   (when phase === "start" and learner hasn't submitted or explicitly revealed).
 */
export function FeynmanDock({
	viewReader,
	workingRef,
	callId,
	input,
	hasRetell = false,
	expanded,
	onExpand,
	onSubmit,
	onExit,
	onEscape,
	compactionRunning = false,
}: FeynmanDockProps) {
	const { t } = useLocale();
	const controller = useOptionalInteractionLayers();
	const rootRef = useRef<HTMLDivElement>(null);
	const [draft, setDraft] = useState("");
	const [submittedOnce, setSubmittedOnce] = useState(input.phase !== "start");
	const [manualReveal, setManualReveal] = useState(false);

	const draftRef = useRef(draft);
	draftRef.current = draft;

	useLayoutEffect(() => {
		if (workingRef) workingRef.current = draft;
	}, [workingRef, draft]);

	useLayoutEffect(() => {
		if (!viewReader) return;
		const read = () => draftRef.current;
		viewReader.current = read;
		return () => {
			if (viewReader.current === read) viewReader.current = null;
		};
	}, [viewReader]);

	useDictationTarget(
		useCallback((spoken: string) => {
			const next = joinDictation(draftRef.current, spoken);
			draftRef.current = next;
			setDraft(next);
		}, []),
		true,
	);

	const submit = () => {
		if (compactionRunning) return;
		const text = draftRef.current.trim();
		if (!text) return;
		draftRef.current = "";
		setDraft("");
		setSubmittedOnce(true);
		onSubmit(text);
	};

	useEnterSubmits(submit, rootRef);

	const keyPointsUnlocked = submittedOnce || manualReveal || hasRetell || input.phase !== "start";

	const bar = (
		<button
			type="button"
			data-testid="feynman-dock-bar"
			onClick={onExpand}
			className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
		>
			<ChevronRightIcon className="size-4 shrink-0 rotate-90" />
			<span className="font-medium">{t("feynman.barLabel")}</span>
			<span className="min-w-0 flex-1 truncate">{input.topic}</span>
		</button>
	);

	return (
		<div ref={rootRef} data-testid="feynman-dock" data-call={callId}>
			{!expanded && bar}
			<div hidden={!expanded}>
				<div data-dock-scroll-area="" className="max-h-[var(--dock-max-h,40vh)] overflow-y-auto px-4 pt-3 pb-2">
					<div className="mb-1 flex items-center justify-between gap-2">
						<span className="lh-label-zh-auto text-xs font-medium uppercase tracking-wide text-muted-foreground">
							{t("feynman.title")}
						</span>
						{onExit && (
							<button
								type="button"
								data-testid="feynman-exit"
								onClick={onExit}
								className="cursor-pointer font-ui text-xs text-muted-foreground transition-colors hover:text-foreground"
							>
								{t("feynman.exit")}
							</button>
						)}
					</div>
					<div className="lh-prose text-[15px] text-foreground">{input.topic}</div>

					{input.followUps.length > 0 && (
						<div className="mt-2.5">
							<div className="mb-1 text-xs font-medium text-muted-foreground">{t("feynman.followUps")}</div>
							<ul className="flex flex-col gap-1 text-sm text-muted-foreground">
								{input.followUps.map((q, idx) => (
									<li key={idx}>
										<button
											type="button"
											onClick={() => {
												const next = draftRef.current ? `${draftRef.current}\n${q}：` : `${q}：`;
												draftRef.current = next;
												setDraft(next);
											}}
											className="cursor-pointer text-left transition-colors hover:text-foreground"
										>
											· {q}
										</button>
									</li>
								))}
							</ul>
						</div>
					)}

					{input.keyPoints.length > 0 && (
						<div className="mt-2.5 border-t border-border/50 pt-2" data-testid="feynman-keypoints">
							{keyPointsUnlocked ? (
								<div className="lh-card-enter">
									<div className="mb-1 text-xs font-medium text-muted-foreground">
										{t("feynman.keyPointsTitle")}
									</div>
									<ul className="flex flex-col gap-1 text-xs text-muted-foreground">
										{input.keyPoints.map((kp) => (
											<li key={kp.id} data-status={kp.status} className="flex flex-col gap-0.5">
												<div className="flex items-baseline gap-1.5">
													<span className="font-mono">
														{kp.status === "covered" ? "✓" : kp.status === "missed" ? "×" : kp.status === "confused" ? "?" : "·"}
													</span>
													<span className={kp.status === "covered" ? "text-foreground" : undefined}>{kp.label}</span>
												</div>
												{kp.note && (
													<span className="pl-3.5 text-[11px] text-muted-foreground/80">{kp.note}</span>
												)}
											</li>
										))}
									</ul>
								</div>
							) : (
								<div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
									<span data-testid="feynman-keypoints-locked">
										{t("feynman.keyPointsLocked", { count: input.keyPoints.length })}
									</span>
									<button
										type="button"
										data-testid="feynman-reveal-keypoints"
										onClick={() => setManualReveal(true)}
										className="shrink-0 cursor-pointer underline-offset-2 hover:text-foreground hover:underline"
									>
										{t("feynman.revealNow")}
									</button>
								</div>
							)}
						</div>
					)}
				</div>

				<div
					data-testid="feynman-retell-field"
					className="m-1.5 rounded-[10px] border border-border/70 bg-background/60 transition-colors focus-within:border-primary/50"
				>
					<div className="lh-label-zh-auto px-2.5 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
						{t("feynman.yourRetell")}
					</div>
					<PathInput
						value={draft}
						onValueChange={(value) => {
							draftRef.current = value;
							setDraft(value);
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
								submit();
							}
						}}
						placeholder={t("feynman.placeholder")}
						className="min-h-14 w-full resize-none border-0 bg-transparent px-2.5 py-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
					/>
					<div className="flex items-center justify-end gap-2 px-2 pb-2">
						<Button
							type="button"
							size="xs"
							data-testid="feynman-submit"
							disabled={compactionRunning || !draft.trim()}
							onClick={submit}
						>
							<CornerDownLeftIcon className="size-3" />
							<span>{t("feynman.submit")}</span>
						</Button>
					</div>
				</div>
			</div>
		</div>
	);
}
