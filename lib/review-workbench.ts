/**
 * Pure data model, waterfall collision placement, and turn payload builder
 * for the Salorina 0.8 Review (复盘) Workbench.
 *
 * Zero DOM or React dependencies so every invariant (tree grouping, viewport
 * clamping + preview flip, context-budgeted prompt assembly) is unit-tested.
 */

import type { AssetListItem, ChatListItem } from "@/src/core";
import { UNATTRIBUTED_PREFIX } from "@/lib/session-label";

export type ReviewRailCategory = "notes" | "lessons" | "visuals" | "external";

export interface ReviewMaterialLeaf {
	id: string;
	category: ReviewRailCategory;
	groupKey: string;
	groupLabel: string;
	title: string;
	subtitle: string;
	preview: string;
	sourceKind: "asset" | "chat" | "external";
	/** Underlying record id when sourceKind is asset or chat. */
	refId: string;
	/** Inline content for externally dropped files (or preloaded preview). */
	inlineContent?: string;
	/** Data URL when the external file is an image. */
	imageDataUrl?: string;
	mimeType?: string;
	updatedAt: string;
}

export interface ReviewMaterialGroup {
	key: string;
	label: string;
	items: ReviewMaterialLeaf[];
}

export interface ReviewRailBucket {
	category: ReviewRailCategory;
	groups: ReviewMaterialGroup[];
	total: number;
}

export interface DeskMaterial {
	id: string;
	title: string;
	category: ReviewRailCategory;
	sourceKind: "asset" | "chat" | "external";
	refId: string;
	/** Loaded markdown/plain text body (for notes, chats, text files). */
	content: string;
	/** Image data URL when viewing a dragged/pasted handwritten draft or figure. */
	imageDataUrl?: string;
	loading?: boolean;
	error?: string;
	/** Highlighted anchor block index (set when jumping back from TutorMargin). */
	activeBlockIndex?: number | null;
}

export interface AnchoredPrompt {
	mode: "ask" | "explain";
	materialId: string;
	materialTitle: string;
	excerpt: string;
	blockIndex: number;
}

export interface AttachedContextSource {
	id: string;
	title: string;
	sourceKind: "asset" | "chat" | "external";
	refId: string;
	summary?: string;
	enabled: boolean;
}

export interface ExternalDraftInput {
	id: string;
	title: string;
	content?: string;
	imageDataUrl?: string;
	mimeType?: string;
	updatedAt: string;
}

const VISUAL_KINDS = new Set(["demo", "visual", "image", "chart", "geometry", "surface3d"]);

function shortDate(iso: string): string {
	return iso ? iso.slice(0, 10) : "";
}

function clipText(text: string, max: number): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Assemble the 4 top-rail buckets (notes, lessons, visuals, external), each
 * containing collapsible nested groups of material leaves.
 */
export function buildReviewMaterialTree(input: {
	assets: readonly AssetListItem[];
	chats: readonly ChatListItem[];
	externalFiles: readonly ExternalDraftInput[];
	courseId?: string | null;
	currentChatId?: string;
}): Record<ReviewRailCategory, ReviewRailBucket> {
	const buckets: Record<ReviewRailCategory, Map<string, ReviewMaterialGroup>> = {
		notes: new Map(),
		lessons: new Map(),
		visuals: new Map(),
		external: new Map(),
	};

	const pushLeaf = (leaf: ReviewMaterialLeaf) => {
		const map = buckets[leaf.category];
		let group = map.get(leaf.groupKey);
		if (!group) {
			group = { key: leaf.groupKey, label: leaf.groupLabel, items: [] };
			map.set(leaf.groupKey, group);
		}
		group.items.push(leaf);
	};

	const courseId = input.courseId?.trim() || null;

	// 1. Assets → split into notes (brief / note / card / etc.) vs visuals (demo / figure / image)
	// COURSE SCOPE (owner decision 2026-11-28): "本课的前置材料" must really mean
	// this course. Assets that carry no courseId are NOT inherited, and with no
	// courseId at all the section stays empty instead of degrading into the whole
	// library (`/api/chats` returns every session on the machine, and the dev DB
	// alone has 172 of them).
	const filteredAssets = [...input.assets]
		.filter((a) => !courseId || !a.courseId || a.courseId === courseId)
		.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

	for (const asset of filteredAssets) {
		const isVisual = VISUAL_KINDS.has(asset.kind) || asset.format === "png" || asset.format === "svg" || asset.format === "html";
		const category: ReviewRailCategory = isVisual ? "visuals" : "notes";
		const groupKey = `${category}:${asset.kind}`;
		const groupLabel = asset.kind;
		pushLeaf({
			id: `asset:${asset.id}`,
			category,
			groupKey,
			groupLabel,
			title: asset.title || "Untitled",
			subtitle: `${asset.format.toUpperCase()} · ${shortDate(asset.createdAt)}`,
			preview: asset.tags?.length ? `${asset.title} (${asset.tags.join(", ")})` : `${asset.title} · ${asset.kind} (${asset.format})`,
			sourceKind: "asset",
			refId: asset.id,
			updatedAt: asset.createdAt,
		});
	}

	// 2. Prior lessons in the same course (excluding current review session)
	const filteredChats = [...input.chats]
		.filter((c) => c.id !== input.currentChatId)
		.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
		.slice(0, 24);

	for (const chat of filteredChats) {
		const typeKey = chat.courseType ?? (chat.kind === "practice" ? "practice" : "teach");
		// Owner decision 2026-11-28 (option 3): loose but labelled. A session with no
		// course membership (or one from another course) still appears — cross-subject
		// brainstorming is a legitimate skill — but it can never pass for this course's
		// own lecture.
		const unowned = !chat.courseId || chat.courseId !== courseId;
		const leafTitle = unowned
			? `${UNATTRIBUTED_PREFIX}${chat.title || "Untitled lesson"}`
			: chat.title || "Untitled lesson";
		pushLeaf({
			id: `chat:${chat.id}`,
			category: "lessons",
			groupKey: `lessons:${unowned ? "unfiled" : typeKey}`,
			groupLabel: unowned ? "未归属" : typeKey,
			title: leafTitle,
			subtitle: `${chat.messageCount} msgs · ${shortDate(chat.updatedAt)}`,
			preview: `${leafTitle} · ${typeKey} (${shortDate(chat.updatedAt)})`,
			sourceKind: "chat",
			refId: chat.id,
			updatedAt: chat.updatedAt,
		});
	}

	// 3. Externally dropped / pasted files
	for (const ext of input.externalFiles) {
		const isImg = Boolean(ext.imageDataUrl);
		pushLeaf({
			id: `ext:${ext.id}`,
			category: "external",
			groupKey: isImg ? "external:images" : "external:docs",
			groupLabel: isImg ? "images" : "documents",
			title: ext.title,
			subtitle: isImg ? "Image draft" : "Text / Markdown",
			preview: ext.content ? clipText(ext.content, 120) : `${ext.title} (image)`,
			sourceKind: "external",
			refId: ext.id,
			inlineContent: ext.content,
			imageDataUrl: ext.imageDataUrl,
			mimeType: ext.mimeType,
			updatedAt: ext.updatedAt,
		});
	}

	const finalize = (category: ReviewRailCategory): ReviewRailBucket => {
		const groups = Array.from(buckets[category].values());
		const total = groups.reduce((acc, g) => acc + g.items.length, 0);
		return { category, groups, total };
	};

	return {
		notes: finalize("notes"),
		lessons: finalize("lessons"),
		visuals: finalize("visuals"),
		external: finalize("external"),
	};
}

export interface ReviewWorkbenchError {
	message: string;
	headline: string;
	detail?: string;
}

export interface WaterfallPreviewClampInput {
	rowTop: number;
	panelTop: number;
	panelHeight: number;
	previewHeight?: number;
	viewportHeight?: number;
	margin?: number;
}

/**
 * Clamp the vertical offset of a waterfall hover preview card against both the
 * waterfall panel bounds and the bottom edge of the viewport.
 */
export function clampWaterfallPreviewTop(input: WaterfallPreviewClampInput): number {
	const previewHeight = input.previewHeight ?? 240;
	const margin = input.margin ?? 12;
	const raw = input.rowTop - input.panelTop;
	const panelMaxTop = Math.max(0, input.panelHeight - previewHeight);
	const viewportMaxTop =
		typeof input.viewportHeight === "number"
			? Math.max(0, input.viewportHeight - margin - previewHeight - input.panelTop)
			: panelMaxTop;
	const maxTop = Math.min(panelMaxTop, viewportMaxTop);
	return Math.round(Math.min(Math.max(0, raw), maxTop));
}

/**
 * Precedence for the TutorMargin primary action button / Enter submit across
 * idle, busy, active-dictation, and stop states (matches Composer & Organize).
 */
export function enterReviewMarginAction(state: {
	busy: boolean;
	hasDraft: boolean;
	dictationActive: boolean;
	hasStop: boolean;
}): "stop" | "send" | "none" {
	const canSend = state.hasDraft || state.dictationActive;
	if (state.busy) {
		if (canSend) return "send";
		return state.hasStop ? "stop" : "none";
	}
	return canSend ? "send" : "none";
}

export interface WaterfallPlacementInput {
	anchorLeft: number;
	anchorRight: number;
	viewportWidth: number;
	panelWidth: number;
	previewWidth: number;
	margin?: number;
}

export interface WaterfallPlacement {
	/** Clamped viewport-relative left coordinate for the waterfall panel. */
	panelLeft: number;
	/** Which side of the waterfall panel the hover preview card should open on. */
	previewSide: "right" | "left";
}

/**
 * Compute collision-safe coordinates for a top-rail waterfall dropdown and its
 * side preview card so right-edge triggers compensate leftward and flip the
 * preview card to the left instead of overflowing the viewport.
 */
export function computeWaterfallPlacement(input: WaterfallPlacementInput): WaterfallPlacement {
	const margin = input.margin ?? 12;
	const maxLeft = Math.max(margin, input.viewportWidth - input.panelWidth - margin);
	const rawLeft = input.anchorLeft;
	const panelLeft = Math.min(Math.max(rawLeft, margin), maxLeft);

	const spaceOnRight = input.viewportWidth - (panelLeft + input.panelWidth) - margin;
	const spaceOnLeft = panelLeft - margin;
	const previewSide: "right" | "left" =
		spaceOnRight >= input.previewWidth || spaceOnRight >= spaceOnLeft ? "right" : "left";

	return { panelLeft, previewSide };
}

const MAX_PAYLOAD_CHARS = 1800;

/**
 * Format a compact, context-budgeted user turn payload for the review tutor.
 * Includes the user's question, optional point-to-ask anchor (ask / explain),
 * and an index of enabled context sources (never dumping full documents).
 */
export function formatReviewTurnPayload(input: {
	text?: string;
	anchor?: AnchoredPrompt | null;
	attachedSources: readonly AttachedContextSource[];
	locale?: "zh-CN" | "en";
}): string {
	const zh = input.locale !== "en";
	const lines: string[] = [];

	if (input.anchor) {
		const modeLabel =
			input.anchor.mode === "ask"
				? zh
					? "【复盘 · 问问（请先反问考我一步）】"
					: "[Review · Quiz me on this step]"
				: zh
					? "【复盘 · 讲讲（请直击这里的跳步与前提）】"
					: "[Review · Explain this step]";
		lines.push(modeLabel);
		lines.push(
			zh
				? `指向材料：《${input.anchor.materialTitle}》第 ${input.anchor.blockIndex + 1} 段`
				: `Pointed at: "${input.anchor.materialTitle}" (block #${input.anchor.blockIndex + 1})`,
		);
		lines.push(`> ${clipText(input.anchor.excerpt, 360)}`);
	}

	const userText = input.text?.trim();
	if (userText) {
		lines.push(userText);
	} else if (input.anchor) {
		lines.push(
			input.anchor.mode === "ask"
				? zh
					? "针对我指的这一处，请你问我一个关键问题来检验我有没有真懂。"
					: "Ask me one sharp question on this excerpt to test whether I really understand it."
				: zh
					? "我卡在指着的这一处了，请结合我之前的课和材料给我讲透这里。"
					: "I'm stuck on this excerpt — walk me through it using my prior lessons and materials.",
		);
	}

	const activeSources = input.attachedSources.filter((s) => s.enabled);
	if (activeSources.length > 0) {
		lines.push("");
		lines.push(zh ? "已挂接上下文源（按需用 shelf 或结合旧课查看，勿瞎猜）：" : "Attached context sources (inspect via shelf as needed):");
		for (const src of activeSources.slice(0, 8)) {
			const tag = src.sourceKind === "asset" ? `asset:${src.refId}` : src.sourceKind === "chat" ? `chat:${src.refId}` : "external";
			const note = src.summary ? ` — ${clipText(src.summary, 80)}` : "";
			lines.push(`- [${tag}] ${src.title}${note}`);
		}
	}

	const joined = lines.join("\n").trim();
	return joined.length > MAX_PAYLOAD_CHARS ? `${joined.slice(0, MAX_PAYLOAD_CHARS - 1)}…` : joined;
}

/** Split markdown/text into addressable blocks for point-to-ask anchoring. */
export function splitDeskBlocks(content: string): string[] {
	const normalized = content.replace(/\r\n/g, "\n").trim();
	if (!normalized) return [];
	const blocks: string[] = [];
	const lines = normalized.split("\n");
	let buf: string[] = [];
	let inFence = false;

	const flush = () => {
		const text = buf.join("\n").trim();
		if (text) blocks.push(text);
		buf = [];
	};

	for (const line of lines) {
		if (/^\s*(`{3,}|~{3,})/.test(line)) {
			inFence = !inFence;
			buf.push(line);
			continue;
		}
		if (!inFence && line.trim() === "") {
			flush();
			continue;
		}
		buf.push(line);
	}
	flush();
	return blocks;
}
