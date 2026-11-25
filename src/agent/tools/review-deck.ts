/**
 * review_deck — the review lesson's flip-card deck (salt fork, contract 7,
 * 2026-11-25).
 *
 * The review lesson's rhythm: 3–6 atomic cards, the learner sweeps them in
 * place (front → self-grade → back), and only the `forgot` / `fuzzy` ones
 * earn a re-teach. The deck is what makes that possible without a wall of
 * prose — and it is the same handover shape as teach_back: calling it ENDS
 * the turn (questionResult), and the learner's sweep arrives as this call's
 * result.
 *
 * Same contract as teach_back:
 *   - ONE tool; the deck's progress is the front-end's business, not a
 *     second tool call.
 *   - The dock renders from the CALL's arguments, never from result text.
 *   - `back` is committed BEFORE the learner sees it — that is the whole
 *     point of a flip card (self-grade against a fixed answer, not against
 *     whatever the model can improvise afterwards).
 *
 * Cards are capped at 6 and floored at 2: one card is a quiz question (use
 * quiz), a dozen is a wall (use a lesson).
 */
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult, questionResult } from "../tool-execute.ts";

const cardSchema = Type.Object({
	id: Type.String({
		description: "Stable short id (`c1`, `c2`, …). The learner's sweep report quotes these back.",
	}),
	front: Type.String({
		description:
			"The prompt side: a concept cue or a short question. Must fit one screen — " +
			"if it needs paragraphs, it is not a card.",
	}),
	back: Type.String({
		description:
			"The answer side, COMMITTED before he flips: the standard points / correct solution. " +
			"He self-grades against this text, so never leave it thin.",
	}),
	mistakeHint: Type.Optional(
		Type.String({
			description:
				"Optional: the trap or the error he made last time. Shown only AFTER the flip, kept gentle — " +
				"this is a reminder, not a scolding.",
		}),
	),
});

export const reviewDeckInputSchema = Type.Object({
	title: Type.String({
		description: "What this round reviews, a few words (e.g. `线性代数 · 特征值易错点`). The dock's header reads it.",
	}),
	cards: Type.Array(cardSchema, {
		minItems: 2,
		maxItems: 6,
		description:
			"2–6 atomic cards. One card means use quiz; a dozen means teach a lesson instead. " +
			"The learner flips each, self-grades solid/fuzzy/forgot, and you get that report back.",
	}),
});

function reviewDeckInputProblems(input: {
	title: string;
	cards: readonly { id: string; front: string; back: string }[];
}): string[] {
	const problems: string[] = [];
	if (input.title.trim().length === 0) problems.push("title is required — name what this round reviews.");
	if (input.cards.length < 2) {
		problems.push("cards needs at least 2 — one card is a quiz question, not a review round.");
	}
	if (input.cards.length > 6) {
		problems.push("cards allows at most 6 — more than that is a lesson, not a sweep.");
	}
	const ids = new Set<string>();
	for (const card of input.cards) {
		if (!card.id.trim()) problems.push("every card needs an id.");
		else if (ids.has(card.id)) problems.push(`duplicate card id: ${card.id}`);
		ids.add(card.id);
		if (!card.front.trim() || !card.back.trim()) {
			problems.push(`card ${card.id || "(no id)"} needs both a front and a back.`);
		}
	}
	return problems;
}

export const reviewDeckTool: AgentTool<typeof reviewDeckInputSchema> = {
	name: "review_deck",
	label: "review_deck",
	description:
		"Open a flip-card deck for a review round: 2–6 atomic cards, the learner sweeps them in place " +
		"(front → self-grade → back), and his sweep report comes back to you. " +
		"Use it at the start of a review lesson instead of re-teaching the chapter from the top. " +
		"Commit every `back` BEFORE he flips — the card is a fixed standard he grades himself against. " +
		"After the sweep, re-teach ONLY the cards he marked forgot or fuzzy; do not replay the whole deck. " +
		"Calling this ends your turn — stop after it and wait for the report.",
	parameters: reviewDeckInputSchema,
	executionMode: "sequential",
	execute: async (_toolCallId, input) => {
		const problems = reviewDeckInputProblems(input);
		if (problems.length > 0) return invalidInputResult("review_deck", problems);
		return questionResult();
	},
};
