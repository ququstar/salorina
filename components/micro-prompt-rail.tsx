"use client";

import { useLocale } from "@/lib/i18n/locale-context";
import type { CourseType } from "@/src/core";

export interface MicroPromptDef {
	id: string;
	zhLabel: string;
	enLabel: string;
	zhPrompt: string;
	enPrompt: string;
	/** Only shown before the first message when true. */
	onlyBeforeStart?: boolean;
}

const PROMPTS_BY_MODE: Record<CourseType, readonly MicroPromptDef[]> = {
	teach: [
		{
			id: "resume",
			zhLabel: "接着上回",
			enLabel: "Resume",
			zhPrompt: "接着上回的进度，先帮我快速回顾一下关键点，然后继续往下讲。",
			enPrompt: "Pick up where we left off — briefly recap the key point and continue.",
			onlyBeforeStart: true,
		},
		{
			id: "practice",
			zhLabel: "出几道题",
			enLabel: "Practice",
			zhPrompt: "就刚才讲的内容给我出 2 道小练习检验一下理解。",
			enPrompt: "Give me 2 quick practice questions on what we just covered.",
		},
		{
			id: "summarize",
			zhLabel: "梳理本节",
			enLabel: "Summarize",
			zhPrompt: "帮我梳理一下本节的核心结论和容易混淆的地方。",
			enPrompt: "Summarize the core takeaways and common pitfalls of this section.",
		},
		{
			id: "rephrase",
			zhLabel: "换个角度",
			enLabel: "Rephrase",
			zhPrompt: "这块我还有点模糊，换个直觉例子或另一个角度再讲一遍。",
			enPrompt: "I'm still slightly fuzzy on this — explain it from another angle or intuition.",
		},
	],
	feynman: [
		{
			id: "start-retell",
			zhLabel: "开始我来讲",
			enLabel: "Start teach-back",
			zhPrompt: "请用费曼复述模式出题，把麦克风交给我，由我用自己的话讲给你听，你只当好奇的听众追问。",
			enPrompt: "Start a teach-back session — hand me the mic and only ask curious listener follow-ups.",
			onlyBeforeStart: true,
		},
		{
			id: "ask-edge",
			zhLabel: "考个边界",
			enLabel: "Probe edge case",
			zhPrompt: "针对我刚才讲的，挑一个最容易踩坑的边界情况追问我。",
			enPrompt: "Ask me a tricky edge-case follow-up on what I just explained.",
		},
		{
			id: "check-gaps",
			zhLabel: "指出盲区",
			enLabel: "Spot gaps",
			zhPrompt: "作为听众，你觉得我刚才哪一步没讲透或有逻辑跳跃？",
			enPrompt: "As my listener, which part of my explanation felt vague or skipped a step?",
		},
		{
			id: "wrap-retell",
			zhLabel: "收尾总结",
			enLabel: "Wrap up",
			zhPrompt: "帮我对照核心要点总结一下这轮复述，指出已掌握和遗漏的部分。",
			enPrompt: "Summarize this teach-back against the key points: what landed and what I missed.",
		},
	],
	review: [
		{
			id: "flash-deck",
			zhLabel: "来一组闪卡",
			enLabel: "Flash deck",
			zhPrompt: "请针对本课易错点给我发一组 4 张快闪复习卡，我原地刷完给你反馈。",
			enPrompt: "Give me a 4-card quick review deck on the trickiest points of this topic.",
		},
		{
			id: "mistake-drill",
			zhLabel: "专攻错题",
			enLabel: "Drill misses",
			zhPrompt: "针对我刚才标成「忘了」或「模糊」的点，用最短的话点破错因再考我一次。",
			enPrompt: "Focus on what I marked forgot or fuzzy — pinpoint the misconception and retest me.",
		},
		{
			id: "contrast",
			zhLabel: "易混对比",
			enLabel: "Contrast",
			zhPrompt: "把本节最容易混淆的几个概念列成一张精简对比表。",
			enPrompt: "Put the most confusable concepts here into a tight comparison table.",
		},
	],
	organize: [
		{
			id: "outline",
			zhLabel: "提炼大纲",
			enLabel: "Outline",
			zhPrompt: "把我们聊过的内容提炼成一份结构清晰、可直接存入书架的要点大纲。",
			enPrompt: "Distill what we covered into a clean structured outline ready for my bookshelf.",
		},
		{
			id: "compare-table",
			zhLabel: "画对比表",
			enLabel: "Compare table",
			zhPrompt: "用一张对比表梳理核心概念的定义、适用条件和区别。",
			enPrompt: "Build a concise comparison table of definitions, conditions, and contrasts.",
		},
		{
			id: "diagram",
			zhLabel: "画结构图",
			enLabel: "Diagram",
			zhPrompt: "帮我画一张清晰的概念关系图，把因果和层级标出来。",
			enPrompt: "Draw a clean concept diagram showing the hierarchy and causal links.",
		},
	],
	"hands-on": [
		{
			id: "worked-example",
			zhLabel: "看个范例",
			enLabel: "Worked example",
			zhPrompt: "先给我一个最小可运行的完整范例，并标注关键步骤的意图。",
			enPrompt: "Show me a minimal worked example first and highlight the intent of key steps.",
		},
		{
			id: "next-step",
			zhLabel: "下一步实操",
			enLabel: "Next step",
			zhPrompt: "这步跑通了，撤掉一点脚手架，给我下一步需要自己动手的任务。",
			enPrompt: "That step works — fade the scaffolding slightly and give me the next hands-on step.",
		},
		{
			id: "debug-help",
			zhLabel: "拆解卡点",
			enLabel: "Debug hint",
			zhPrompt: "我卡住了，不要直接给答案，先帮我定位排查方向。",
			enPrompt: "I'm stuck — don't give the answer yet, help me isolate where it breaks.",
		},
	],
	practice: [
		{
			id: "next-drill",
			zhLabel: "出一道题",
			enLabel: "New problem",
			zhPrompt: "给我出一道中等难度的综合应用题来练手。",
			enPrompt: "Give me a medium-difficulty applied problem to practice.",
		},
		{
			id: "easier",
			zhLabel: "降点难度",
			enLabel: "Step down",
			zhPrompt: "这题跨度有点大，先拆成一个更基础的前置小题。",
			enPrompt: "Break this down into a smaller foundational warm-up problem first.",
		},
		{
			id: "postmortem",
			zhLabel: "复盘错因",
			enLabel: "Post-mortem",
			zhPrompt: "总结一下我刚才卡住的根本原因，下次看到什么信号该警觉？",
			enPrompt: "Summarize the root cause of my miss and the cue to watch for next time.",
		},
	],
};

/**
 * Quiet one-liner action rail directly above the composer shell, modeled
 * strictly on native QueuedSteersBody (no background, no capsule border).
 * Adapts its 3–4 prompts to the active session's `courseType` and auto-hides
 * whenever a dock is active or a turn is busy.
 */
export function MicroPromptRail({
	visible,
	showResume,
	courseType = "teach",
	onSelect,
}: {
	visible: boolean;
	showResume: boolean;
	courseType?: CourseType;
	onSelect: (promptText: string) => void;
}) {
	const { locale } = useLocale();
	if (!visible) return null;

	const pool = PROMPTS_BY_MODE[courseType] ?? PROMPTS_BY_MODE.teach;
	const items = showResume ? pool : pool.filter((p) => !p.onlyBeforeStart);

	return (
		<div
			data-testid="micro-prompt-rail"
			data-course-type={courseType}
			className="lh-card-enter mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 font-ui text-xs text-muted-foreground"
		>
			{items.map((item) => (
				<button
					key={item.id}
					type="button"
					data-testid={`micro-prompt-${item.id}`}
					onClick={() => onSelect(locale === "zh-CN" ? item.zhPrompt : item.enPrompt)}
					className="cursor-pointer transition-colors hover:text-foreground"
				>
					{locale === "zh-CN" ? item.zhLabel : item.enLabel}
				</button>
			))}
		</div>
	);
}
