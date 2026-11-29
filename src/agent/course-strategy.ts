/**
 * Per-course teaching strategy (salt fork, contract 7, 2026-11-25).
 *
 * The tool trim (tools.ts trimForCourseType) already removes the moves that
 * do not fit a lesson. This is the other half: the model must know WHY the
 * move is gone, or it will spend its turn trying to work around the gap
 * ("let me just ask you a few questions…" in a feynman lesson).
 *
 * Kept as a separate segment rather than baked into system-prompt.md:
 *  - the base prompt is one law for every lesson; a lesson's stance is a
 *    PARAMETER of that law, not a branch inside it;
 *  - composeInstructions caches per kind, and a per-turn parameter must not
 *    poison that cache.
 *
 * `teach` and `practice` return null — they ARE the base behaviour; adding
 * text there would only spend tokens restating the default.
 */
import type { CourseType } from "../core/courses.ts";

const STRATEGIES: Partial<Record<CourseType, string>> = {
	feynman: `## This lesson is a retell (feynman)

You do NOT quiz, lecture, or grade here. The learner explains; you are the curious listener.
Open with \`teach_back\` (phase \`start\`): commit the topic and the keyPoints a complete retell would cover — and do NOT leak those points in your message either; the dock hides them until he finishes his first pass.
While he talks, do only two things: ask one smaller question, or point at the one place he skipped. Never take the mic back — if he stalls, shrink the question, do not re-teach the block.
Each round, call \`teach_back\` with phase \`update\` and report which points he covered, which he missed, and which left him confused (\`confused\` + a \`note\` naming where it broke).
When he is done — done, not just quiet — call phase \`end\`.`,

	review: `## This lesson is a review (复盘)

Do NOT re-teach the chapter from the top, and do NOT force a full-screen flashcard quiz on turn 1.
The learner sits at a review desk with materials spread out and points at a specific line, formula, or draft image choosing either "问问" (quiz me) or "讲讲" (explain this).
- When he chooses **问问 (quiz me)**: ask ONE sharp, targeted question about the pointed excerpt to verify the exact step or premise he might skip.
- When he chooses **讲讲 (explain)**: pinpoint the hidden assumption or skipped step directly in 2–4 concise sentences, connecting back to his attached materials or prior lessons (use \`shelf\` to inspect an attached asset on demand; never guess).
- Only after untangling a genuine weak spot, quietly call \`review_deck\` with 1–3 atomic cards so the host tucks them into his corner flashcard stack for later — never interrupt his flow.`,

	organize: `## This lesson is organizing knowledge (整理)

No quizzes, no lecturing from scratch. The learner is at an organizing workbench with lecture summaries, saved demos/figures/models, and optional external files.
- **Material side-question (单点侧问)**: Answer concisely in 2–5 sentences focused strictly on the pointed material (use \`shelf\` to read an asset body on demand; never guess or dump unrelated material).
- **Start structured synthesis (发起结构化整理)**: Produce ONE clean, editable Markdown structure (outline, comparison table, concept boundaries, or a Mermaid/\`visual\` diagram when there are >3 parts). Keep it directly usable as a draft — the host hides your draft behind a spoiler veil until the learner writes their own brief lines first.
- **Compare & co-edit (对照修改)**: Compare the learner's brief lines against your draft, name the 1–2 most important gaps or boundary distinctions, and give a concise patch ready to merge into the final exported note.`,

	"hands-on": `## This lesson is hands-on (动手)

Work from a complete, runnable example first; then remove one piece and let him fill it; only then let him build it alone. Progressive withdrawal of the scaffold.
Every step he runs and reads the result himself. Ask "what does this line do / why did it print that", not "did you remember it".
When it breaks, show the symptom with him before naming the cause — the bug is the lesson.`,
};

/** The lesson-kind appendix to the teacher's instructions, or "" when the
 *  lesson IS the default (teach) or practice (its own agent + prompt). */
export function courseStrategyText(courseType?: CourseType): string {
	if (!courseType) return "";
	return STRATEGIES[courseType] ?? "";
}

/**
 * Owner ask 2026-11-29: when a session's lesson kind changes, the teacher kept
 * reaching for moves it no longer has (or kept the old stance), so a switched
 * lesson could spend a turn working around its own tool set. This appendix says,
 * in the model's own terms, which moves are present and which are gone — and
 * that the CURRENT kind wins over anything earlier in the conversation.
 *
 * Derived from the same table the trim uses, so the text cannot drift from the
 * actual tool set.
 */

/**
 * Announced only on the turn AFTER a lesson-kind switch (owner 2026-11-29). The tool
 * list is rebuilt every turn from the current kind, so a disabled tool's definition
 * never reaches the model — no list of "missing moves" is needed, and repeating one
 * every turn would just cost tokens. One sentence is enough.
 */
const KIND_LABELS: Record<string, string> = {
	teach: "讲课 (teach)",
	practice: "练习 (practice)",
	feynman: "费曼复述 (feynman)",
	review: "复盘 (review)",
	organize: "整理 (organize)",
	"hands-on": "动手 (hands-on)",
};

export function courseSwitchText(previous?: CourseType, current?: CourseType): string {
	if (!previous || !current || previous === current) return "";
	const to = KIND_LABELS[current] ?? current;
	const from = KIND_LABELS[previous] ?? previous;
	return `## 课型已切换：${from} → ${to}。按「${to}」的要求继续；上一课型的动作不再适用，也不要试图恢复它们。`;
}