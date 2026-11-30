"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	CheckIcon,
	CopyIcon,
	DownloadIcon,
	EyeIcon,
	EyeOffIcon,
	FileDownIcon,
	LockIcon,
	PanelLeftCloseIcon,
	PanelLeftOpenIcon,
	PenLineIcon,
	SendHorizontalIcon,
	SquareIcon,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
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
import {
	OrganizeDictationBar,
	toPrimaryOrganizeDictation,
} from "@/components/organize/organize-dictation";
import { OverlayScrollArea } from "@/components/overlay-scroll";
import {
	buildExportMarkdown,
	enterOrganizeAction,
	isTeacherDraftMasked,
	type OrganizeMaterialItem,
	type OrganizeSynthesisState,
} from "@/lib/organize-workbench";
import { useLocale } from "@/lib/i18n/locale-context";
import { MICRO_TRANSITION } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";
import { actionForBinding, eventBinding } from "@/src/core";

export interface SynthesisStudioProps {
	state: OrganizeSynthesisState;
	selectedMaterials: readonly OrganizeMaterialItem[];
	teacherDraft: string;
	latestRefinement: string;
	busy: boolean;
	compacting?: boolean;
	savingAsset: boolean;
	savedAssetOk: boolean;
	dictation?: Dictation;
	draftValue?: string;
	onDraftValueChange?: (next: string) => void;
	followUpValue?: string;
	onFollowUpValueChange?: (next: string) => void;
	onStop?: () => void;
	onBackToSelecting?: () => void;
	onUnlockWithLearnerDraft: (learnerDraft: string, alsoAskDiff: boolean) => void;
	/** Re-ask the teacher for a draft after a failed turn (stage 2 only). */
	onRetryTeacherDraft?: () => void;
	/** The running turn was PAUSED by the learner: the draft on screen may be partial. */
	teacherDraftInterrupted?: boolean;
	onUpdateFinalDoc: (doc: string) => void;
	onUpdateExportTitle: (title: string) => void;
	onSendCompareFollowUp: (followUp: string) => void;
	onSaveToShelf: (markdown: string, title: string) => void;
}

/**
 * Organize (整理) Stages 2 & 3:
 * - Stage 2 (`learner-draft`): Physical spoiler veil — teacher's draft text is
 *   NEVER mounted to DOM until the learner writes their own brief synthesis lines.
 * - Stage 3 (`compare-edit`): Side-by-side comparison (collapsible reference rail
 *   preserving refinement draft via `hidden`) alongside editable Markdown & export bar.
 */
export function SynthesisStudio({
	state,
	selectedMaterials,
	teacherDraft,
	latestRefinement,
	busy,
	compacting = false,
	savingAsset,
	savedAssetOk,
	dictation,
	draftValue,
	onDraftValueChange,
	followUpValue,
	onFollowUpValueChange,
	onStop,
	onUnlockWithLearnerDraft,
	onRetryTeacherDraft,
	teacherDraftInterrupted,
	onUpdateFinalDoc,
	onUpdateExportTitle,
	onSendCompareFollowUp,
	onSaveToShelf,
}: SynthesisStudioProps) {
	const { locale } = useLocale();
	const zh = locale !== "en";
	const reducedMotion = useReducedMotion();
	const controller = useOptionalInteractionLayers();

	const [localDraftInput, setLocalDraftInput] = useState(draftValue ?? state.learnerDraft);
	const [localFollowUpInput, setLocalFollowUpInput] = useState(followUpValue ?? "");
	const draftInput = draftValue !== undefined ? draftValue : localDraftInput;
	const followUpInput = followUpValue !== undefined ? followUpValue : localFollowUpInput;
	/** The reference rail can open each material's ORIGINAL in a joined window. */
	const [viewTarget, setViewTarget] = useState<MaterialViewTarget | null>(null);
	/** Owner ask 2026-11-28: the rail needs searching and grouping once a session has a
	 *  dozen staged materials. Rows carry their own group caption so the list stays one
	 *  flat render (no nested lists to keep in sync). */
	/** Owner ask 2026-11-28: citations should LOOK like objects, not raw tokens. This
	 *  renders the draft with each `〔材料：…｜…〕` as a pill — preview only; the textarea
	 *  stays a textarea so typing, cutting and moving keep working. */
	const [showCitePreview, setShowCitePreview] = useState(false);
	const [railQuery, setRailQuery] = useState("");
	const railRows = useMemo(() => {
		const q = railQuery.trim().toLowerCase();
		const filtered = selectedMaterials.filter(
			(m) => !q || m.title.toLowerCase().includes(q) || (m.subtitle ?? "").toLowerCase().includes(q),
		);
		const rows: Array<{ caption: string; key: string } | { material: (typeof filtered)[number] }> = [];
		let lastKind = "";
		for (const m of filtered) {
			if (m.kind !== lastKind) {
				rows.push({ caption: m.kind, key: `cap-${m.kind}` });
				lastKind = m.kind;
			}
			rows.push({ material: m });
		}
		return rows;
	}, [selectedMaterials, railQuery]);
	const railEmpty = railRows.length === 0;
	const [editorMode, setEditorMode] = useState<"edit" | "preview">("edit");
	const [refCollapsed, setRefCollapsed] = useState(false);
	const [copied, setCopied] = useState(false);

	const draftInputRef = useRef(draftInput);
	draftInputRef.current = draftInput;
const followUpInputRef = useRef(followUpInput);
	followUpInputRef.current = followUpInput;
	const mountedRef = useRef(true);
	const submittingUnlockRef = useRef(false);
	const submittingFollowUpRef = useRef(false);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const masked = isTeacherDraftMasked(state);
	const primaryDictation = dictation ? toPrimaryOrganizeDictation(dictation) : undefined;

	const updateDraftInput = useCallback((next: string) => {
		draftInputRef.current = next;
		if (draftValue === undefined) setLocalDraftInput(next);
		onDraftValueChange?.(next);
	}, [draftValue, onDraftValueChange]);

	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	/** Owner ask 2026-11-28: the draft can cite staged material inline. The token is
	 *  plain text (〔材料：标题｜refId〕) so cutting, moving and reorganising it works
	 *  exactly like any other文字; the strip above the box just mirrors what is cited. */
	const insertReference = useCallback((token: string) => {
		const el = textareaRef.current;
		const current = draftInputRef.current;
		const at = el && typeof el.selectionStart === "number" ? el.selectionStart : current.length;
		const end = el && typeof el.selectionEnd === "number" ? el.selectionEnd : at;
		const next = current.slice(0, at) + token + current.slice(end);
		updateDraftInput(next);
		requestAnimationFrame(() => {
			const node = textareaRef.current;
			if (!node) return;
			const caret = at + token.length;
			node.focus();
			try {
				node.setSelectionRange(caret, caret);
			} catch {
				// linkedom/no-selection environments: caret restore is cosmetic
			}
		});
	}, [updateDraftInput]);
	const citeChips = Array.from(draftInput.matchAll(/〔材料：([^｜〕]+)｜([^〕]+)〕/g)).map((m) => ({
		title: m[1]!,
		refId: m[2]!,
		token: m[0]!,
	}));


	const updateFollowUpInput = useCallback((next: string) => {
		followUpInputRef.current = next;
		if (followUpValue === undefined) setLocalFollowUpInput(next);
		onFollowUpValueChange?.(next);
	}, [followUpValue, onFollowUpValueChange]);

	const appendDraftDictation = useCallback((spoken: string) => {
		if (!mountedRef.current) return;
		const next = joinDictation(draftInputRef.current, spoken);
		updateDraftInput(next);
	}, [updateDraftInput]);

	const appendFollowUpDictation = useCallback((spoken: string) => {
		if (!mountedRef.current) return;
		const next = joinDictation(followUpInputRef.current, spoken);
		updateFollowUpInput(next);
	}, [updateFollowUpInput]);

	// Claim the single active primary dictation target for whichever stage is visible
	useDictationTarget(appendDraftDictation, masked);
	useDictationTarget(appendFollowUpDictation, !masked);

	/** Owner rule 2026-11-28: the compare stage must not open on an empty teacher
	 *  slot — unlocking with the model still writing (or failed) drops the learner
	 *  into a blank comparison. */
	const teacherReady = Boolean(teacherDraft.trim());

	const submitUnlock = async (alsoAskDiff: boolean, allowEmpty = false) => {
		if (submittingUnlockRef.current || compacting) return;
		submittingUnlockRef.current = true;
		try {
			if (primaryDictation?.active || isDictationActive()) {
				await finishDictation();
				if (primaryDictation?.active) await primaryDictation.finish();
			}
		} catch {
			submittingUnlockRef.current = false;
			return;
		}
		submittingUnlockRef.current = false;
		const text = draftInputRef.current;
		if (!allowEmpty && !text.trim()) return;
		onUnlockWithLearnerDraft(text, alsoAskDiff);
	};

	const followUpCanSend = Boolean(followUpInput.trim() || primaryDictation?.active);
	const followUpAction = enterOrganizeAction({
		busy,
		canSend: followUpCanSend,
		hasStop: Boolean(onStop),
	});

	const submitFollowUp = async () => {
		if (submittingFollowUpRef.current || compacting) return;
		if (followUpAction === "stop") {
			onStop?.();
			return;
		}
		if (followUpAction !== "send") return;
		submittingFollowUpRef.current = true;
		try {
			if (primaryDictation?.active || isDictationActive()) {
				await finishDictation();
				if (primaryDictation?.active) await primaryDictation.finish();
			}
		} catch {
			submittingFollowUpRef.current = false;
			return;
		}
		submittingFollowUpRef.current = false;
		const text = followUpInputRef.current.trim();
		if (!text) return;
		updateFollowUpInput("");
		onSendCompareFollowUp(text);
	};

	const handleCopy = () => {
		const md = buildExportMarkdown({
			title: state.exportTitle,
			finalDoc: state.finalDoc,
			learnerDraft: state.learnerDraft,
			selectedMaterials,
		});
		void navigator.clipboard?.writeText(md);
		setCopied(true);
		setTimeout(() => setCopied(false), 1600);
	};

	// Paper export (2026-11-30): the four-character buttons beside "导出 .md".
	// The server builds the print spec and the shell prints it to A4 PDF.
	const [pdfState, setPdfState] = useState<"idle" | "busy" | "done" | "error">("idle");
	const [pdfPath, setPdfPath] = useState<string | null>(null);
	const [pdfMode, setPdfMode] = useState<"one" | "handout">("one");
	const handleExportPdf = async (mode: "one" | "handout") => {
		if (pdfState === "busy" || !state.finalDoc.trim()) return;
		setPdfMode(mode);
		setPdfState("busy");
		setPdfPath(null);
		try {
			const response = await fetch("/api/exports/paper", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					title: state.exportTitle,
					markdown: buildExportMarkdown({
						title: state.exportTitle,
						finalDoc: state.finalDoc,
						learnerDraft: state.learnerDraft,
						selectedMaterials,
					}),
					mode,
				}),
			});
			const data = (await response.json()) as { url?: string; error?: string };
			if (!response.ok || !data.url) throw new Error(data.error ?? "导出失败");
			const bridge = (window as unknown as {
				lh?: {
					exportPaperPdf?: (request: { url: string; filename: string }) => Promise<{ path: string }>;
					revealExport?: (target: string) => Promise<boolean>;
				};
			}).lh;
			const absolute = new URL(data.url, window.location.origin).toString();
			if (!bridge?.exportPaperPdf) {
				// Browser build: no native printer — open the print sheet and let the
				// browser's own dialog do it (Ctrl+P).
				window.open(absolute, "_blank");
				setPdfState("idle");
				return;
			}
			const out = await bridge.exportPaperPdf({
				url: absolute,
				filename: (state.exportTitle || "organize-note").replace(/[\\/:*?"<>|]+/g, "-"),
			});
			setPdfPath(out.path);
			setPdfState("done");
		} catch {
			setPdfState("error");
		}
	};

	const handleDownload = () => {
		const md = buildExportMarkdown({
			title: state.exportTitle,
			finalDoc: state.finalDoc,
			learnerDraft: state.learnerDraft,
			selectedMaterials,
		});
		const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `${(state.exportTitle || "organize-note").replace(/[\\/:*?"<>|]+/g, "-")}.md`;
		a.click();
		URL.revokeObjectURL(url);
	};

	// STAGE 2: Physical Spoiler Veil — learner writes brief synthesis first
	if (masked) {
		const hasDraftOrSpeech = Boolean(draftInput.trim() || primaryDictation?.active);
		return (
			<motion.div
				data-testid="organize-spoiler-gate"
				initial={reducedMotion ? false : { opacity: 0, y: 6 }}
				animate={{ opacity: 1, y: 0 }}
				transition={MICRO_TRANSITION}
				className="flex min-h-0 flex-1 gap-3 px-5 py-5"
			>
				<div className="flex min-h-0 w-full flex-1 flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
					<div className="flex items-start gap-2.5">
						<span className="flex size-7 shrink-0 items-center justify-center rounded-sm border border-primary/40 bg-primary/10 text-primary">
							<LockIcon className="size-3.5" />
						</span>
						<div>
							<h2 className="font-ui text-sm font-medium text-foreground">
								{zh ? "老师草稿已物理遮罩 · 先写下你的几句脉络" : "Teacher draft veiled · Write your own brief synthesis first"}
							</h2>
							<p className="font-ui text-xs text-muted-foreground">
								{busy
									? zh
										? "老师正在后台整理结构化草稿，趁现在先写出你脑中记得的主线与概念边界。"
										: "Teacher is drafting in the background — jot down your own main thread first."
									: teacherDraft.trim()
										? zh
											? "老师草稿已就绪（已锁在幕后）。提交你的几句要点后立即解锁对照。"
											: "Teacher draft is ready behind the veil. Submit your notes to unlock comparison."
										: zh
											? "老师稿还没回来（还在排队或那次生成失败了）。先把你的脉络写上；稿到位后下方的「解锁对照」才会亮。"
											: "The teacher draft has not arrived yet (queued or the turn failed). Write your own notes meanwhile; Unlock & Compare lights up once it lands."}
							</p>
						</div>
					</div>

					<p className="font-ui text-[11px] text-muted-foreground/70">
						{busy
							? zh
								? "老师正在写这一版，材料此刻不能换。想暂停就点阶段条上的「停止」——已写出的会留下，之后可以继续追问或让它重写。"
								: "The teacher is writing this draft, so materials are locked. Pause with the ribbon's Stop — what it wrote stays, and you can keep asking or ask for a rewrite."
							: teacherReady
								? zh
									? "材料在这一版就冻结了：改动要先回「选材」重开一版，老师会重新写。"
									: "Materials are frozen for this draft: go back to re-stage and the teacher writes a fresh one."
								: zh
									? "这版没回来。可以「让老师重写一次」；要换材料，先回「选材」重开一版。"
									: "This draft never arrived. Ask again, or go back to re-stage and start over."}
					</p>

					{teacherDraftInterrupted && teacherReady ? (
						<p data-testid="organize-interrupted-note" className="rounded-[3px] border border-border/70 bg-background px-2 py-1 font-ui text-[11px] text-muted-foreground">
							{zh
								? "这一轮被你暂停过，老师稿可能没写完。可以直接对照，也可以让它接着写或重写一遍。"
								: "This turn was paused, so the draft may be unfinished. Compare as-is, or let it continue/rewrite."}
						</p>
					) : null}

					{selectedMaterials.length > 0 && (
						<div className="flex flex-wrap gap-1.5 border-y border-border/60 py-2.5">
							{selectedMaterials.map((m) => (
								<span
									key={m.id}
									className="rounded-sm border border-border/70 bg-background px-2 py-0.5 font-ui text-[11px] text-muted-foreground"
								>
									{m.title}
								</span>
							))}
						</div>
					)}

					<div className="flex min-h-0 flex-1 gap-3">
						<div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
							{citeChips.length > 0 && (
								<div data-testid="organize-cite-strip" className="flex flex-wrap items-center gap-1">
									<button
										type="button"
										data-testid="organize-cite-preview-toggle"
										aria-pressed={showCitePreview}
										onClick={() => setShowCitePreview((on) => !on)}
										className="cursor-pointer rounded-[3px] border border-border/60 px-1.5 py-0.5 font-ui text-[10px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
									>
										{showCitePreview ? (zh ? "回到编辑" : "Edit") : zh ? "看成稿" : "Rendered"}
									</button>
									<span className="font-ui text-[10px] uppercase tracking-wider text-muted-foreground/70">
										{zh ? "本稿引用" : "Cited"}
									</span>
									{citeChips.map((cite, i) => (
										<span
											key={`${cite.refId}-${i}`}
											className="inline-flex items-center gap-1 rounded-[3px] border border-border/70 bg-background px-1.5 py-0.5 font-ui text-[10px] text-muted-foreground"
										>
											{cite.title}
											<button
												type="button"
												aria-label={zh ? "移除引用" : "Remove citation"}
												onClick={() => updateDraftInput(draftInputRef.current.replace(cite.token, ""))}
												className="cursor-pointer text-muted-foreground/60 hover:text-destructive"
											>
												×
											</button>
										</span>
									))}
								</div>
							)}
							{showCitePreview ? (
								<div
									data-testid="organize-cite-preview"
									className="min-h-[38vh] w-full flex-1 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-4 font-ui text-[13px] leading-relaxed text-foreground"
								>
									{draftInput.split(/(〔材料：[^〕]+〕)/g).map((part, i) => {
										const m = /^〔材料：([^｜〕]+)｜([^〕]+)〕$/.exec(part);
										if (!m) return <span key={i}>{part}</span>;
										return (
											<span
												key={i}
												className="mx-0.5 inline-flex items-center gap-1 rounded-[3px] border border-border/70 bg-background px-1.5 py-0.5 align-baseline font-ui text-[11px] text-muted-foreground"
											>
												{m[1]}
											</span>
										);
									})}
								</div>
							) : null}
							<textarea
							data-testid="organize-learner-draft-input"
							value={draftInput}
							onChange={(e) => updateDraftInput(e.target.value)}
							onKeyDown={(e) => {
								if (e.nativeEvent.isComposing) return;
								if (
									primaryDictation &&
									actionForBinding(eventBinding(e.nativeEvent)) === "toggle-dictation"
								) {
									e.preventDefault();
									e.stopPropagation();
									if (primaryDictation.blocked || compacting) return;
									primaryDictation.toggle();
									return;
								}
								if (
									e.key === "Escape" &&
									(primaryDictation?.active || isDictationActive())
								) {
									controller?.claimEscape(e);
									e.preventDefault();
									e.stopPropagation();
									primaryDictation?.cancel();
									return;
								}
								if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
									e.preventDefault();
									void submitUnlock(!busy && !compacting);
								}
							}}
								ref={textareaRef}
							rows={5}
							autoFocus
							placeholder={
								zh
									? "例如：\n1. 这几讲的核心主线是……\n2. 最容易混的两个概念分界在于……\n3. 那个交互演示帮我记住的关键直觉是……"
									: "e.g.\n1. Main thread across these lessons…\n2. Key boundary between the two concepts…\n3. Core intuition from the saved demo…"
							}
							onDrop={(e) => {
								const token = e.dataTransfer.getData("text/plain");
								if (!token.includes("〔材料：")) return;
								e.preventDefault();
								insertReference(token);
							}}
							className={cn(
								"lh-input min-h-[38vh] w-full flex-1 resize-none rounded-lg border border-border bg-background p-4 text-foreground outline-none focus:border-primary/70",
								showCitePreview && "hidden",
							)}
					/>
						</div>
					</div>

					{/* Strictly <= 3 visible <button> elements across entire spoiler gate */}
					<div className="flex flex-wrap items-center justify-between gap-2">
						{primaryDictation ? (
							<OrganizeDictationBar
								dictation={primaryDictation}
								disabled={compacting}
							/>
						) : (
							<span className="font-ui text-[11px] text-muted-foreground">
								{zh ? "⌘/Ctrl+↵ 解锁对照" : "⌘/Ctrl+↵ unlock"}
							</span>
						)}
						<div className="flex items-center gap-2">
							{!hasDraftOrSpeech ? (
								<>
									<button
										type="button"
										data-testid={teacherReady ? "organize-skip-veil-btn" : "organize-peek-unready-btn"}
										disabled={compacting}
										onClick={() => void submitUnlock(false, true)}
										className="cursor-pointer rounded-sm px-2 py-1 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
									>
										<EyeOffIcon className="mr-1 inline size-3" />
										{teacherReady
											? zh
												? "先直接看老师草稿"
												: "Skip & reveal draft"
											: zh
												? "老师稿还没到，先看第三阶段"
												: "Peek at stage 3 (no draft yet)"}
									</button>
									{!teacherReady && onRetryTeacherDraft ? (
										<button
											type="button"
											data-testid="organize-retry-teacher-btn"
											disabled={compacting}
											onClick={() => onRetryTeacherDraft()}
											className="cursor-pointer rounded-sm px-2 py-1 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
										>
											{zh ? "让老师重写一次" : "Ask the teacher again"}
										</button>
									) : null}
									<button
										type="button"
										data-testid="organize-unlock-btn"
										disabled
										className="flex cursor-not-allowed items-center gap-1.5 rounded-sm border border-border bg-background px-3 py-1.5 font-ui text-xs font-medium text-foreground opacity-40"
									>
										<EyeIcon className="size-3.5" />
										{zh ? "解锁对照" : "Unlock & Compare"}
									</button>
								</>
							) : (
								<>
									<button
										type="button"
										data-testid="organize-unlock-btn"
										disabled={compacting || !teacherReady}
										onClick={() => void submitUnlock(false)}
										className="flex cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-background px-3 py-1.5 font-ui text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
									>
										<EyeIcon className="size-3.5" />
										{zh ? "解锁对照" : "Unlock & Compare"}
									</button>
									{!teacherReady ? (
										<button
											type="button"
											data-testid="organize-peek-unready-btn"
											disabled={compacting}
											onClick={() => void submitUnlock(false, true)}
											className="cursor-pointer rounded-sm px-2 py-1 font-ui text-xs text-muted-foreground underline-offset-2 transition-colors hover:bg-accent hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-40"
										>
											{zh ? "老师稿还没到，先看第三阶段" : "Peek at stage 3 (no draft yet)"}
										</button>
									) : null}
									<button
										type="button"
										data-testid="organize-unlock-diff-btn"
										disabled={busy || compacting || !teacherReady}
										onClick={() => void submitUnlock(true)}
										className="flex cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 py-1.5 font-ui text-xs font-medium text-primary-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
									>
										<SendHorizontalIcon className="size-3.5" />
										{zh ? "解锁并让老师找差异" : "Unlock & Ask Diff"}
									</button>
								</>
							)}
						</div>
					</div>
				</div>

					<aside
						data-testid="organize-reference-rail"
						className="hidden w-52 shrink-0 flex-col gap-1 overflow-y-auto rounded-lg border border-border/70 bg-background p-2 lg:flex"
					>
						<span className="px-1 font-ui text-[10px] uppercase tracking-wider text-muted-foreground/70">
							{zh ? "材料指针（点或拖进正文）" : "Materials (click or drag in)"}
						</span>
						{selectedMaterials.length > 3 ? (
							<input
								type="text"
								data-testid="organize-reference-search"
								value={railQuery}
								onChange={(e) => setRailQuery(e.target.value)}
								placeholder={zh ? "搜材料…" : "Search materials…"}
								className="mx-0.5 rounded-[3px] border border-border/60 bg-card px-1.5 py-1 font-ui text-[11px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-foreground/40"
							/>
						) : null}
						{railEmpty ? (
							<span className="px-1 font-ui text-[10px] text-muted-foreground/60">
								{zh ? "回「选材」挑几张" : "Stage some materials first"}
							</span>
						) : (
							railRows.map((row) => {
								if ("caption" in row) {
									return (
										<span
											key={row.key}
											className="px-1 pt-1 font-ui text-[10px] uppercase tracking-wider text-muted-foreground/50"
										>
											{row.caption}
										</span>
									);
								}
								const material = row.material;
								const token = `〔材料：${material.title}｜${material.refId}〕`;
								return (
									<button
										key={material.id}
										type="button"
										data-testid={`organize-reference-${material.id}`}
										draggable
										onDragStart={(e) => {
											e.dataTransfer.setData("text/plain", token);
											e.dataTransfer.effectAllowed = "copy";
										}}
										onContextMenu={(e) => {
											e.preventDefault();
											setViewTarget({
												title: material.title,
												subtitle: material.subtitle,
												summary: material.summary,
												sourceKind: material.sourceKind,
												refId: material.refId,
												content: material.inlineContent,
												imageDataUrl: material.imageDataUrl,
												format: material.assetFormat,
											});
										}}
										onClick={() => insertReference(token)}
										className="cursor-grab truncate rounded-[3px] border border-border/60 bg-card px-1.5 py-1 text-left font-ui text-[11px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
									>
										{material.title}
									</button>
								);
							})
						)}
					</aside>
					<MaterialViewer target={viewTarget} onClose={() => setViewTarget(null)} />
			</motion.div>
		);
	}

	// STAGE 3: Compare & Co-Edit + Export
	return (
		<motion.div
			data-testid="organize-compare-studio"
			initial={reducedMotion ? false : { opacity: 0 }}
			animate={{ opacity: 1 }}
			transition={MICRO_TRANSITION}
			className="flex min-h-0 flex-1 flex-col overflow-hidden"
		>
			{/* Export & Title Bar (strictly 3 export buttons; back nav lives in top stage ribbon) */}
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/40 px-4 py-2">
				<div className="flex min-w-0 flex-1 items-center gap-2">
					<input
						type="text"
						data-testid="organize-export-title"
						value={state.exportTitle}
						onChange={(e) => onUpdateExportTitle(e.target.value)}
						aria-label={zh ? "整理稿标题" : "Export title"}
						className="min-w-[140px] flex-1 rounded-sm bg-transparent px-1 font-ui text-sm font-medium text-foreground outline-none focus:underline"
					/>
				</div>

				{/* Strictly 3 primary export actions */}
				<div className="flex shrink-0 items-center gap-1.5">
					<button
						type="button"
						data-testid="organize-copy-btn"
						onClick={handleCopy}
						className="flex cursor-pointer items-center gap-1 rounded-sm border border-border/80 bg-background px-2.5 py-1 font-ui text-xs text-foreground transition-colors hover:bg-accent"
					>
						{copied ? <CheckIcon className="size-3 text-primary" /> : <CopyIcon className="size-3" />}
						{copied ? (zh ? "已复制" : "Copied") : zh ? "复制" : "Copy"}
					</button>
					<button
						type="button"
						data-testid="organize-download-btn"
						onClick={handleDownload}
						className="flex cursor-pointer items-center gap-1 rounded-sm border border-border/80 bg-background px-2.5 py-1 font-ui text-xs text-foreground transition-colors hover:bg-accent"
					>
						<DownloadIcon className="size-3" />
						{zh ? "导出 .md" : "Export .md"}
					</button>
					<button
						type="button"
						data-testid="organize-export-pdf-btn"
						disabled={pdfState === "busy" || !state.finalDoc.trim()}
						onClick={() => void handleExportPdf("one")}
						title={zh ? "按当前终稿排成 A4 一页纸（含小标题、要点框），存为 PDF" : "Lay this draft out as a single A4 sheet and save it as PDF"}
						className="flex cursor-pointer items-center gap-1 rounded-sm border border-border/80 bg-background px-2.5 py-1 font-ui text-xs text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
					>
						{pdfState === "done" ? <CheckIcon className="size-3 text-primary" /> : <FileDownIcon className="size-3" />}
						{pdfState === "busy" ? (zh ? "排版中…" : "Laying out…") : pdfState === "error" ? (zh ? "重试 PDF" : "Retry PDF") : zh ? "导出 PDF" : "Export PDF"}
					</button>
					{pdfState === "done" && pdfPath ? (
						<button
							type="button"
							data-testid="organize-export-pdf-reveal"
							onClick={() => {
								const bridge = (window as unknown as { lh?: { revealExport?: (target: string) => Promise<boolean> } }).lh;
								void bridge?.revealExport?.(pdfPath);
							}}
							title={pdfPath}
							className="cursor-pointer rounded-sm px-1.5 py-1 font-ui text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
						>
							{zh ? "显示文件" : "Show file"}
						</button>
					) : null}
					<button
						type="button"
						data-testid="organize-save-shelf-btn"
						disabled={savingAsset || !state.finalDoc.trim()}
						onClick={() => {
							const md = buildExportMarkdown({
								title: state.exportTitle,
								finalDoc: state.finalDoc,
								learnerDraft: state.learnerDraft,
								selectedMaterials,
							});
							onSaveToShelf(md, state.exportTitle);
						}}
						className="flex cursor-pointer items-center gap-1 rounded-sm bg-primary px-2.5 py-1 font-ui text-xs font-medium text-primary-foreground transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
					>
						{savedAssetOk ? <CheckIcon className="size-3" /> : <FileDownIcon className="size-3" />}
						{savedAssetOk
							? zh
								? "已存资料库"
								: "Saved"
							: savingAsset
								? zh
									? "保存中…"
									: "Saving…"
								: zh
									? "存资料库"
									: "Save to Shelf"}
					</button>
				</div>
			</div>

			{/* Dual-column Compare & Co-Edit */}
			<div
				className={cn(
					"grid min-h-0 flex-1 grid-cols-1 divide-y divide-border lg:divide-x lg:divide-y-0",
					refCollapsed ? "lg:grid-cols-1" : "lg:grid-cols-2",
				)}
			>
				{/* Left Column: kept mounted via plain `hidden` wrapper so followUpInput draft & scroll survive folding */}
				<div
					hidden={refCollapsed}
					data-testid="organize-compare-ref-pane"
					className={cn(
						"min-h-0 flex-col overflow-hidden",
						refCollapsed ? "hidden" : "flex",
					)}
				>
					<div className="flex items-center justify-between border-b border-border/60 px-4 py-1.5">
						<span className="font-ui text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
							{zh ? "参考对照与修订" : "Reference & Refinement"}
						</span>
						{!refCollapsed && (
							<button
								type="button"
								data-testid="organize-compare-ref-toggle"
								onClick={() => setRefCollapsed(true)}
								aria-label={zh ? "收起参考栏" : "Collapse reference rail"}
								className="flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 font-ui text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
							>
								<PanelLeftCloseIcon className="size-3" />
								{zh ? "收起" : "Hide"}
							</button>
						)}
					</div>

					<OverlayScrollArea thumbClassName="rounded-[2px]" className="min-h-0 flex-1">
						<div className="flex flex-col gap-4 p-4">
							{state.learnerDraft && (
								<div className="rounded-sm border border-border/80 bg-card/50 p-3">
									<div className="mb-1.5 font-ui text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
										{zh ? "我的初始脉络" : "My Initial Synthesis"}
									</div>
									<p className="whitespace-pre-wrap font-ui text-xs leading-relaxed text-foreground">
										{state.learnerDraft}
									</p>
								</div>
							)}

							<div className="rounded-sm border border-border bg-card p-3.5">
								<div className="mb-2 flex items-center justify-between gap-2">
									<span className="font-ui text-[11px] font-medium uppercase tracking-wider text-primary">
										{zh ? "老师结构化草稿" : "Teacher Structured Draft"}
									</span>
									{teacherDraft.trim() && (
										<button
											type="button"
											onClick={() => onUpdateFinalDoc(teacherDraft)}
											className="cursor-pointer rounded-sm px-1.5 py-0.5 font-ui text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
										>
											{zh ? "覆盖到右侧终稿" : "Copy to editor"}
										</button>
									)}
								</div>
								{teacherDraft.trim() ? (
									<div className="text-xs">
										<ToolContentResponse>{teacherDraft}</ToolContentResponse>
									</div>
								) : (
									<p className="font-ui text-xs text-muted-foreground">
										{busy
											? zh
												? "老师正在生成结构化草稿…"
												: "Generating structured draft…"
											: zh
												? "暂无老师草稿，你可以在右侧直接起草，或在下方发一句让老师补充。"
												: "No teacher draft yet — write directly on the right or ask below."}
									</p>
								)}
							</div>

							{latestRefinement && latestRefinement !== teacherDraft && (
								<div className="rounded-sm border border-primary/40 bg-primary/5 p-3.5">
									<div className="mb-1.5 flex items-center justify-between">
										<span className="font-ui text-[11px] font-medium uppercase tracking-wider text-primary">
											{zh ? "最新对照修订建议" : "Latest Refinement Patch"}
										</span>
										<button
											type="button"
											onClick={() =>
												onUpdateFinalDoc(
													state.finalDoc.trim()
														? `${state.finalDoc.trim()}\n\n${latestRefinement}`
														: latestRefinement,
												)
											}
											className="cursor-pointer rounded-sm px-1.5 py-0.5 font-ui text-[11px] text-primary hover:bg-primary/10"
										>
											{zh ? "追加到终稿" : "Append to doc"}
										</button>
										{/* Owner 2026-11-29: appending stacks every round of推敲 into the product,
										    which then has to be cleaned by hand. Replacing is the common case — the new
										    refinement IS the draft now — so it gets its own button. */}
										<button
											type="button"
											data-testid="organize-replace-final-btn"
											title={zh ? "用这条修订整段替换终稿（旧内容不保留）" : "Replace the whole doc with this patch"}
											onClick={() => onUpdateFinalDoc(latestRefinement)}
											className="ml-1.5 cursor-pointer rounded-sm border border-primary/50 px-1.5 py-0.5 font-ui text-[11px] text-primary transition-colors hover:bg-primary/10"
										>
											{zh ? "覆盖终稿" : "Replace doc"}
										</button>
									</div>
									<div className="text-xs">
										<ToolContentResponse>{latestRefinement}</ToolContentResponse>
									</div>
								</div>
							)}
						</div>
					</OverlayScrollArea>

					{/* Compact refinement input */}
					<div className="border-t border-border bg-card/30 p-3">
						<div className="flex flex-col gap-2">
							<textarea
								data-testid="organize-compare-followup-input"
								value={followUpInput}
								onChange={(e) => updateFollowUpInput(e.target.value)}
								onKeyDown={(e) => {
									if (e.nativeEvent.isComposing) return;
									if (
										primaryDictation &&
										actionForBinding(eventBinding(e.nativeEvent)) === "toggle-dictation"
									) {
										e.preventDefault();
										e.stopPropagation();
										if (primaryDictation.blocked || compacting) return;
										primaryDictation.toggle();
										return;
									}
									if (
										e.key === "Escape" &&
										(primaryDictation?.active || isDictationActive())
									) {
										controller?.claimEscape(e);
										e.preventDefault();
										e.stopPropagation();
										primaryDictation?.cancel();
										return;
									}
									if (
										e.key === "Enter" &&
										(!e.shiftKey || e.metaKey || e.ctrlKey)
									) {
										e.preventDefault();
										void submitFollowUp();
									}
								}}
								rows={2}
								placeholder={
									zh
										? "让老师对照修改（如：把两个易混概念补成对比表）"
										: "Ask teacher to refine (e.g. turn boundaries into a comparison table)"
								}
								className="field-sizing-content lh-input max-h-36 min-h-[42px] w-full resize-none rounded-sm border border-border bg-background px-2.5 py-1.5 text-foreground outline-none focus:border-primary/70"
							/>
							<div className="flex items-center justify-between gap-2">
								{primaryDictation ? (
									<OrganizeDictationBar
										dictation={primaryDictation}
										disabled={compacting}
									/>
								) : (
									<span className="font-ui text-[10px] text-muted-foreground">
										{zh ? "↵ 修订 · ⇧↵ 换行" : "↵ refine · ⇧↵ newline"}
									</span>
								)}
								<button
									type="button"
									data-testid="organize-compare-send-btn"
									aria-label={
										followUpAction === "stop"
											? zh
												? "停止生成"
												: "Stop"
											: zh
												? "发送修订"
												: "Refine"
									}
									disabled={compacting || followUpAction === "none"}
									onClick={() => void submitFollowUp()}
									className={cn(
										"flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-sm px-2.5 font-ui text-xs font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-40",
										followUpAction === "stop"
											? "border border-border bg-secondary text-foreground hover:bg-accent"
											: "bg-primary text-primary-foreground",
									)}
								>
									{followUpAction === "stop" ? (
										<>
											<SquareIcon className="size-3" />
											{zh ? "停止" : "Stop"}
										</>
									) : (
										<>
											<SendHorizontalIcon className="size-3.5" />
											{zh ? "修订" : "Refine"}
										</>
									)}
								</button>
							</div>
						</div>
					</div>
				</div>

				{/* Right Column: Editable Final Document */}
				<div className="flex min-h-0 flex-col overflow-hidden bg-background">
					<div className="flex items-center justify-between border-b border-border/60 px-4 py-1.5">
						<div className="flex items-center gap-2">
							{refCollapsed && (
								<button
									type="button"
									data-testid="organize-compare-ref-toggle"
									onClick={() => setRefCollapsed(false)}
									aria-label={zh ? "展开参考栏" : "Show reference rail"}
									className="flex cursor-pointer items-center gap-1 rounded-sm border border-border/80 bg-card px-1.5 py-0.5 font-ui text-[11px] text-foreground transition-colors hover:bg-accent"
								>
									<PanelLeftOpenIcon className="size-3" />
									{zh ? "参考对照" : "Reference"}
								</button>
							)}
							<div className="flex items-center gap-1.5 font-ui text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
								<PenLineIcon className="size-3" />
								{zh ? "可编辑终稿（Markdown）" : "Editable Final Note (Markdown)"}
							</div>
						</div>
						<div className="flex items-center gap-1">
							<button
								type="button"
								onClick={() => setEditorMode("edit")}
								className={cn(
									"cursor-pointer rounded-sm px-2 py-0.5 font-ui text-[11px] transition-colors",
									editorMode === "edit"
										? "bg-accent font-medium text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{zh ? "编辑" : "Edit"}
							</button>
							<button
								type="button"
								onClick={() => setEditorMode("preview")}
								className={cn(
									"cursor-pointer rounded-sm px-2 py-0.5 font-ui text-[11px] transition-colors",
									editorMode === "preview"
										? "bg-accent font-medium text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{zh ? "预览" : "Preview"}
							</button>
						</div>
					</div>

					{editorMode === "edit" ? (
						<textarea
							data-testid="organize-final-editor"
							value={state.finalDoc}
							onChange={(e) => onUpdateFinalDoc(e.target.value)}
							placeholder={
								zh
									? "在这里直接修订你的最终整理稿，改好后点右上角「存资料库」或「导出 .md」。"
									: "Edit your final structured note here, then save to shelf or export .md."
							}
							className="min-h-0 flex-1 resize-none bg-background p-4 font-mono text-xs leading-relaxed text-foreground outline-none"
						/>
					) : (
						<OverlayScrollArea thumbClassName="rounded-[2px]" className="min-h-0 flex-1">
							<div className="p-4 text-sm">
								<ToolContentResponse>
									{state.finalDoc.trim() || (zh ? "_(暂无正文)_" : "_(Empty)_")}
								</ToolContentResponse>
							</div>
						</OverlayScrollArea>
					)}
				</div>
			</div>
		</motion.div>
	);
}
