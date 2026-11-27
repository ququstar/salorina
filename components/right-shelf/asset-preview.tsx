"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "@/lib/i18n/locale-context";

/**
 * Hover preview for a shelf asset (salt fork, 2026-11-27).
 *
 * The shelf row truncates its title and shows `kind · format`; this card is the
 * "what is this actually" answer without opening it. Native to the app: card
 * surface, one border, one shadow, the same fonts and muted meta line.
 *
 * Formats are previewed by their own nature:
 *   png   — already a data URL, shown as an image
 *   svg   — wrapped in a data URL (never injected as markup)
 *   html  — sandboxed iframe, scripts allowed, same-origin NOT allowed, inert
 *   md/text/mermaid — the first lines of the text itself
 */

export interface PreviewAnchor {
	id: string;
	rect: { top: number; left: number; height: number };
}

interface AssetPayload {
	id: string;
	title: string;
	kind: string;
	format: "svg" | "mermaid" | "html" | "md" | "png" | "text";
	createdAt: string;
	content: string;
}

const cache = new Map<string, AssetPayload>();
const CARD_WIDTH = 320;
const CARD_MAX_HEIGHT = 300;

function within(value: number, low: number, high: number): number {
	return Math.min(Math.max(value, low), high);
}

function TextPreview({ content }: { content: string }) {
	const lines = content.split("\n").slice(0, 12).join("\n");
	return (
		<pre className="max-h-[180px] overflow-hidden whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-muted-foreground">
			{lines}
		</pre>
	);
}

export function AssetPreviewCard({ anchor, onClose }: { anchor: PreviewAnchor; onClose: () => void }) {
	const { locale } = useLocale();
	const [asset, setAsset] = useState<AssetPayload | null>(cache.get(anchor.id) ?? null);
	const [failed, setFailed] = useState(false);
	const openedFor = useRef(anchor.id);

	useEffect(() => {
		openedFor.current = anchor.id;
		const cached = cache.get(anchor.id);
		if (cached) {
			setAsset(cached);
			return;
		}
		let alive = true;
		void fetch(`/api/assets/${encodeURIComponent(anchor.id)}`)
			.then((res) => res.json())
			.then((json: { asset?: AssetPayload }) => {
				if (!alive || !json.asset) return;
				cache.set(anchor.id, json.asset);
				if (openedFor.current === anchor.id) setAsset(json.asset);
			})
			.catch(() => {
				if (alive) setFailed(true);
			});
		return () => {
			alive = false;
		};
	}, [anchor.id]);

	const top = within(anchor.rect.top, 12, Math.max(12, window.innerHeight - CARD_MAX_HEIGHT - 12));
	const left = Math.max(12, anchor.rect.left - CARD_WIDTH - 10);
	const created = asset ? new Date(asset.createdAt) : null;

	return (
		<div
			role="tooltip"
			data-testid="asset-preview"
			onMouseLeave={onClose}
			className="fixed z-50 flex flex-col gap-1.5 rounded-lg border border-border bg-card p-2.5 shadow-xl"
			style={{ top, left, width: CARD_WIDTH }}
		>
			{failed ? (
				<p className="text-xs text-muted-foreground">—</p>
			) : !asset ? (
				<p className="text-xs text-muted-foreground">…</p>
			) : (
				<>
					<p className="line-clamp-2 font-prose text-sm leading-snug text-foreground">{asset.title}</p>
					<p className="truncate font-mono text-[11px] text-muted-foreground">
						{asset.kind} · {asset.format}
						{created ? ` · ${created.toLocaleDateString(locale === "zh-CN" ? "zh-CN" : "en-GB")}` : ""}
					</p>
					<div className="mt-0.5 overflow-hidden rounded-sm border border-border/60 bg-background/60">
						{asset.format === "png" ? (
							// eslint-disable-next-line @next/next/no-img-element
							<img src={asset.content} alt={asset.title} className="max-h-[180px] w-full object-contain" />
						) : asset.format === "svg" ? (
							// eslint-disable-next-line @next/next/no-img-element
							<img
								src={`data:image/svg+xml;utf8,${encodeURIComponent(asset.content)}`}
								alt={asset.title}
								className="max-h-[180px] w-full object-contain"
							/>
						) : asset.format === "html" ? (
							<iframe
								title={asset.title}
								sandbox="allow-scripts"
								scrolling="no"
								tabIndex={-1}
								aria-hidden
								className="pointer-events-none h-[170px] w-full bg-white"
								srcDoc={asset.content}
							/>
						) : (
							<div className="p-1.5">
								<TextPreview content={asset.content} />
							</div>
						)}
					</div>
				</>
			)}
		</div>
	);
}
