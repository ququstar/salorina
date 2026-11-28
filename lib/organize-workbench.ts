/**
 * Pure data model, spoiler-free synthesis state machine, and context-budgeted
 * prompt / export builders for the Salorina 0.8 Organize (整理) Workbench.
 *
 * Zero DOM or React dependencies so every invariant (lecture summary & visual
 * staging, physical spoiler lock before learner draft, morphing side-ask
 * payload, and markdown export) is unit-tested directly.
 */

import type { AssetListItem, ChatListItem } from "@/src/core";

export type OrganizeStage = "selecting" | "learner-draft" | "compare-edit";

export type OrganizeMaterialKind = "lecture" | "visual" | "note" | "external";

export interface OrganizeMaterialItem {
	id: string;
	kind: OrganizeMaterialKind;
	title: string;
	subtitle: string;
	/** Concise hover summary — never dumps full raw document into prompts. */
	summary: string;
	sourceKind: "chat" | "asset" | "external";
	refId: string;
	/** Optional asset kind/format metadata for visual/demo cards. */
	assetKind?: string;
	assetFormat?: string;
	/** Optional image preview for external or visual items. */
	imageDataUrl?: string;
	/** Optional inline text for externally dropped files (read on demand). */
	inlineContent?: string;
	updatedAt: string;
}

export interface OrganizeExternalInput {
	id: string;
	title: string;
	content?: string;
	imageDataUrl?: string;
	mimeType?: string;
	updatedAt: string;
}

export interface OrganizeMaterialBuckets {
	lectures: OrganizeMaterialItem[];
	visuals: OrganizeMaterialItem[];
	notes: OrganizeMaterialItem[];
	external: OrganizeMaterialItem[];
}

export interface OrganizeDialogAnchor {
	/** When null, dialog sits in its home master dock at the bottom. */
	materialId: string | null;
}

/** Scroll-away fold hysteresis thresholds for MaterialStage master dock (aligned with DockOverlay). */
export const ORGANIZE_COLLAPSE_DIST = 96;
export const ORGANIZE_EXPAND_DIST = 16;

/**
 * Pure scroll-away hysteresis for Stage 1 master dock:
 * - While suppressed (focused inside dock, dictating, or side-ask open), state holds steady.
 * - Scrolling past `ORGANIZE_COLLAPSE_DIST` collapses and records `collapsedByScroll: true`.
 * - Returning above `ORGANIZE_EXPAND_DIST` re-expands ONLY if collapsed by scroll (manual collapse stays folded).
 */
export function nextMasterExpandedOnScroll(input: {
	expanded: boolean;
	scrollTop: number;
	suppressed: boolean;
	collapsedByScroll: boolean;
}): { expanded: boolean; collapsedByScroll: boolean } {
	if (input.suppressed) {
		return { expanded: input.expanded, collapsedByScroll: input.collapsedByScroll };
	}
	if (input.expanded) {
		if (input.scrollTop > ORGANIZE_COLLAPSE_DIST) {
			return { expanded: false, collapsedByScroll: true };
		}
		return { expanded: true, collapsedByScroll: input.collapsedByScroll };
	}
	if (input.collapsedByScroll && input.scrollTop < ORGANIZE_EXPAND_DIST) {
		return { expanded: true, collapsedByScroll: false };
	}
	return { expanded: false, collapsedByScroll: input.collapsedByScroll };
}

/** Single-line summary displayed inside the slim collapsed master dock bar. */
export function formatCollapsedMasterSummary(input: string, selectedCount: number, zh: boolean): string {
	const trimmed = input.replace(/\s+/g, " ").trim();
	if (trimmed) return clipText(trimmed, 48);
	if (selectedCount > 0) {
		return zh
			? `已收入 ${selectedCount} 份素材 · 点击展开写整理目标`
			: `${selectedCount} staged · click to add goal`;
	}
	return zh ? "点击展开统筹整理台" : "Click to expand Organize dock";
}

/** Precedence for Enter/primary action across Organize composers (matches Composer enterAction). */
export function enterOrganizeAction(state: {
	busy: boolean;
	canSend: boolean;
	hasStop?: boolean;
}): "stop" | "send" | "none" {
	if (state.busy) {
		if (state.canSend) return "send";
		return state.hasStop ? "stop" : "none";
	}
	return state.canSend ? "send" : "none";
}

export interface OrganizeSynthesisState {
	stage: OrganizeStage;
	/** Learner's brief synthesis written before teacher's draft is revealed. */
	learnerDraft: string;
	/** Whether the physical spoiler curtain is lifted. */
	teacherRevealed: boolean;
	/** Editable final synthesis document (Markdown). */
	finalDoc: string;
	/** Owner rule 2026-11-28: going back to re-stage voids the previous version.
	 *  The flag drives a plain surface note; nothing is written into the transcript
	 *  (that would cost an extra model turn). */
	voidedDraft?: boolean;
	/** User-facing title for saving/exporting the organized artifact. */
	exportTitle: string;
	/** Timestamp when organize synthesis was initiated (used to pick latest teacher draft). */
	startedAtIndex: number;
}

const VISUAL_ASSET_KINDS = new Set(["demo", "visual", "image", "chart", "geometry", "surface3d"]);

function shortDate(iso: string): string {
	return iso ? iso.slice(0, 10) : "";
}

function clipText(text: string, max: number): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Partition course chats, saved demos/figures/models, notes, and externally
 * dropped files into Organize workbench trays.
 */
export function buildOrganizeMaterials(input: {
	chats: readonly ChatListItem[];
	assets: readonly AssetListItem[];
	externalFiles: readonly OrganizeExternalInput[];
	courseId?: string | null;
	currentChatId?: string;
}): OrganizeMaterialBuckets {
	const courseId = input.courseId?.trim() || null;

	// 1. Lecture summaries (prior teach / feynman / practice lessons in this course)
	const lectures: OrganizeMaterialItem[] = [...input.chats]
		.filter((c) => c.id !== input.currentChatId && (!courseId || c.courseId === courseId))
		.sort((a, b) => {
			// Prioritize teach lectures first, then recency
			const aTeach = (a.courseType ?? (a.kind === "practice" ? "practice" : "teach")) === "teach" ? 0 : 1;
			const bTeach = (b.courseType ?? (b.kind === "practice" ? "practice" : "teach")) === "teach" ? 0 : 1;
			if (aTeach !== bTeach) return aTeach - bTeach;
			return a.updatedAt < b.updatedAt ? 1 : -1;
		})
		.slice(0, 24)
		.map((chat) => {
			const typeKey = chat.courseType ?? (chat.kind === "practice" ? "practice" : "teach");
			const title = chat.title || "Untitled lesson";
			return {
				id: `chat:${chat.id}`,
				kind: "lecture",
				title,
				subtitle: `${typeKey} · ${chat.messageCount} msgs · ${shortDate(chat.updatedAt)}`,
				summary: `《${title}》(${typeKey}) — ${chat.messageCount} 条记录，更新于 ${shortDate(chat.updatedAt)}。点选即可收入整理台，悬停或侧问可按需展开细节。`,
				sourceKind: "chat",
				refId: chat.id,
				updatedAt: chat.updatedAt,
			};
		});

	// 2. Saved demos / figures / models / interactive artifacts vs text notes
	const visuals: OrganizeMaterialItem[] = [];
	const notes: OrganizeMaterialItem[] = [];

	const filteredAssets = [...input.assets]
		.filter((a) => !courseId || !a.courseId || a.courseId === courseId)
		.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

	for (const asset of filteredAssets) {
		const isVisual =
			VISUAL_ASSET_KINDS.has(asset.kind) ||
			asset.format === "png" ||
			asset.format === "svg" ||
			asset.format === "html";
		const item: OrganizeMaterialItem = {
			id: `asset:${asset.id}`,
			kind: isVisual ? "visual" : "note",
			title: asset.title || "Untitled asset",
			subtitle: `${asset.kind} · ${asset.format.toUpperCase()} · ${shortDate(asset.createdAt)}`,
			summary: asset.tags?.length
				? `${asset.title} · 标签：${asset.tags.join(" / ")}（${asset.kind}/${asset.format}）`
				: `${asset.title}（${asset.kind} · ${asset.format.toUpperCase()}）— 可收入整理台交由老师结构化整合。`,
			sourceKind: "asset",
			refId: asset.id,
			assetKind: asset.kind,
			assetFormat: asset.format,
			updatedAt: asset.createdAt,
		};
		if (isVisual) visuals.push(item);
		else notes.push(item);
	}

	// 3. Externally dropped / added files (indexed only; never auto-dumped whole)
	const external: OrganizeMaterialItem[] = input.externalFiles.map((ext) => {
		const isImg = Boolean(ext.imageDataUrl);
		const sizeNote = ext.content ? `${ext.content.length} chars` : "image";
		return {
			id: `ext:${ext.id}`,
			kind: "external",
			title: ext.title,
			subtitle: isImg ? `外部图片 · ${shortDate(ext.updatedAt)}` : `外部文档 · ${sizeNote}`,
			summary: ext.content
				? clipText(ext.content, 160)
				: `${ext.title}（外部图片，已登记索引，按需引用）`,
			sourceKind: "external",
			refId: ext.id,
			imageDataUrl: ext.imageDataUrl,
			inlineContent: ext.content,
			updatedAt: ext.updatedAt,
		};
	});

	return { lectures, visuals, notes, external };
}

/** Initial state for a fresh organize session. */
export function createInitialOrganizeState(defaultTitle = "知识整理稿"): OrganizeSynthesisState {
	return {
		stage: "selecting",
		learnerDraft: "",
		teacherRevealed: false,
		finalDoc: "",
		exportTitle: defaultTitle,
		startedAtIndex: 0,
	};
}

/**
 * Transition 1: Start organizing selected materials.
 * Locks the spoiler curtain (`teacherRevealed: false`) and enters `learner-draft`
 * so the learner writes their own synthesis lines BEFORE seeing teacher output.
 */
export function startOrganizeSynthesis(
	state: OrganizeSynthesisState,
	currentMessageCount: number,
	suggestedTitle?: string,
): OrganizeSynthesisState {
	return {
		...state,
		stage: "learner-draft",
		teacherRevealed: false,
		startedAtIndex: currentMessageCount,
		exportTitle: suggestedTitle?.trim() || state.exportTitle,
	};
}

/**
 * Transition 2: Learner submits their own brief synthesis (or explicitly skips),
 * physically lifting the spoiler curtain and seeding the editable final doc.
 */
export function unlockTeacherComparison(
	state: OrganizeSynthesisState,
	learnerDraft: string,
	teacherDraft: string,
): OrganizeSynthesisState {
	const trimmedLearner = learnerDraft.trim();
	const trimmedTeacher = teacherDraft.trim();
	const seededDoc =
		state.finalDoc.trim() ||
		trimmedTeacher ||
		(trimmedLearner ? `# ${state.exportTitle}\n\n${trimmedLearner}` : "");
	return {
		...state,
		stage: "compare-edit",
		learnerDraft: trimmedLearner,
		teacherRevealed: true,
		finalDoc: seededDoc,
	};
}

/**
 * Physical spoiler gate predicate: teacher's organize draft body MUST stay hidden
 * while in `learner-draft` stage before `teacherRevealed` becomes true.
 */
export function isTeacherDraftMasked(state: OrganizeSynthesisState): boolean {
	return state.stage === "learner-draft" && !state.teacherRevealed;
}

const MAX_PAYLOAD_CHARS = 2000;

/**
 * Build a context-budgeted prompt for initiating synthesis across selected
 * materials. Sends structured source IDs + short summaries so the teacher reads
 * full assets on demand via `shelf` instead of overflowing context.
 */
export function formatOrganizeStartPayload(input: {
	selectedMaterials: readonly OrganizeMaterialItem[];
	instruction?: string;
	locale?: "zh-CN" | "en";
}): string {
	const zh = input.locale !== "en";
	const lines: string[] = [];

	lines.push(
		zh
			? "【整理课 · 发起结构化整理】"
			: "[Organize · Start structured synthesis]",
	);
	lines.push(
		zh
			? "请基于以下已选素材产出「一份」清晰可编辑的结构化整理草稿（可用大纲、对比表、概念边界或 Mermaid/visual 结构图）。不要出测验题；如需要某份资产正文请按需调用 shelf 读取，切勿凭空编造。"
			: "Produce ONE clear, editable structured synthesis (outline, comparison table, concept boundaries, or diagram) from the selected materials below. No quizzes; read full asset bodies via shelf on demand instead of guessing.",
	);

	if (input.instruction?.trim()) {
		lines.push("");
		lines.push(zh ? `整理要求：${input.instruction.trim()}` : `Goal: ${input.instruction.trim()}`);
	}

	if (input.selectedMaterials.length > 0) {
		lines.push("");
		lines.push(zh ? "已收入整理台的素材索引：" : "Staged materials index:");
		for (const item of input.selectedMaterials.slice(0, 12)) {
			const tag =
				item.sourceKind === "asset"
					? `asset:${item.refId}`
					: item.sourceKind === "chat"
						? `chat:${item.refId}`
						: `external:${item.refId}`;
			const excerpt =
				item.sourceKind === "external" && item.inlineContent
					? `（摘录：${clipText(item.inlineContent, 100)}）`
					: ` — ${clipText(item.summary, 90)}`;
			lines.push(`- [${tag}] (${item.kind}) ${item.title}${excerpt}`);
		}
	}

	const joined = lines.join("\n").trim();
	return joined.length > MAX_PAYLOAD_CHARS ? `${joined.slice(0, MAX_PAYLOAD_CHARS - 1)}…` : joined;
}

/**
 * Build a targeted side-ask prompt when the morphing dialog box is docked
 * beside a single selected material.
 */
export function formatOrganizeSideAskPayload(input: {
	material: OrganizeMaterialItem;
	question: string;
	locale?: "zh-CN" | "en";
}): string {
	const zh = input.locale !== "en";
	const tag =
		input.material.sourceKind === "asset"
			? `asset:${input.material.refId}`
			: input.material.sourceKind === "chat"
				? `chat:${input.material.refId}`
				: `external:${input.material.refId}`;

	const lines: string[] = [
		zh ? "【整理课 · 单点侧问】" : "[Organize · Material side-question]",
		zh
			? `指向素材：[${tag}] 《${input.material.title}》（${input.material.kind}）`
			: `Focused material: [${tag}] "${input.material.title}" (${input.material.kind})`,
	];

	if (input.material.sourceKind === "external" && input.material.inlineContent) {
		lines.push(
			zh
				? `外部摘录：${clipText(input.material.inlineContent, 240)}`
				: `External excerpt: ${clipText(input.material.inlineContent, 240)}`,
		);
	} else {
		lines.push(zh ? `摘要：${clipText(input.material.summary, 160)}` : `Summary: ${clipText(input.material.summary, 160)}`);
	}

	lines.push("");
	lines.push(input.question.trim());

	const joined = lines.join("\n").trim();
	return joined.length > MAX_PAYLOAD_CHARS ? `${joined.slice(0, MAX_PAYLOAD_CHARS - 1)}…` : joined;
}

/**
 * Build a comparison / co-edit follow-up prompt after the learner wrote their
 * own brief synthesis and unlocked the teacher's draft.
 */
export function formatOrganizeComparePayload(input: {
	learnerDraft: string;
	currentFinalDoc?: string;
	followUp?: string;
	locale?: "zh-CN" | "en";
}): string {
	const zh = input.locale !== "en";
	const lines: string[] = [
		zh ? "【整理课 · 我的脉络与对照修改】" : "[Organize · Learner synthesis & refinement]",
	];

	if (input.learnerDraft.trim()) {
		lines.push(zh ? "我先自己写的几句核心脉络：" : "My own brief synthesis:");
		lines.push(clipText(input.learnerDraft, 600));
	}

	if (input.followUp?.trim()) {
		lines.push("");
		lines.push(zh ? `想请你对照帮我调整：${input.followUp.trim()}` : `Refinement request: ${input.followUp.trim()}`);
	} else {
		lines.push("");
		lines.push(
			zh
				? "请指出我写的脉络与你草稿之间最关键的 1-2 处遗漏或分界差异，并给出一段可直接并入终稿的精简修订。"
				: "Point out the 1-2 most important gaps or boundary differences between my draft and yours, and provide a concise patch I can merge into the final doc.",
		);
	}

	if (input.currentFinalDoc?.trim()) {
		lines.push("");
		lines.push(zh ? `当前终稿节选：${clipText(input.currentFinalDoc, 320)}` : `Current final doc excerpt: ${clipText(input.currentFinalDoc, 320)}`);
	}

	const joined = lines.join("\n").trim();
	return joined.length > MAX_PAYLOAD_CHARS ? `${joined.slice(0, MAX_PAYLOAD_CHARS - 1)}…` : joined;
}

/**
 * Compose a clean Markdown document ready for file download or saving into the
 * course asset shelf via POST /api/assets.
 */
export function buildExportMarkdown(input: {
	title: string;
	finalDoc: string;
	learnerDraft?: string;
	selectedMaterials: readonly OrganizeMaterialItem[];
}): string {
	const cleanTitle = input.title.trim() || "知识整理稿";
	const body = input.finalDoc.trim();
	const lines: string[] = [];

	if (!body.startsWith("# ")) {
		lines.push(`# ${cleanTitle}`, "");
	}
	lines.push(body || "_(暂无正文)_");

	if (input.learnerDraft?.trim()) {
		lines.push("", "---", "", "## 我的初始脉络", "", input.learnerDraft.trim());
	}

	if (input.selectedMaterials.length > 0) {
		lines.push("", "---", "", "## 参考素材索引", "");
		for (const m of input.selectedMaterials) {
			lines.push(`- **${m.title}** (${m.kind} · ${m.subtitle})`);
		}
	}

	return `${lines.join("\n").trim()}\n`;
}
