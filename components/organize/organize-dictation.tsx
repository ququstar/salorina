"use client";

import type { Dictation } from "@/components/dictation";
import { DictationBar } from "@/components/dictation";
import { cn } from "@/lib/utils";

/**
 * Scope raw `useDictation` controller to the primary Organize surface (`"main"`).
 * Matches `components/chat.tsx` (`dictation`), treating omitted `destinationId`
 * in unit-test stubs as primary.
 */
export function toPrimaryOrganizeDictation(raw: Dictation): Dictation {
	const owns = !raw.destinationId || raw.destinationId === "main";
	return {
		...raw,
		phase: owns ? raw.phase : "idle",
		active: owns && raw.active,
		error: owns ? raw.error : null,
		blocked: !owns && raw.active,
	};
}

/**
 * Scope raw `useDictation` controller to a specific Stage 1 card side-ask
 * (`organize:side:<materialId>`), using `toggleFor` / `finishFor` so side
 * speech never leaks into `"main"` or another card's draft.
 */
export function toSideOrganizeDictation(
	raw: Dictation,
	materialId: string,
	append: (text: string) => void,
): Dictation {
	const destinationId = `organize:side:${materialId}`;
	const owns = raw.destinationId === destinationId;
	return {
		...raw,
		destinationId,
		phase: owns ? raw.phase : "idle",
		active: owns && raw.active,
		error: owns ? raw.error : null,
		blocked: raw.active && !owns,
		toggle: () => {
			if (raw.toggleFor) raw.toggleFor({ id: destinationId, append });
			else raw.toggle();
		},
		finish: () => (raw.finishFor ? raw.finishFor(destinationId) : raw.finish()),
	};
}

/**
 * Wrapper around native `<DictationBar>` for Organize surfaces. It does NOT opt
 * preserves authentic mic toggle, live RMS meter, `/api/stt/health` probing,
 * keyless Settings deep-link, `⌘D`, and `Esc`, while opting into `DictationBar`'s
 * into the compact `editorial` pill: the dock is wide, so the native full-width bar\n * (the same long strip the chat composer uses) is the intended look.
 */
export function OrganizeDictationBar({
	dictation,
	disabled = false,
	className,
}: {
	dictation: Dictation;
	disabled?: boolean;
	className?: string;
}) {
	return (
		<div
			data-testid="organize-dictation-wrap"
			className={cn(
				"flex items-center",
				dictation.active ? "min-w-0 flex-1" : "shrink-0",
				className,
			)}
		>
			<DictationBar dictation={dictation} disabled={disabled} editorial />
		</div>
	);
}
