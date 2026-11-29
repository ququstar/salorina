/**
 * The visible seam where a session changed its lesson kind (owner 2026-11-29).
 *
 * Why it exists: once a session can change kind mid-way, the transcript is the only
 * place that can tell the learner *where* the new lesson started. It sits between two
 * messages, names both kinds in the learner's own vocabulary, and carries no action —
 * it is a label, not a control.
 *
 * Design constraints from the owner's earlier rulings:
 *  - quiet: a hairline rule + small uppercase caption, not a card or a box;
 *  - no accent colour (the accent is for actions), muted foreground only;
 *  - wording says what happened ("讲课 → 整理"), never jargon like courseType.
 */
import { cn } from "@/lib/utils";
import { useLocale } from "@/lib/i18n/locale-context";
import type { CourseType } from "@/src/core";

const KIND_LABEL: Record<string, string> = {
	teach: "讲课",
	practice: "练习",
	feynman: "费曼复述",
	review: "复盘",
	organize: "整理",
	"hands-on": "动手",
};

const KIND_LABEL_EN: Record<string, string> = {
	teach: "Teach",
	practice: "Practice",
	feynman: "Retell",
	review: "Review",
	organize: "Organize",
	"hands-on": "Hands-on",
};

export interface CourseBoundaryProps {
	from?: CourseType | null;
	to?: CourseType | null;
}

export function CourseBoundary({ from, to }: CourseBoundaryProps) {
	const { locale } = useLocale();
	const zh = locale !== "en";
	const label = (kind: CourseType | null | undefined) => {
		if (!kind) return zh ? "讲课" : "Teach"; // absent reads as teach
		return (zh ? KIND_LABEL[kind] : KIND_LABEL_EN[kind]) ?? kind;
	};
	return (
		<div
			data-testid="course-boundary"
			className={cn("my-4 flex w-full items-center gap-3 px-1")}
		>
			<span className="h-px flex-1 bg-border/70" aria-hidden="true" />
			<span className="shrink-0 font-ui text-[10px] uppercase tracking-wider text-muted-foreground/70">
				{zh
					? `切换到${label(to)} · 上一段是${label(from)}`
					: `Switched to ${label(to)} · previous segment was ${label(from)}`}
			</span>
			<span className="h-px flex-1 bg-border/70" aria-hidden="true" />
		</div>
	);
}
