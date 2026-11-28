"use client";

import { useMemo } from "react";
import { DispatchCard } from "@/components/artifacts/dispatch-card";
import { MessageResponse } from "@/components/ai-elements/message";
import { AssetSaveButton, useAssetDragProps } from "@/components/right-shelf/asset-save-button";
import { useRightShelf } from "@/components/right-shelf/right-shelf-context";
import { useFeatures } from "@/components/features-provider";
import { ResearchSourcesContext, type ResearchSourceEntry } from "@/components/source-ref";
import { sourceDomain } from "@/lib/source-label";
import { isWebSourceUrl, type ArtifactPartProps, type PdfResult, type ResearchResult } from "@/src/core";

/**
 * The research tool-call box (contracts.ts "THE ASYNC PROTOCOL" §4).
 *
 * The part's output is the fire-and-forget dispatch ACK — the box itself is
 * the DispatchCard (live status via the chat view's jobs feed; quiet one-liner
 * once delivered). The research brief itself no longer renders from the
 * tool part at all: it rides the steer message (the user-role delivery
 * injected after the wake turn) and renders there via ResearchBriefCard.
 */
export function JobCard({ part }: ArtifactPartProps) {
	if (part.state !== "output-available") return null;
	return <DispatchCard toolCallId={part.toolCallId} kind="research" />;
}

/**
 * The pdf dispatch box (sources v0) — the same async-protocol idiom as
 * JobCard: the ack output drives a DispatchCard (live "PDF reader" status
 * via the chat view's jobs feed); the brief itself rides the steer message
 * and renders under the PDF-complete badge in the transcript.
 */
export function PdfJobCard({ part }: ArtifactPartProps) {
	if (part.state !== "output-available") return null;
	return <DispatchCard toolCallId={part.toolCallId} kind="pdf" />;
}

/**
 * The PDF reading brief (sources v0) — markdown body + the consulted-pages
 * line. Exported: the steer card renders it under the PDF-complete badge,
 * the same expand-on-demand idiom as research.
 */
export function PdfBriefCard({ output }: { output: unknown }) {
	const result = output as PdfResult | undefined;
	if (!result || typeof result.brief !== "string") {
		return (
			<div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
				PDF reading completed, but the result could not be displayed.
			</div>
		);
	}
	const failed = result.brief.startsWith("PDF failed");
	// Read = extract/render output entered the loop; consulted = every page
	// incl. search hits (the full audit set — the brief's citations may point
	// there). The ?? fallbacks tolerate pre-split persisted records.
	const readList = result.pagesRead ?? result.pagesConsulted ?? [];
	const consultedList = result.pagesConsulted ?? [];
	return (
		<div className="rounded-xl border bg-card p-4 text-card-foreground" data-testid="pdf-brief-card">
			<div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
				PDF brief
				{failed && <span className="rounded bg-error/15 px-1.5 py-0.5 text-error">failed</span>}
			</div>
			<div className="text-sm [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
				<MessageResponse>{result.brief}</MessageResponse>
			</div>
			{!failed && readList.length > 0 && (
				<div className="mt-3 border-t pt-2 text-xs text-muted-foreground">
					Pages read: {readList.join(", ")}
				</div>
			)}
			{!failed && consultedList.length > readList.length && (
				<div className="mt-3 border-t pt-2 text-xs text-muted-foreground">
					Pages consulted: {consultedList.join(", ")}
				</div>
			)}
		</div>
	);
}

/**
 * The research brief — markdown body + a small source link list. Exported:
 * the steer card (sub-agent result delivery) renders the same artifact.
 */
export function ResearchBriefCard({ output }: { output: unknown }) {
	const { openCitation } = useRightShelf();
	const { features } = useFeatures();
	const result = output as ResearchResult | undefined;
	const briefPayload = {
		kind: "brief" as const,
		title: result?.sources?.[0]?.title ?? "Research brief",
		format: "md" as const,
		content: result?.brief ?? "",
	};
	const dragProps = useAssetDragProps(briefPayload);
	const sourceMap = useMemo(() => {
		const map = new Map<string, ResearchSourceEntry>();
		(result?.sources ?? []).forEach((s, idx) => {
			if (isWebSourceUrl(s.url) && !map.has(s.url)) {
				map.set(s.url, { index: idx + 1, title: s.title, url: s.url });
			}
		});
		return map;
	}, [result?.sources]);
	if (!result || typeof result.brief !== "string") {
		return (
			<div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
				Research completed, but the result could not be displayed.
			</div>
		);
	}
	const failed = result.brief.startsWith("Research failed");
	return (
		<div className="rounded-xl border bg-card p-4 text-card-foreground" data-testid="research-brief-card" {...dragProps}>
			<div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
				<span className="flex items-center gap-2">
					Research brief
					{failed && <span className="rounded bg-error/15 px-1.5 py-0.5 text-error">failed</span>}
				</span>
				{!failed && <AssetSaveButton payload={briefPayload} />}
			</div>
			<div className="text-sm [&_p:first-child]:mt-0 [&_p:last-child]:mb-0">
				<ResearchSourcesContext.Provider value={sourceMap}>
					<MessageResponse>{result.brief}</MessageResponse>
				</ResearchSourcesContext.Provider>
			</div>
			{result.sources.length > 0 && (
				<div className="mt-3 border-t border-border/70 pt-2">
					<div className="mb-1.5 text-[11px] font-medium uppercase tracking-widest text-muted-foreground/70">Sources</div>
					<ol className="flex flex-col gap-1 text-xs">
						{result.sources.map((s, idx) => (
							<li key={`${s.url}-${idx}`} className="flex items-baseline gap-2 truncate">
								<span className="w-4 shrink-0 text-right font-mono text-[11px] text-muted-foreground/70">
									{idx + 1}
								</span>
								{isWebSourceUrl(s.url) ? (
									<a
										href={s.url}
										target="_blank"
										rel="noopener noreferrer"
										onClick={(e) => {
											if (features.citationSidebar && features.rightShelf) {
												e.preventDefault();
												openCitation(s.url);
											}
										}}
										className="min-w-0 truncate text-foreground/90 underline-offset-2 hover:text-foreground hover:underline"
									>
										<span>{s.title}</span>
										<span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
											— {sourceDomain(s.url)}
										</span>
									</a>
								) : (
									// Saved before sources were limited to http(s): never a link.
									<span className="min-w-0 truncate text-muted-foreground">{s.title}</span>
								)}
							</li>
						))}
					</ol>
				</div>
			)}
		</div>
	);
}
