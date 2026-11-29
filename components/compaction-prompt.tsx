/**
 * The lesson-kind switch prompt (owner 2026-11-29: "给用户傻瓜式的解释，弹出小窗口问你是否要压缩").
 *
 * Deliberately plain: it names the two lessons by their Chinese labels, says what the app
 * can still do about it, gives a rough price bracket, and offers the three answers a person
 * actually wants (once / not now / always). No jargon, no percentages, no "tokens".
 *
 * It is a dialog, not a blocking modal: the learner can ignore it and keep working.
 */
import { useLocale } from "@/lib/i18n/locale-context";
import type { CourseType } from "@/src/core";

const LABELS: Record<string, string> = {
	teach: "讲课",
	practice: "练习",
	feynman: "费曼复述",
	review: "复盘",
	organize: "整理",
	"hands-on": "动手",
};

const LABELS_EN: Record<string, string> = {
	teach: "Teach",
	practice: "Practice",
	feynman: "Retell",
	review: "Review",
	organize: "Organize",
	"hands-on": "Hands-on",
};

export interface CompactionPromptProps {
	from?: CourseType | null;
	to?: CourseType | null;
	onOnce: () => void;
	onAlways: () => void;
	onDismiss: () => void;
}

export function CompactionPrompt({ from, to, onOnce, onAlways, onDismiss }: CompactionPromptProps) {
	const { locale } = useLocale();
	const zh = locale !== "en";
	const name = (kind: CourseType | null | undefined) => {
		if (!kind) return zh ? "讲课" : "Teach";
		return (zh ? LABELS[kind] : LABELS_EN[kind]) ?? kind;
	};
	return (
		<div
			data-testid="compaction-switch-prompt"
			role="dialog"
			aria-live="polite"
			className="mx-1 mb-2 rounded-md border border-border/80 bg-card px-3 py-2.5 font-ui text-xs text-foreground shadow-sm"
		>
			<p className="font-medium">
				{zh
					? `这节课刚换了上课方式：${name(from)} → ${name(to)}`
					: `This lesson just changed how it runs: ${name(from)} → ${name(to)}`}
			</p>
			<p className="mt-1 text-muted-foreground">
				{zh
					? "旧的一轮还在记忆里，老师可能顺着旧的来（比如还想出题）。把它压缩成一段知识摘要会干净很多，大约几毛钱。"
					: "The earlier round is still in context, so the teacher may keep following the old style. Compressing it into a short knowledge summary keeps things clean; it costs a fraction of a yuan."}
			</p>
			<div className="mt-2 flex flex-wrap items-center gap-2">
				<button
					type="button"
					data-testid="compaction-prompt-once"
					onClick={onOnce}
					className="cursor-pointer rounded-sm border border-border/80 bg-background px-2 py-0.5 font-ui text-xs font-medium transition-colors hover:bg-accent"
				>
					{zh ? "压缩一次" : "Compress once"}
				</button>
				<button
					type="button"
					data-testid="compaction-prompt-always"
					onClick={onAlways}
					className="cursor-pointer rounded-sm border border-border/80 bg-background px-2 py-0.5 font-ui text-xs transition-colors hover:bg-accent"
				>
					{zh ? "以后自动" : "Always"}
				</button>
				<button
					type="button"
					data-testid="compaction-prompt-dismiss"
					onClick={onDismiss}
					className="cursor-pointer rounded-sm px-2 py-0.5 font-ui text-xs text-muted-foreground transition-colors hover:text-foreground"
				>
					{zh ? "先不用" : "Not now"}
				</button>
			</div>
		</div>
	);
}
