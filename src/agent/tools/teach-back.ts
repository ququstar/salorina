/**
 * teach_back — the retell dock's tool (salt fork, contract 4, 2026-11-25).
 *
 * The Feynman pattern: once a block has been taught, the teacher hands the
 * mic over and only asks follow-up questions. This tool is the handover —
 * calling it ENDS the turn (questionResult), so the next thing in the
 * transcript is the learner's own explanation, not another lecture.
 *
 * Why a tool and not a prompt line: the dock needs an event to open on, and
 * the turn boundary is grammar the transcript already understands. A prompt
 * line telling the model "you may let him retell" produces neither.
 *
 * ONE tool, three phases (start / update / end) — not three tools. The dock
 * is a single surface whose state advances; three tool names would be three
 * registration sites, three enable flags and three chances to drift.
 *
 * Contract with the front-end (FeynmanDock): the dock renders from the tool
 * CALL's arguments, never from the result text. The result is deliberately
 * the generic questionResult — "turn ends, his answer arrives as this call's
 * result" — which is exactly the retell's shape.
 *
 * `keyPoints` is the anti-spoiler list: the dock shows only the COUNT until
 * the learner finishes his first retell, then unlocks the labels with
 * covered/missed marks. The model therefore commits the points up front
 * (same commitment discipline as explain's correctAnswer).
 */
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { invalidInputResult, questionResult } from "../tool-execute.ts";

const keyPointStatus = Type.Union(
	[Type.Literal("pending"), Type.Literal("covered"), Type.Literal("missed"), Type.Literal("confused")],
	{
		description:
			"pending = not addressed yet; covered = the learner said this in his own words; missed = he skipped or got it wrong; confused = he tried but the explanation broke down somewhere (pair it with `note`).",
	},
);

const keyPointSchema = Type.Object({
	label: Type.String({
		description: "One thing the learner should be able to say in his own words. Short, concrete, no jargon.",
	}),
	status: Type.Optional(keyPointStatus),
	note: Type.Optional(
		Type.String({
			description:
				"Only with status `confused`: one sentence naming where his explanation broke (e.g. `分不清行优先和列优先`). The dock shows it verbatim.",
		}),
	),
});

export const teachBackInputSchema = Type.Object({
	topic: Type.String({
		description:
			"REQUIRED — what the learner is retelling, in a few words (e.g. `C 数组的行优先存储`). " +
			"The dock's title reads this verbatim.",
	}),
	phase: Type.Union([Type.Literal("start"), Type.Literal("update"), Type.Literal("end")], {
		description:
			"REQUIRED — start = hand the mic over (the turn ends here); " +
			"update = after a follow-up, report any keyPoint status changes; " +
			"end = the retell is over, close the dock.",
	}),
	keyPoints: Type.Optional(
		Type.Array(keyPointSchema, {
			description:
				"The points a complete retell would cover. REQUIRED on start (commit them before he speaks); " +
				"send the WHOLE list again on update with the changed statuses. " +
				"The dock hides the labels until his first retell lands.",
		}),
	),
	followUps: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Questions you are asking him right now (one per item). On update, send the current open set — " +
				"the dock lists them beside his retell.",
		}),
	),
});

function teachBackInputProblems(input: {
	topic: string;
	phase: "start" | "update" | "end";
	keyPoints?: readonly { label: string }[];
}): string[] {
	const problems: string[] = [];
	if (input.topic.trim().length === 0) problems.push("topic is required — name what he is retelling.");
	if (input.phase === "start" && (!input.keyPoints || input.keyPoints.length === 0)) {
		problems.push("keyPoints is required on start — commit the points a complete retell would cover BEFORE he speaks.");
	}
	return problems;
}

export const teachBackTool: AgentTool<typeof teachBackInputSchema> = {
	name: "teach_back",
	label: "teach_back",
	description:
		"Hand the mic over: the learner explains this block in his own words while you ONLY ask follow-up questions. " +
		"Use it once a block has been taught and a plain check would only test recall — retelling exposes whether he " +
		"can actually reconstruct it. " +
		"Call `start` with topic + the committed keyPoints (the dock hides them until he finishes his first retell — " +
		"do not leak them in your message either). " +
		"Then STOP: ask your follow-ups, react to what he said, and call `update` only to record which keyPoints he " +
		"covered or missed. Never take the mic back — if he stalls, ask a smaller question, do not re-lecture. " +
		"When he is done, call `end`.",
	parameters: teachBackInputSchema,
	executionMode: "sequential",
	execute: async (_toolCallId, input) => {
		const problems = teachBackInputProblems(input);
		if (problems.length > 0) return invalidInputResult("teach_back", problems);
		return questionResult();
	},
};
