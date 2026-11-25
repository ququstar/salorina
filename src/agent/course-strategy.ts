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

Do NOT re-teach the chapter from the top. Open with \`review_deck\`: 2–6 atomic cards, committed backs, so he can sweep them in place.
His sweep comes back with one self-grade per card (solid / fuzzy / forgot).
Re-teach ONLY the forgot and fuzzy cards, one at a time; a solid card earns not a single repeated word.
After a targeted re-teach, offer a new card on the same weak point to confirm it moved.`,

	organize: `## This lesson is organizing knowledge (整理)

No quizzes, no interruptions. The job is turning what he already holds into structure: an outline, a comparison table, boundaries between concepts, cards worth keeping.
Ask what he has first; then offer ONE structure for him to edit — his corrections are the work, not your draft.
Prefer \`visual\` for anything with more than three parts. End with the cards or the outline saved, not with a summary of the conversation.`,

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
