"use client";

import { SESSION_MEMBERSHIP_EVENT } from "@/lib/session-label";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BranchWaterfallRail } from "@/components/review/branch-waterfall";
import { CornerDeck, type CornerCard } from "@/components/review/corner-deck";
import { DeskSurface } from "@/components/review/desk-surface";
import { TutorMargin, type ReviewMarginMessage } from "@/components/review/tutor-margin";
import { joinDictation, type Dictation } from "@/components/dictation";
import {
	buildReviewMaterialTree,
	formatReviewTurnPayload,
	type AnchoredPrompt,
	type AttachedContextSource,
	type DeskMaterial,
	type ExternalDraftInput,
	type ReviewMaterialLeaf,
	type ReviewWorkbenchError,
} from "@/lib/review-workbench";
import type { ActiveReviewDeck } from "@/lib/review-deck-state";
import { useLocale } from "@/lib/i18n/locale-context";
import type { AssetListItem, ChatListItem } from "@/src/core";

export type { ReviewWorkbenchError };

/** The tutor margin's dictation destination: one shared recorder, addressed so
 *  margin speech never leaks into the main composer's draft. */
export const REVIEW_MARGIN_DESTINATION = "review-margin";

/**
 * Scope the page's raw `useDictation` controller to the tutor margin
 * (`"review-margin"`). Mirrors `components/organize/organize-dictation.tsx`:
 * `toggleFor` starts capture on the margin destination, `finishFor` flushes
 * the spoken tail into it, and a run owned by another destination keeps this
 * bar idle + blocked instead of stealing it.
 */
export function toReviewMarginDictation(raw: Dictation, append: (text: string) => void): Dictation {
	const owns = raw.destinationId === REVIEW_MARGIN_DESTINATION;
	const blocked = raw.active && !owns;
	// Explicit surface, no `...raw` spread (F5): the raw `stop`/`toggleFor`/
	// `finishFor` act on WHATEVER destination records, so leaking them would
	// let the margin stop another surface's speech. Everything here is
	// owns/blocked-guarded and routed through the `review-margin` destination.
	return {
		destinationId: REVIEW_MARGIN_DESTINATION,
		phase: owns ? raw.phase : "idle",
		active: owns && raw.active,
		blocked,
		error: owns ? raw.error : null,
		levelRef: raw.levelRef,
		toggle: () => {
			if (blocked) return;
			// B1 (R2 reviewer): `owns` stays true after a run ends because the raw
			// controller never resets `destinationId` (dictation.tsx:555). A bare
			// `raw.toggle()` then means `toggleFor()` → `start(undefined)` →
			// `{id:"main"}`, so a SECOND dictation in the review session would
			// record into the hidden main composer. Only an ACTIVE owned run may
			// be toggled off; anything else re-claims the margin destination.
			if (owns && raw.active) raw.toggle();
			else raw.toggleFor({ id: REVIEW_MARGIN_DESTINATION, append });
		},
		finish: () => (owns ? raw.finishFor(REVIEW_MARGIN_DESTINATION) : Promise.resolve()),
		cancel: () => {
			if (owns) raw.cancel();
		},
		stop: () => {
			if (owns) raw.stop();
		},
		toggleFor: () => {
			if (!blocked) raw.toggleFor({ id: REVIEW_MARGIN_DESTINATION, append });
		},
		finishFor: () => (owns ? raw.finishFor(REVIEW_MARGIN_DESTINATION) : Promise.resolve()),
		clearError: () => {
			if (owns) raw.clearError();
		},
	};
}

export interface ReviewWorkbenchProps {
	chatId: string;
	courseId?: string;
	messages: readonly ReviewMarginMessage[];
	busy: boolean;
	compacting?: boolean;
	activeReviewDeck: ActiveReviewDeck | null;
	/** Returns the host's verdict: `false` means the interjection was refused
	 *  (chat.tsx `prepareText`), so the margin keeps its draft (R2 item 6). */
	onSendText: (text: string) => unknown;
	onSubmitReviewDeck: (formatted: string) => void;
	/** REV-1: page-owned `review-margin`-scoped dictation controller. */
	dictation?: Dictation;
	/** REV-2: abort the in-flight turn from the margin composer. */
	onStop?: () => void;
	error?: ReviewWorkbenchError | null;
	preparationError?: string | null;
	retryable?: boolean;
	onRetryFailedTurn?: () => void;
	onDismissError?: () => void;
	/** REV-1 bridge: the host's scoped dictation appends through this ref, so
	 *  speech lands in the same draft the composer, folding and submit use. */
	marginDraftAppendRef?: { current: ((text: string) => void) | null };
	/** Bumped when the learner jumps back to the bottom of the session: the tutor margin
	 *  un-collapses itself, so returning to the live edge also returns the desk to full
	 *  width (owner 2026-11-29). A counter, not a boolean, so every jump re-fires. */
	expandMarginToken?: number;
}

/**
 * Full Review (复盘) workbench orchestrating:
 * - Top spine rail + 2px-chamfer SVG branch waterfall (collision-clamped)
 * - Left 68% DeskSurface (empty material overview + reading + point-to-ask)
 * - Right 32% TutorMargin (independent question box + context chips + transcript)
 * - Bottom-right CornerDeck (quiet flashcard stack)
 */
export function ReviewWorkbench({
	chatId,
	courseId,
	messages,
	busy,
	compacting = false,
	activeReviewDeck,
	onSendText,
	onSubmitReviewDeck,
	dictation,
	onStop,
	error,
	preparationError,
	retryable,
	onRetryFailedTurn,
	onDismissError,
	marginDraftAppendRef,
	expandMarginToken,
}: ReviewWorkbenchProps) {
	const { locale } = useLocale();

	const [assets, setAssets] = useState<AssetListItem[]>([]);
	const [chats, setChats] = useState<ChatListItem[]>([]);
	const [queueCards, setQueueCards] = useState<CornerCard[]>([]);
	const [externalFiles, setExternalFiles] = useState<ExternalDraftInput[]>([]);
	const [deskMaterials, setDeskMaterials] = useState<DeskMaterial[]>([]);
	const [activeMaterialId, setActiveMaterialId] = useState<string | null>(null);
	const [attachedSources, setAttachedSources] = useState<AttachedContextSource[]>([]);
	const [marginCollapsed, setMarginCollapsed] = useState(false);
	// "回到当前" = full desk. The jump button bumps the token; the rail expands itself
	// rather than the parent reaching into this component's layout.
	useEffect(() => {
		if (expandMarginToken === undefined) return;
		setMarginCollapsed(false);
	}, [expandMarginToken]);
	/** REV-1 / draft lifting (M2): the tutor margin's draft lives HERE so
	 *  dictation (`append`), folding (the composer stays mounted) and submit
	 *  all share ONE buffer. A ref mirrors it because a dictation flush lands
	 *  synchronously inside the finish() await — before React commits the new
	 *  value — and a submit must never send the pre-flush text. */
	const [marginDraft, setMarginDraftState] = useState("");
	const marginDraftRef = useRef("");
	const setMarginDraft = useCallback((value: string) => {
		marginDraftRef.current = value;
		setMarginDraftState(value);
	}, []);
	const readMarginDraft = useCallback(() => marginDraftRef.current, []);
	const appendToMarginDraft = useCallback(
		(text: string) => {
			setMarginDraft(joinDictation(marginDraftRef.current, text));
		},
		[setMarginDraft],
	);

	// Auto-unfold the margin when margin dictation becomes active while collapsed
	useEffect(() => {
		if (dictation?.active && marginCollapsed) setMarginCollapsed(false);
	}, [dictation?.active, marginCollapsed]);

	// Publish the appender for the page's `review-margin` dictation controller,
	// and drop it on unmount (F3): a late flush must never write into a dead draft.
	useEffect(() => {
		if (!marginDraftAppendRef) return;
		marginDraftAppendRef.current = appendToMarginDraft;
		return () => {
			if (marginDraftAppendRef.current === appendToMarginDraft) marginDraftAppendRef.current = null;
		};
	}, [marginDraftAppendRef, appendToMarginDraft]);

	const fileInputRef = useRef<HTMLInputElement>(null);

	// Course membership can change elsewhere (rail "移动到课程"). This tree is built
	// from a snapshot, so a moved session would keep its old 未归属 mark until reload.
	const [membershipRevision, setMembershipRevision] = useState(0);
	useEffect(() => {
		const bump = () => setMembershipRevision((n) => n + 1);
		window.addEventListener(SESSION_MEMBERSHIP_EVENT, bump);
		return () => window.removeEventListener(SESSION_MEMBERSHIP_EVENT, bump);
	}, []);

	// Fetch course assets, prior lessons, and review queue on mount / courseId change
	useEffect(() => {
		let alive = true;
		const qs = courseId ? `?courseId=${encodeURIComponent(courseId)}` : "";
		Promise.all([
			fetch(`/api/assets${qs}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
			fetch("/api/chats", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
			fetch(`/api/review${qs}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
		]).then(([assetRes, chatRes, reviewRes]) => {
			if (!alive) return;
			if (assetRes && Array.isArray((assetRes as { assets?: unknown }).assets)) {
				setAssets((assetRes as { assets: AssetListItem[] }).assets);
			}
			if (chatRes && Array.isArray((chatRes as { chats?: unknown }).chats)) {
				setChats((chatRes as { chats: ChatListItem[] }).chats);
			}
			if (reviewRes && Array.isArray((reviewRes as { items?: unknown }).items)) {
				const raw = (reviewRes as { items: Array<{ id: string; prompt: string; hint?: string; chatTitle?: string }> }).items;
				setQueueCards(
					raw.slice(0, 12).map((item) => ({
						id: `queue:${item.id}`,
						front: item.prompt,
						back: item.hint || `来自《${item.chatTitle ?? "旧课"}》— 试着在脑中复述关键前提与推导步骤。`,
						source: "queue" as const,
					})),
				);
			}
		});
		return () => {
			alive = false;
		};
	}, [courseId, membershipRevision]);

	const buckets = useMemo(
		() =>
			buildReviewMaterialTree({
				assets,
				chats,
				externalFiles,
				courseId,
				currentChatId: chatId,
			}),
		[assets, chats, externalFiles, courseId, chatId],
	);

	const allLeaves = useMemo(() => {
		const list: ReviewMaterialLeaf[] = [];
		for (const b of [buckets.notes, buckets.external, buckets.lessons, buckets.visuals]) {
			for (const g of b.groups) list.push(...g.items);
		}
		return list;
	}, [buckets]);

	const leafById = useMemo(() => new Map(allLeaves.map((l) => [l.id, l])), [allLeaves]);
	const openedIds = useMemo(() => new Set(deskMaterials.map((m) => m.id)), [deskMaterials]);

	const ensureAttachedSource = useCallback((leaf: Pick<ReviewMaterialLeaf, "id" | "title" | "sourceKind" | "refId" | "preview">) => {
		setAttachedSources((prev) => {
			if (prev.some((s) => s.id === leaf.id)) return prev;
			return [
				...prev,
				{
					id: leaf.id,
					title: leaf.title,
					sourceKind: leaf.sourceKind,
					refId: leaf.refId,
					summary: leaf.preview,
					enabled: true,
				},
			];
		});
	}, []);

	const openLeafOnDesk = useCallback(
		(leaf: ReviewMaterialLeaf) => {
			ensureAttachedSource(leaf);
			setActiveMaterialId(leaf.id);

			setDeskMaterials((prev) => {
				if (prev.some((m) => m.id === leaf.id)) return prev;
				return [
					...prev,
					{
						id: leaf.id,
						title: leaf.title,
						category: leaf.category,
						sourceKind: leaf.sourceKind,
						refId: leaf.refId,
						content: leaf.inlineContent ?? "",
						imageDataUrl: leaf.imageDataUrl,
						loading: leaf.sourceKind !== "external",
					},
				];
			});

			if (leaf.sourceKind === "external") return;

			if (leaf.sourceKind === "asset") {
				fetch(`/api/assets/${encodeURIComponent(leaf.refId)}`, { cache: "no-store" })
					.then((r) => (r.ok ? r.json() : null))
					.then((data) => {
						const asset = (data as { asset?: { content?: string; format?: string } } | null)?.asset;
						const content = asset?.content ?? "";
						const isImage = asset?.format === "png" || content.startsWith("data:image/");
						setDeskMaterials((prev) =>
							prev.map((m) =>
								m.id === leaf.id
									? {
											...m,
											loading: false,
											content: isImage ? "" : content || leaf.preview,
											imageDataUrl: isImage ? content : undefined,
										}
									: m,
							),
						);
					})
					.catch(() => {
						setDeskMaterials((prev) =>
							prev.map((m) => (m.id === leaf.id ? { ...m, loading: false, error: "Could not load asset." } : m)),
						);
					});
				return;
			}

			// Prior lesson transcript → fetch and render concise readable digest
			fetch(`/api/chats/${encodeURIComponent(leaf.refId)}`, { cache: "no-store" })
				.then((r) => (r.ok ? r.json() : null))
				.then((data) => {
					const record = (data as { chat?: { messages?: Array<{ role?: string; content?: unknown }> } } | null)?.chat;
					const lines: string[] = [];
					for (const msg of (record?.messages ?? []).slice(-16)) {
						if (msg.role !== "assistant" && msg.role !== "user") continue;
						const text =
							typeof msg.content === "string"
								? msg.content
								: Array.isArray(msg.content)
									? msg.content
											.map((p) => (p && typeof p === "object" && (p as { type?: string }).type === "text" ? String((p as { text?: string }).text ?? "") : ""))
											.filter(Boolean)
											.join("\n")
									: "";
						if (!text.trim()) continue;
						lines.push(`**${msg.role === "assistant" ? "老师" : "我"}**\n\n${text.trim()}`);
					}
					setDeskMaterials((prev) =>
						prev.map((m) =>
							m.id === leaf.id
								? {
										...m,
										loading: false,
										content: lines.length > 0 ? lines.join("\n\n") : leaf.preview,
									}
								: m,
						),
					);
				})
				.catch(() => {
					setDeskMaterials((prev) =>
						prev.map((m) => (m.id === leaf.id ? { ...m, loading: false, error: "Could not load prior lesson." } : m)),
					);
				});
		},
		[ensureAttachedSource],
	);

	const ingestExternalFiles = useCallback(
		(files: FileList | File[]) => {
			for (const file of Array.from(files)) {
				const id = `drop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
				const now = new Date().toISOString();
				if (file.type.startsWith("image/")) {
					const reader = new FileReader();
					reader.onload = () => {
						const dataUrl = typeof reader.result === "string" ? reader.result : "";
						if (!dataUrl) return;
						const ext: ExternalDraftInput = {
							id,
							title: file.name || "pasted-draft.png",
							imageDataUrl: dataUrl,
							mimeType: file.type,
							updatedAt: now,
						};
						setExternalFiles((prev) => [ext, ...prev]);
						openLeafOnDesk({
							id: `ext:${id}`,
							category: "external",
							groupKey: "external:images",
							groupLabel: "images",
							title: ext.title,
							subtitle: "Image draft",
							preview: `${ext.title} (image)`,
							sourceKind: "external",
							refId: id,
							imageDataUrl: dataUrl,
							mimeType: file.type,
							updatedAt: now,
						});
					};
					reader.readAsDataURL(file);
				} else {
					const reader = new FileReader();
					reader.onload = () => {
						const content = typeof reader.result === "string" ? reader.result : "";
						const ext: ExternalDraftInput = {
							id,
							title: file.name || "external-note.md",
							content,
							mimeType: file.type || "text/plain",
							updatedAt: now,
						};
						setExternalFiles((prev) => [ext, ...prev]);
						openLeafOnDesk({
							id: `ext:${id}`,
							category: "external",
							groupKey: "external:docs",
							groupLabel: "documents",
							title: ext.title,
							subtitle: "Text / Markdown",
							preview: content.slice(0, 120),
							sourceKind: "external",
							refId: id,
							inlineContent: content,
							updatedAt: now,
						});
					};
					reader.readAsText(file);
				}
			}
		},
		[openLeafOnDesk],
	);

	// Allow Ctrl+V pasting an image draft directly onto the review desk
	useEffect(() => {
		const onPaste = (e: ClipboardEvent) => {
			const files = e.clipboardData?.files;
			if (!files || files.length === 0) return;
			const images = Array.from(files).filter((f) => f.type.startsWith("image/"));
			if (images.length === 0) return;
			ingestExternalFiles(images);
		};
		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, [ingestExternalFiles]);

	const handlePointAsk = useCallback(
		(anchor: AnchoredPrompt) => {
			if (marginCollapsed) setMarginCollapsed(false);
			const payload = formatReviewTurnPayload({
				anchor,
				attachedSources,
				locale,
			});
			onSendText(payload);
		},
		[attachedSources, locale, marginCollapsed, onSendText],
	);

	const handleDirectSend = useCallback(
		(text: string) => {
			const payload = formatReviewTurnPayload({
				text,
				attachedSources,
				locale,
			});
			return onSendText(payload);
		},
		[attachedSources, locale, onSendText],
	);

	return (
		<div data-testid="review-workbench" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
			<input
				ref={fileInputRef}
				type="file"
				multiple
				accept="image/*,.md,.txt,.tex"
				className="hidden"
				onChange={(e) => {
					if (e.target.files && e.target.files.length > 0) {
						ingestExternalFiles(e.target.files);
						e.target.value = "";
					}
				}}
			/>

			<BranchWaterfallRail
				buckets={buckets}
				openedIds={openedIds}
				onOpenLeaf={openLeafOnDesk}
				onPickExternalFiles={() => fileInputRef.current?.click()}
			/>

			<div className="flex min-h-0 flex-1 overflow-hidden">
				<DeskSurface
					materials={deskMaterials}
					activeMaterialId={activeMaterialId}
					quickPicks={allLeaves}
					onSelectMaterial={setActiveMaterialId}
					onCloseMaterial={(id) => {
						setDeskMaterials((prev) => prev.filter((m) => m.id !== id));
						setActiveMaterialId((cur) => (cur === id ? null : cur));
					}}
					onOpenLeaf={openLeafOnDesk}
					onDropLeafId={(leafId) => {
						const leaf = leafById.get(leafId);
						if (leaf) openLeafOnDesk(leaf);
					}}
					onDropExternalFiles={ingestExternalFiles}
					onPointAsk={handlePointAsk}
					onPickExternalFiles={() => fileInputRef.current?.click()}
				/>

				<TutorMargin
					messages={messages}
					attachedSources={attachedSources}
					busy={busy}
					compacting={compacting}
					collapsed={marginCollapsed}
					onToggleCollapsed={() => setMarginCollapsed((v) => !v)}
					onToggleSource={(id) =>
						setAttachedSources((prev) =>
							prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
						)
					}
					onSendText={handleDirectSend}
					dictation={dictation}
					onStop={onStop}
					error={error}
					preparationError={preparationError}
					retryable={retryable}
					onRetryFailedTurn={onRetryFailedTurn}
					onDismissError={onDismissError}
					draft={marginDraft}
					onDraftChange={setMarginDraft}
					readDraft={readMarginDraft}
					onJumpToAnchor={(materialTitle, blockIndex) => {
						const match = deskMaterials.find((m) => m.title === materialTitle);
						if (!match) return;
						setActiveMaterialId(match.id);
						setDeskMaterials((prev) =>
							prev.map((m) => (m.id === match.id ? { ...m, activeBlockIndex: blockIndex } : m)),
						);
					}}
				/>
			</div>

			<CornerDeck
				activeDeck={activeReviewDeck}
				queueCards={queueCards}
				onSubmitDeck={onSubmitReviewDeck}
			/>
		</div>
	);
}
