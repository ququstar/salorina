"use client";

import { createContext, useContext } from "react";
import { ArrowUpRightIcon } from "lucide-react";
import { Hint } from "@/components/ui/hint";
import { sourceDomain } from "@/lib/source-label";
import { cn } from "@/lib/utils";

export interface ResearchSourceEntry {
	index: number;
	title: string;
	url: string;
}

/**
 * Optional map of source URL → 1-based footnote index provided by
 * ResearchBriefCard so inline links in the brief render as compact editorial
 * superscript indices [1], [2], … instead of raw anchors.
 */
export const ResearchSourcesContext = createContext<ReadonlyMap<string, ResearchSourceEntry> | null>(null);

export function useResearchSource(href: string | undefined): ResearchSourceEntry | undefined {
	const map = useContext(ResearchSourcesContext);
	if (!map || !href) return undefined;
	return map.get(href);
}

/** Inline editorial domain tag (e.g. `wikipedia.org ↗`), sharp 2px radius, hairline border. */
export function SourceLabel({
	href,
	domain,
	title,
	onClick,
	className,
}: {
	href: string;
	domain?: string;
	title?: string;
	onClick?: React.MouseEventHandler<HTMLAnchorElement>;
	className?: string;
}) {
	const display = domain ?? sourceDomain(href);
	const tooltip = title ? `${title} — ${href}` : href;
	return (
		<Hint label={tooltip} side="top">
			<a
				href={href}
				target="_blank"
				rel="noopener noreferrer"
				data-testid="source-label"
				onClick={onClick}
				className={cn(
					"mx-0.5 inline-flex items-center gap-0.5 rounded-[2px] border border-border/70 bg-transparent px-1.5 py-0 align-baseline font-ui text-[0.78em] leading-[1.35] text-muted-foreground no-underline transition-colors duration-150 hover:border-foreground/50 hover:text-foreground",
					className,
				)}
			>
				<span className="max-w-[18ch] truncate">{display}</span>
				<ArrowUpRightIcon aria-hidden="true" className="size-[0.85em] shrink-0 opacity-75" />
			</a>
		</Hint>
	);
}

/** Compact superscript footnote badge `[1]` for research brief citations. */
export function SourceIndex({
	index,
	href,
	title,
	onClick,
	className,
}: {
	index: number;
	href: string;
	title?: string;
	onClick?: React.MouseEventHandler<HTMLAnchorElement>;
	className?: string;
}) {
	const tooltip = title ? `[${index}] ${title} — ${sourceDomain(href)}` : `[${index}] ${href}`;
	return (
		<sup className="mx-0.5 align-super leading-none">
			<Hint label={tooltip} side="top">
				<a
					href={href}
					target="_blank"
					rel="noopener noreferrer"
					data-testid="source-index"
					aria-label={tooltip}
					onClick={onClick}
					className={cn(
						"inline-flex items-center justify-center rounded-[2px] border border-border/70 bg-transparent px-1 py-[1px] font-mono text-[0.7em] leading-none text-muted-foreground no-underline transition-colors duration-150 hover:border-foreground/60 hover:text-foreground",
						className,
					)}
				>
					{index}
				</a>
			</Hint>
		</sup>
	);
}
