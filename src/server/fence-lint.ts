/**
 * Server-side fence validation & next-turn repair feedback (salt 0.7.9).
 *
 * Reuses the pure, zero-import spec parsers from the three core visual plugins
 * (chart, geometry, surface3d) so server validation and client rendering never
 * drift. When the previous assistant turn emitted a broken fence, the next turn
 * receives a compact host note so the model can open with a repaired fence.
 */

import { parseChartSpec } from "../../plugins/chart/src/spec.ts";
import { parseGeometrySpec, type GeometryElement } from "../../plugins/geometry/src/spec.ts";
import { parseSurfaceSpec } from "../../plugins/surface3d/src/spec.ts";
import { extractFences, messageTextForCounts } from "../core/fence-usage.ts";

export type LintableFenceLanguage = "chart" | "geometry" | "surface3d";

export interface FenceFinding {
	language: LintableFenceLanguage;
	/** 1-based index among fences of the same language in the message. */
	index: number;
	severity: "error" | "warning";
	message: string;
}

export interface SessionFenceLintSummary {
	failures: Partial<Record<LintableFenceLanguage, number>>;
	warnings: Partial<Record<LintableFenceLanguage, number>>;
}

const DERIVED_GEOMETRY_KINDS = new Set<GeometryElement["type"]>([
	"glider",
	"midpoint",
	"intersection",
	"perpendicular",
	"parallel",
]);

function checkGeometryConstruction(elements: readonly GeometryElement[]): string | null {
	let pointCount = 0;
	let hasLinkedConstruct = false;
	for (const el of elements) {
		if (el.type === "point") pointCount += 1;
		if (DERIVED_GEOMETRY_KINDS.has(el.type)) hasLinkedConstruct = true;
	}
	if (pointCount >= 2 && !hasLinkedConstruct) {
		return `geometry has ${pointCount} independent points and no glider or derived construct (midpoint, intersection, perpendicular, parallel) — bind movable points with a glider or derived construct so dragging preserves the relation.`;
	}
	return null;
}

/** Validate all chart, geometry, and surface3d fences in one markdown message. */
export function lintFences(markdown: string): FenceFinding[] {
	const findings: FenceFinding[] = [];
	const seen: Record<LintableFenceLanguage, number> = { chart: 0, geometry: 0, surface3d: 0 };

	for (const block of extractFences(markdown)) {
		if (block.language !== "chart" && block.language !== "geometry" && block.language !== "surface3d") {
			continue;
		}
		seen[block.language] += 1;
		const index = seen[block.language];

		if (block.language === "chart") {
			const result = parseChartSpec(block.body);
			if (!result.ok) {
				findings.push({ language: "chart", index, severity: "error", message: result.error });
			}
			continue;
		}

		if (block.language === "geometry") {
			const result = parseGeometrySpec(block.body);
			if (!result.ok) {
				findings.push({ language: "geometry", index, severity: "error", message: result.error });
			} else {
				const warning = checkGeometryConstruction(result.spec.elements);
				if (warning) {
					findings.push({ language: "geometry", index, severity: "warning", message: warning });
				}
			}
			continue;
		}

		if (block.language === "surface3d") {
			const result = parseSurfaceSpec(block.body);
			if (!result.ok) {
				findings.push({ language: "surface3d", index, severity: "error", message: result.error });
			}
		}
	}

	return findings;
}

const MAX_NOTE_LINES = 6;
const MAX_NOTE_CHARS = 650;

/**
 * Format a compact host note for the next turn when the previous assistant
 * message contained fence errors or construction warnings. Returns undefined
 * when the message was clean.
 */
export function fenceRepairNote(findings: readonly FenceFinding[]): string | undefined {
	if (findings.length === 0) return undefined;
	const hasError = findings.some((f) => f.severity === "error");
	const header = hasError
		? "## Host note — fence validation from your previous reply"
		: "## Host note — geometry construction check from your previous reply";
	const directive = hasError
		? "One or more visual fences in your previous message failed to render. Open your reply with the corrected fence — no apology, no explanation of the bug:"
		: "Your previous geometry fence rendered, but has a construction warning to keep in mind if you revise it:";

	const lines: string[] = [header, directive];
	for (const finding of findings) {
		if (lines.length >= MAX_NOTE_LINES) break;
		const tag = finding.severity === "error" ? "error" : "warning";
		lines.push(`- ${finding.language} #${finding.index} (${tag}): ${finding.message}`);
	}

	const joined = lines.join("\n");
	return joined.length > MAX_NOTE_CHARS ? `${joined.slice(0, MAX_NOTE_CHARS - 1)}…` : joined;
}

/**
 * Inspect only the most recent assistant message with text in a transcript and
 * return a host repair note if any fence failed or triggered a warning.
 */
export function fenceRepairForMessages(messages: readonly unknown[]): string | undefined {
	for (let i = messages.length - 1; i >= 0; i -= 1) {
		const message = messages[i];
		if ((message as { role?: string } | null)?.role !== "assistant") continue;
		const text = messageTextForCounts(message);
		if (!text) continue;
		return fenceRepairNote(lintFences(text));
	}
	return undefined;
}

/** Tally fence failures and warnings across all assistant messages in one session. */
export function lintSessionFences(messages: readonly unknown[]): SessionFenceLintSummary {
	const failures: Partial<Record<LintableFenceLanguage, number>> = {};
	const warnings: Partial<Record<LintableFenceLanguage, number>> = {};
	for (const message of messages) {
		if ((message as { role?: string } | null)?.role !== "assistant") continue;
		const text = messageTextForCounts(message);
		if (!text) continue;
		for (const finding of lintFences(text)) {
			if (finding.severity === "error") {
				failures[finding.language] = (failures[finding.language] ?? 0) + 1;
			} else {
				warnings[finding.language] = (warnings[finding.language] ?? 0) + 1;
			}
		}
	}
	return { failures, warnings };
}
