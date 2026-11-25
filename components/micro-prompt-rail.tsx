"use client";

import { useLocale } from "@/lib/i18n/locale-context";
import type { MessageKey } from "@/lib/i18n/messages";

export type MicroPromptId = "resume" | "practice" | "summarize" | "rephrase";

interface MicroPromptDef {
	id: MicroPromptId;
	labelKey: MessageKey;
	zhPrompt: string;
	enPrompt: string;
}

const MICRO_PROMPTS: readonly MicroPromptDef[] = [
	{
		id: "resume",
		labelKey: "actions.resume",
		zhPrompt: "接着上回的进度，先帮我快速回顾一下关键点，然后继续往下讲。",
		enPrompt: "Pick up where we left off — briefly recap the key point and continue.",
	},
	{
		id: "practice",
		labelKey: "actions.practice",
		zhPrompt: "就刚才讲的内容给我出 2 道小练习检验一下理解。",
		enPrompt: "Give me 2 quick practice questions on what we just covered.",
	},
	{
		id: "summarize",
		labelKey: "actions.summarize",
		zhPrompt: "帮我梳理一下本节的核心结论和容易混淆的地方。",
		enPrompt: "Summarize the core takeaways and common pitfalls of this section.",
	},
	{
		id: "rephrase",
		labelKey: "actions.rephrase",
		zhPrompt: "这块我还有点模糊，换个直觉例子或另一个角度再讲一遍。",
		enPrompt: "I'm still slightly fuzzy on this — explain it from another angle or intuition.",
	},
];

/**
 * Quiet one-liner action rail directly above the composer shell, modeled
 * strictly on native QueuedSteersBody (no background, no capsule border).
 * Auto-hides whenever a dock (Question / Practice / Feynman) is active or
 * a turn is busy; hides "接着上回" once the conversation has progressed.
 */
export function MicroPromptRail({
	visible,
	showResume,
	onSelect,
}: {
	visible: boolean;
	showResume: boolean;
	onSelect: (promptText: string) => void;
}) {
	const { locale, t } = useLocale();
	if (!visible) return null;

	const items = showResume ? MICRO_PROMPTS : MICRO_PROMPTS.filter((p) => p.id !== "resume");

	return (
		<div
			data-testid="micro-prompt-rail"
			className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 font-ui text-xs text-muted-foreground"
		>
			{items.map((item) => (
				<button
					key={item.id}
					type="button"
					data-testid={`micro-prompt-${item.id}`}
					onClick={() => onSelect(locale === "zh-CN" ? item.zhPrompt : item.enPrompt)}
					className="cursor-pointer transition-colors hover:text-foreground"
				>
					{t(item.labelKey)}
				</button>
			))}
		</div>
	);
}
