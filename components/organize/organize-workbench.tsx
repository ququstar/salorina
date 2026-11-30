"use client";

import { SESSION_MEMBERSHIP_EVENT } from "@/lib/session-label";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon, CheckIcon, SquareIcon, XIcon } from "lucide-react";
import { LayoutGroup } from "motion/react";
import { BrailleSpinner } from "@/components/braille-spinner";
import { finishDictation, isDictationActive, type Dictation } from "@/components/dictation";
import { MaterialStage, type OrganizeMessageEntry } from "@/components/organize/material-stage";
import { SynthesisStudio } from "@/components/organize/synthesis-studio";
import { StatsBar } from "@/components/stats-bar";
import {
	buildOrganizeMaterials,
	createInitialOrganizeState,
	formatOrganizeComparePayload,
	formatOrganizeSideAskPayload,
	formatOrganizeStartPayload,
	startOrganizeSynthesis,
	unlockTeacherComparison,
	type OrganizeExternalInput,
	type OrganizeMaterialItem,
	type OrganizeSynthesisState,
} from "@/lib/organize-workbench";
import { useLocale } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";
import type {
	AssetListItem,
	ChatListItem,
	SessionPricing,
	TurnUsage,
	cliContextWindowOf,
} from "@/src/core";

export interface OrganizeWorkbenchError {
	message: string;
	headline: string;
	detail?: string;
}

export interface OrganizeWorkbenchStatsProps {
	turns: TurnUsage[];
	contextTokens: number | null;
	cliContextWindow: ReturnType<typeof cliContextWindowOf>;
	pricing?: SessionPricing;
	onModelChange?: (model: string | undefined) => void;
}

export interface OrganizeWorkbenchProps {
	/** Owner 2026-11-29: the two assistant turns this desk is PRESENTING (the first draft
	 *  and the latest refinement). The chat hides their text and thinking so the same
	 *  paragraphs are not shown twice — once above, once on the desk. */
	 onDeskMessagesChange?: (ids: readonly string[]) => void;
	chatId: string;
	courseId?: string;
	sessionTitle?: string;
	messages: readonly OrganizeMessageEntry[];
	busy: boolean;
	compacting?: boolean;
	onSendText: (text: string) => void;
	onStop?: () => void;
	dictation?: Dictation;
	error?: OrganizeWorkbenchError | null;
	preparationError?: string | null;
	retryable?: boolean;
	onRetryFailedTurn?: () => void;
	onDismissError?: () => void;
	stats?: OrganizeWorkbenchStatsProps;
}

/**
 * Full Organize (整理) Workbench:
 * 1. Material Stage: lecture summaries (hover preview + click to stage),
 *    saved demos/figures/models, external file drop (on-demand indexed),
 *    and a collapsible, motion-morphing master/side dialog box.
 * 2. Spoiler-Free Learner Draft Gate: physically hides teacher's generated
 *    draft until the learner writes their own brief synthesis lines first.
 * 3. Compare, Co-Edit & Export Studio: side-by-side comparison, Markdown
 *    co-editing, copy, .md download, and one-click save to course shelf.
 */
export function OrganizeWorkbench({
	chatId,
	courseId,
	sessionTitle,
	messages,
	onDeskMessagesChange,
	busy,
	compacting = false,
	onSendText,
	onStop,
	dictation,
	error,
	preparationError,
	retryable = false,
	onRetryFailedTurn,
	onDismissError,
	stats,
}: OrganizeWorkbenchProps) {
	const { locale } = useLocale();
	const zh = locale !== "en";

	const [assets, setAssets] = useState<AssetListItem[]>([]);
	const [chats, setChats] = useState<ChatListItem[]>([]);
	const [externalFiles, setExternalFiles] = useState<OrganizeExternalInput[]>([]);
	const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
	const [focusedMaterialId, setFocusedMaterialId] = useState<string | null>(null);
	const [sideReplies, setSideReplies] = useState<Map<string, string>>(() => new Map());
	const [pendingSideAskId, setPendingSideAskId] = useState<string | null>(null);
	const [savingAsset, setSavingAsset] = useState(false);
	const [savedAssetOk, setSavedAssetOk] = useState(false);
	const [stage2Draft, setStage2Draft] = useState("");
	const [stage3FollowUp, setStage3FollowUp] = useState("");

	// The stage must survive a remount: a failed turn (503 models_not_configured),
	// a reconnect, or a page reload used to drop the learner back to "selecting"
	// even though handleStartOrganize had already moved on.
	//
	// Owner 2026-11-30: it ALSO has to survive CLOSING THE APP. sessionStorage is
	// per-renderer-session, so quitting Salorina wiped the stage and stage 3
	// (compare-edit) became unreachable after reopening. localStorage is the
	// durable store; sessionStorage is still read as a fallback so stages written
	// by the previous build survive their first reopen.
	const stageStorageKey = `lh.organize.stage.${chatId}`;
	const [state, setState] = useState<OrganizeSynthesisState>(() => {
		const initial = createInitialOrganizeState(sessionTitle?.trim() || (zh ? "知识整理稿" : "Structured Note"));
		try {
			const raw =
				window.localStorage?.getItem(stageStorageKey) ?? window.sessionStorage?.getItem(stageStorageKey);
			if (raw) {
				const saved = JSON.parse(raw) as Partial<OrganizeSynthesisState>;
				if (saved && (saved.stage === "selecting" || saved.stage === "learner-draft" || saved.stage === "compare-edit")) {
					return { ...initial, ...saved } as OrganizeSynthesisState;
				}
			}
		} catch {
			// unreadable memory: fall back to a fresh session, never to a blank screen
		}
		return initial;
	});
	useEffect(() => {
		try {
			window.localStorage.setItem(stageStorageKey, JSON.stringify(state));
		} catch {
			// storage unavailable/full: the in-memory stage still drives the UI
		}
		try {
			window.sessionStorage.setItem(stageStorageKey, JSON.stringify(state));
		} catch {
			// persistence is a nicety; the in-memory stage still drives the UI
		}
	}, [stageStorageKey, state]);

	/**
	 * Demo mode (owner ask 2026-11-28): "演示/试验田不需要真版本的强弹窗提示".
	 * With no API key configured the turn gate refuses with 503 and blocks the whole
	 * flow, which makes the last two organize stages impossible to inspect. In demo
	 * mode 发起整理 does NOT call the model: the stage machine still advances and a
	 * clearly-labelled placeholder teacher draft stands in, so the UI can be walked.
	 */
	const lastInstructionRef = useRef("");
	/** True when the learner paused a turn: the partial teacher draft persists (the abort
	 *  route keeps it), so the comparison must be labelled as possibly incomplete rather
	 *  than silently treated as finished. */
	const [stoppedMidTurn, setStoppedMidTurn] = useState(false);
	useEffect(() => {
		if (busy) setStoppedMidTurn(false);
	}, [busy]);

	const fileInputRef = useRef<HTMLInputElement>(null);
	const statsPortalRef = useRef<HTMLDivElement>(null);
	const mountedRef = useRef(true);
	const switchingStageRef = useRef(false);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	// Load course chats & assets. `membershipRevision` bumps when a session's course
	// membership changes elsewhere (the rail's "移动到课程"): this tree is built from
	// a snapshot taken here, so without a refetch a moved session keeps its old
	// 未归属 mark — in the packaged app too, not just under the dev server.
	const [membershipRevision, setMembershipRevision] = useState(0);
	useEffect(() => {
		const bump = () => setMembershipRevision((n) => n + 1);
		window.addEventListener(SESSION_MEMBERSHIP_EVENT, bump);
		return () => window.removeEventListener(SESSION_MEMBERSHIP_EVENT, bump);
	}, []);

	useEffect(() => {
		let alive = true;
		const qs = courseId ? `?courseId=${encodeURIComponent(courseId)}` : "";
		Promise.all([
			fetch(`/api/assets${qs}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
			fetch("/api/chats", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
		]).then(([assetRes, chatRes]) => {
			if (!alive) return;
			if (assetRes && Array.isArray((assetRes as { assets?: unknown }).assets)) {
				setAssets((assetRes as { assets: AssetListItem[] }).assets);
			}
			if (chatRes && Array.isArray((chatRes as { chats?: unknown }).chats)) {
				setChats((chatRes as { chats: ChatListItem[] }).chats);
			}
		});
		return () => {
			alive = false;
		};
	}, [courseId, membershipRevision]);

	const buckets = useMemo(
		() =>
			buildOrganizeMaterials({
				chats,
				assets,
				externalFiles,
				courseId,
				currentChatId: chatId,
			}),
		[chats, assets, externalFiles, courseId, chatId],
	);

	const allMaterials = useMemo(
		() => [...buckets.lectures, ...buckets.visuals, ...buckets.notes, ...buckets.external],
		[buckets],
	);

	const selectedMaterials = useMemo(
		() => allMaterials.filter((m) => selectedIds.has(m.id)),
		[allMaterials, selectedIds],
	);

	// Route latest assistant reply to pending side-ask card when in selecting stage
	useEffect(() => {
		if (!pendingSideAskId) return;
		const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant" && m.text.trim());
		if (!lastAssistant) return;
		setSideReplies((prev) => {
			const next = new Map(prev);
			next.set(pendingSideAskId, lastAssistant.text);
			return next;
		});
	}, [messages, pendingSideAskId]);

	// Extract teacher's first synthesis draft after `startedAtIndex` and any later refinement
	const { teacherDraft, latestRefinement, deskIds } = useMemo(() => {
		const postStart = messages
			.slice(state.startedAtIndex)
			.filter((m) => m.role === "assistant" && m.text.trim());

		const first = postStart[0];
		const last = postStart.at(-1);
		return {
			teacherDraft: first?.text ?? "",
			latestRefinement: last?.text ?? "",
			deskIds: [first?.id, last?.id].filter((id): id is string => Boolean(id)),
		};
	}, [messages, state.startedAtIndex]);

	// "selecting" means nothing is on the desk yet — the chat renders everything.
	useEffect(() => {
		onDeskMessagesChange?.(state.stage === "selecting" ? [] : deskIds);
	}, [onDeskMessagesChange, state.stage, deskIds]);

	const toggleSelect = useCallback((id: string) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}, []);

	const clearSelected = useCallback(() => {
		setSelectedIds(new Set());
	}, []);

	const ingestExternalFiles = useCallback((files: FileList | File[]) => {
		for (const file of Array.from(files)) {
			const id = `org-ext-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
			const now = new Date().toISOString();
			const reader = new FileReader();
			if (file.type.startsWith("image/")) {
				reader.onload = () => {
					const dataUrl = typeof reader.result === "string" ? reader.result : "";
					if (!dataUrl) return;
					setExternalFiles((prev) => [
						{ id, title: file.name || "image.png", imageDataUrl: dataUrl, mimeType: file.type, updatedAt: now },
						...prev,
					]);
					setSelectedIds((prev) => new Set(prev).add(`ext:${id}`));
				};
				reader.readAsDataURL(file);
			} else {
				reader.onload = () => {
					const content = typeof reader.result === "string" ? reader.result : "";
					setExternalFiles((prev) => [
						{ id, title: file.name || "note.md", content, mimeType: file.type || "text/plain", updatedAt: now },
						...prev,
					]);
					setSelectedIds((prev) => new Set(prev).add(`ext:${id}`));
				};
				reader.readAsText(file);
			}
		}
	}, []);

	const handleStartOrganize = useCallback(
		(instruction: string) => {
			lastInstructionRef.current = instruction;
			setFocusedMaterialId(null);
			setPendingSideAskId(null);
			const suggestedTitle =
				selectedMaterials.length === 1
					? `${selectedMaterials[0]!.title} · 整理`
					: sessionTitle?.trim() || (zh ? "知识整理稿" : "Structured Note");

			setState((prev) => startOrganizeSynthesis(prev, messages.length, suggestedTitle));

			const payload = formatOrganizeStartPayload({
				selectedMaterials,
				instruction,
				locale,
			});
			onSendText(payload);
		},
		[selectedMaterials, sessionTitle, zh, messages.length, locale, onSendText],
	);

	/** Owner ask 2026-11-28: a failed teacher turn must be recoverable without
	 *  leaving stage 2 and re-staging everything. */
	const handleRetryTeacherDraft = useCallback(() => {
		setFocusedMaterialId(null);
		setPendingSideAskId(null);
		setState((prev) => startOrganizeSynthesis(prev, messages.length, prev.exportTitle));
		onSendText(
			formatOrganizeStartPayload({
				selectedMaterials,
				instruction: lastInstructionRef.current,
				locale,
			}),
		);
	}, [locale, messages.length, onSendText, selectedMaterials]);

	const handleSendSideAsk = useCallback(
		(material: OrganizeMaterialItem, question: string) => {
			setPendingSideAskId(material.id);
			const payload = formatOrganizeSideAskPayload({
				material,
				question,
				locale,
			});
			onSendText(payload);
		},
		[locale, onSendText],
	);

	const handleUnlockWithLearnerDraft = useCallback(
		(learnerDraft: string, alsoAskDiff: boolean) => {
			setStage2Draft("");
			setState((prev) => unlockTeacherComparison(prev, learnerDraft, teacherDraft));
			if (alsoAskDiff && learnerDraft.trim()) {
				const payload = formatOrganizeComparePayload({
					learnerDraft,
					currentFinalDoc: teacherDraft,
					locale,
				});
				onSendText(payload);
			}
		},
		[teacherDraft, locale, onSendText],
	);

	const handleBackToSelecting = useCallback(async () => {
		if (switchingStageRef.current) return;
		// Owner rule 2026-11-29: going back to material selection is always allowed, even
		// mid-turn. Freezing the materials only stops the running draft from being
		// silently swapped underneath the teacher — it must not trap the learner in
		// stage 2. The turn keeps running; re-staging starts a new version.
		if (switchingStageRef.current) return;
		switchingStageRef.current = true;
		try {
			if (dictation?.active || isDictationActive()) {
				const isMain = !dictation?.destinationId || dictation.destinationId === "main";
				if (isMain) {
					if (isDictationActive()) await finishDictation();
					if (dictation?.active) await dictation.finish();
				} else if (dictation?.active) {
					await dictation.finishFor(dictation.destinationId);
				}
			}
		} catch {
			/* canceled during stage navigation */
		} finally {
			switchingStageRef.current = false;
		}
		if (mountedRef.current) {
			setState((prev) => ({
				...prev,
				stage: "selecting",
			}));
		}
	}, [dictation, busy]);

	/** Owner report 2026-11-30: with a final draft on screen there was no "done"
	 *  marker and no way back into stage 3 except re-writing stage 2 — walking to
	 *  stage 1 felt like a one-way door ("我回不去了"). Stage switching is now
	 *  free in both directions: a stage already reached stays reachable, and the
	 *  draft fields are never touched by navigation (only by their own edits). */
	const hasFinalDoc = Boolean((state.finalDoc ?? "").trim());
	const reached = useMemo(
		() => ({
			selecting: true,
			"learner-draft": state.startedAtIndex !== null || state.stage !== "selecting",
			"compare-edit": state.teacherRevealed || hasFinalDoc,
		}),
		[state.startedAtIndex, state.stage, state.teacherRevealed, hasFinalDoc],
	);
	const handleSwitchStage = useCallback(
		(target: OrganizeSynthesisState["stage"]) => {
			if (!reached[target]) return;
			if (state.stage === target) return;
			setState((prev) => (prev.stage === target ? prev : { ...prev, stage: target }));
		},
		[reached, state.stage],
	);

	const handleSendCompareFollowUp = useCallback(		(followUp: string) => {
			const payload = formatOrganizeComparePayload({
				learnerDraft: state.learnerDraft,
				currentFinalDoc: state.finalDoc,
				followUp,
				locale,
			});
			onSendText(payload);
		},
		[state.learnerDraft, state.finalDoc, locale, onSendText],
	);

	const handleSaveToShelf = useCallback(
		async (markdown: string, title: string) => {
			setSavingAsset(true);
			setSavedAssetOk(false);
			try {
				const res = await fetch("/api/assets", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						kind: "note",
						format: "md",
						title: title.trim() || (zh ? "知识整理稿" : "Structured Note"),
						content: markdown,
						courseId: courseId || undefined,
						sourceChatId: chatId,
						courseType: "organize",
						tags: ["organize"],
					}),
				});
				if (res.ok) {
					setSavedAssetOk(true);
					setTimeout(() => setSavedAssetOk(false), 2400);
				}
			} finally {
				setSavingAsset(false);
			}
		},
		[chatId, courseId, zh],
	);

	const steps = [
		{ key: "selecting" as const, label: zh ? "1 选材统筹" : "1 Stage" },
		{ key: "learner-draft" as const, label: zh ? "2 先写脉络" : "2 Draft" },
		{ key: "compare-edit" as const, label: zh ? "3 对照导出" : "3 Compare & Export" },
	];

	return (
		<LayoutGroup id="organize-workbench-dialog">
			<div data-testid="organize-workbench" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
				<input
					ref={fileInputRef}
					type="file"
					multiple
					accept="image/*,.md,.txt,.tex,.json"
					className="hidden"
					onChange={(e) => {
						if (e.target.files && e.target.files.length > 0) {
							ingestExternalFiles(e.target.files);
							e.target.value = "";
						}
					}}
				/>

				{/* Quiet 3-step stage ribbon */}
				<div className="flex shrink-0 items-center justify-between border-b border-border bg-card/30 px-5 py-2">
					<div className="flex items-center gap-3">
						{/* Owner report 2026-11-28: stopping was not always reachable — stage 1 hides it
						    as soon as the goal box has text (the button switches to 发起整理) and
						    stage 2 rendered no stop at all. The ribbon owns one for every stage. */}
						{busy && onStop ? (
							<button
								type="button"
								data-testid="organize-stop-btn"
								aria-label={zh ? "停止生成" : "Stop generating"}
								title={
									zh
										? "暂停这一轮：老师已写出的内容会保留，可继续追问或让它重写"
										: "Pause this turn: what the teacher already wrote stays; you can keep asking or ask it to rewrite"
								}
								onClick={() => {
									setStoppedMidTurn(true);
									onStop?.();
								}}
								className="flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border border-destructive/50 bg-destructive/10 px-2 py-0.5 font-ui text-xs font-medium text-destructive transition-colors hover:bg-destructive/20"
							>
								<SquareIcon className="size-3" fill="currentColor" />
								{zh ? "停止" : "Stop"}
							</button>
						) : null}
						{state.stage !== "selecting" && (
							<button
								type="button"
								data-testid="organize-back-selecting-btn"
								// Owner rule 2026-11-29: walking back to stage 1 is always allowed, even
								// while the teacher writes. That visit is look-only for sending (stage 1
								// returns stop/pause while busy), so it cannot mutate the running turn's
								// input; after a pause the learner can add materials and send again.
								title={
									busy
										? zh
											? "可以回去看；老师还在写，所以第一阶段只能暂停，不能发送"
											: "You can look back; while the teacher writes, stage 1 only offers pause, not send"
										: undefined
								}
								onClick={() => void handleBackToSelecting()}
								className="flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border border-border/70 bg-background px-2 py-0.5 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<ArrowLeftIcon className="size-3" />
								{zh ? "选材" : "Materials"}
							</button>
						)}
						{steps.map((s) => {
							const active = state.stage === s.key;
							const canReach = reached[s.key];
							const done = s.key === "compare-edit" && hasFinalDoc;
							return (
								<button
									key={s.key}
									type="button"
									data-stage-pill={s.key}
									data-active={active ? "true" : "false"}
									data-reached={canReach ? "true" : "false"}
									data-done={done ? "true" : "false"}
									aria-current={active ? "step" : undefined}
									aria-disabled={!canReach}
									title={
										canReach
											? zh
												? "切回这个阶段（终稿不会丢）"
												: "Jump back to this stage — the draft stays"
											: zh
												? "还没到过这一阶段"
												: "Not reached yet"
									}
									onClick={() => handleSwitchStage(s.key)}
									className={cn(
										"flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-ui text-xs transition-colors",
										active
											? "border-primary/40 bg-primary/10 font-medium text-primary"
											: canReach
												? "border-transparent text-muted-foreground hover:border-border hover:bg-accent hover:text-foreground"
												: "cursor-default border-transparent text-muted-foreground/40",
									)}
								>
									{s.label}
									{done ? <CheckIcon className="size-3" aria-hidden /> : null}
								</button>
							);
						})}
					</div>
					<span className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
						{hasFinalDoc && (
							<span
								data-testid="organize-final-done"
								className="flex items-center gap-0.5 rounded-sm border border-primary/40 bg-primary/10 px-1.5 py-0.5 font-ui text-[11px] font-medium text-primary"
								title={zh ? "终稿已生成；切阶段不会丢掉它" : "Final draft ready; switching stages keeps it"}
							>
								<CheckIcon className="size-3" aria-hidden />
								{zh ? "终稿已出" : "Draft ready"}
							</span>
						)}
						{compacting ? (
							<>
								<BrailleSpinner label={zh ? "正在压缩上下文…" : "Compacting context…"} />
								<span>{zh ? "压缩上下文…" : "Compacting…"}</span>
							</>
						) : busy ? (
							zh ? "老师整理中…" : "Synthesizing…"
						) : zh ? (
							`已选 ${selectedMaterials.length} 份素材`
						) : (
							`${selectedMaterials.length} staged`
						)}
					</span>
				</div>

				{/* Inline dismissible / retryable error banner (max 2 buttons) */}
				{(error || preparationError) && (
					<div
						role="alert"
						data-testid="organize-error-banner"
						className="mx-4 mt-2 flex shrink-0 items-start justify-between gap-3 rounded-sm border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-foreground"
					>
						<div className="min-w-0 flex-1">
							<p className="font-ui font-medium text-destructive">
								{error?.headline ?? preparationError}
							</p>
							{error && preparationError && (
								<p className="mt-0.5 font-ui text-muted-foreground">{preparationError}</p>
							)}
							{error?.detail && (
								<details className="mt-1 text-muted-foreground">
									<summary className="cursor-pointer select-none hover:text-foreground">
										{zh ? "错误详情" : "Error details"}
									</summary>
									<pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px]">
										{error.detail}
									</pre>
								</details>
							)}
						</div>
						<div className="flex shrink-0 items-center gap-1.5">
							{retryable && onRetryFailedTurn && (
								<button
									type="button"
									data-testid="retry-failed-turn"
									onClick={onRetryFailedTurn}
									className="cursor-pointer rounded-sm border border-border bg-background px-2 py-1 font-ui text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
								>
									{zh ? "重试" : "Retry"}
								</button>
							)}
							{onDismissError && (
								<button
									type="button"
									data-testid="organize-dismiss-error"
									onClick={onDismissError}
									aria-label={zh ? "关闭错误提示" : "Dismiss error"}
									className="cursor-pointer rounded-sm px-1.5 py-1 font-ui text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
								>
									<XIcon className="size-3.5" />
								</button>
							)}
						</div>
					</div>
				)}

				{state.stage === "selecting" && hasFinalDoc && (
					<div
						data-testid="organize-restart-warning"
						className="mx-4 mt-2 flex shrink-0 items-start gap-1.5 rounded-sm border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-ui text-[11px] text-muted-foreground"
					>
						<CheckIcon className="mt-0.5 size-3 shrink-0 text-amber-500" aria-hidden />
						<span>
							{zh
								? "这一课已经有终稿了。重新「发起整理」会新建一版并覆盖它——想留着，先点上面的「3 对照导出」回去导出，再回来重开。"
								: "A final draft already exists. Starting again creates a new version and replaces it — jump to 3 Compare & Export to save it first."}
						</span>
					</div>
				)}

				<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
					{state.stage === "selecting" ? (
						<MaterialStage
							buckets={buckets}
							selectedIds={selectedIds}
							focusedMaterialId={focusedMaterialId}
							busy={busy}
							compacting={compacting}
							sideReplies={sideReplies}
							dictation={dictation}
							onToggleSelect={toggleSelect}
							onClearSelected={clearSelected}
							onFocusMaterial={setFocusedMaterialId}
							onStartOrganize={handleStartOrganize}
							onSendSideAsk={handleSendSideAsk}
							onStop={onStop}
							onDropExternalFiles={ingestExternalFiles}
							onPickExternalFiles={() => fileInputRef.current?.click()}
						/>
					) : (
						<SynthesisStudio
							state={state}
							selectedMaterials={selectedMaterials}
							teacherDraft={teacherDraft}
							latestRefinement={latestRefinement}
							busy={busy}
							compacting={compacting}
							savingAsset={savingAsset}
							savedAssetOk={savedAssetOk}
							dictation={dictation}
							draftValue={stage2Draft}
							onDraftValueChange={setStage2Draft}
							followUpValue={stage3FollowUp}
							onFollowUpValueChange={setStage3FollowUp}
							onStop={onStop}
							onBackToSelecting={() => void handleBackToSelecting()}
							onUnlockWithLearnerDraft={handleUnlockWithLearnerDraft}
							onRetryTeacherDraft={handleRetryTeacherDraft}
							teacherDraftInterrupted={stoppedMidTurn}
							onUpdateFinalDoc={(finalDoc) =>
								setState((prev) => ({ ...prev, finalDoc }))
							}
							onUpdateExportTitle={(exportTitle) =>
								setState((prev) => ({ ...prev, exportTitle }))
							}
							onSendCompareFollowUp={handleSendCompareFollowUp}
							onSaveToShelf={handleSaveToShelf}
						/>
					)}
				</div>

				{/* Stats & model control. Owner report 2026-11-28: as a full-bleed
				    `border-t` strip pinned to the window edge it read as a separate
				    object from the centred compose card above it ("很割裂"). It now
				    uses the same card language and the same centred measure, so the
				    model choice belongs to the same surface as the writing box. */}
				{stats && (
					<div className="shrink-0 px-4 pb-2">
						<div
							data-testid="organize-stats-wrap"
							className="mx-auto w-full max-w-3xl rounded-lg border border-border/70 bg-card px-3 py-1.5"
						>
							<StatsBar
								turns={stats.turns}
								contextTokens={stats.contextTokens}
								cliContextWindow={stats.cliContextWindow}
								pricing={stats.pricing}
								chatId={chatId}
								onModelChange={stats.onModelChange}
								editorial
								portalRef={statsPortalRef}
							/>
							<div ref={statsPortalRef} />
						</div>
					</div>
				)}
			</div>
		</LayoutGroup>
	);
}
