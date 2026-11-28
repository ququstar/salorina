"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileTextIcon, ImageIcon, XIcon } from "lucide-react";
import { useLocale } from "@/lib/i18n/locale-context";

/** What the viewer needs to show an original. Every surface that lists material
 *  (organize stage 1 cards, organize stage 2 reference rail, review rail, and the
 *  future hands-on desk) can build this from its own item shape. */
export interface MaterialViewTarget {
	title: string;
	subtitle?: string;
	summary?: string;
	sourceKind: "chat" | "asset" | "external";
	refId: string;
	/** Inline text already in hand (dropped files, pasted notes). */
	content?: string;
	imageDataUrl?: string;
	/** Asset format ("html", "svg", "md", ...). HTML/SVG render, everything else is text. */
	format?: string;
}

/**
 * A closable window onto the ORIGINAL material.
 *
 * Owner rule 2026-11-28: a title or file name is not enough to know what a piece
 * of material IS, and a hover preview is not enough either — every material must
 * open its source in its own window. This is the shared shell for that: the
 * capability belongs to the material, not to one workbench, so organize / review /
 * hands-on all mount the same thing.
 *
 * Content resolution, in order: inline text -> the owning endpoint (chat transcript
 * or asset body) -> the hover summary with an honest "original unavailable" note.
 */
export function MaterialViewer({
	target,
	onClose,
}: {
	target: MaterialViewTarget | null;
	onClose: () => void;
}) {
	const { locale } = useLocale();
	const zh = locale !== "en";
	const [body, setBody] = useState<string | null>(null);
	const [state, setState] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
	const panelRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!target) {
			setBody(null);
			setState("idle");
			return;
		}
		if (target.content && target.content.trim()) {
			setBody(target.content);
			setState("ready");
			return;
		}
		let alive = true;
		setState("loading");
		const load = async () => {
			try {
				const url =
					target.sourceKind === "chat"
						? `/api/chats/${encodeURIComponent(target.refId)}/markdown`
						: `/api/assets/${encodeURIComponent(target.refId)}`;
				const res = await fetch(url, { cache: "no-store" });
				if (!res.ok) throw new Error(String(res.status));
				const type = res.headers.get("content-type") ?? "";
				if (type.includes("application/json")) {
					const data = (await res.json()) as { content?: unknown; asset?: { content?: unknown } };
					const text =
						typeof data.content === "string"
							? data.content
							: typeof data.asset?.content === "string"
								? data.asset.content
								: "";
					if (!alive) return;
					if (text.trim()) {
						setBody(text);
						setState("ready");
					} else {
						setState("unavailable");
					}
				} else {
					const text = await res.text();
					if (!alive) return;
					if (text.trim()) {
						setBody(text);
						setState("ready");
					} else {
						setState("unavailable");
					}
				}
			} catch {
				if (alive) setState("unavailable");
			}
		};
		void load();
		return () => {
			alive = false;
		};
	}, [target]);

	/** HTML / SVG / IMAGE assets are meant to be looked AT, not read as source. */
	const format = (target?.format ?? "").toLowerCase();
	const looksLikeMarkup = /^\s*<(!doctype|html|svg|div|script|style)/i.test((body ?? "").trim());
	const isRenderable = format === "html" || format === "htm" || format === "svg" || looksLikeMarkup;

	const close = useCallback(() => onClose(), [onClose]);

	useEffect(() => {
		if (!target) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopPropagation();
			close();
		};
		document.addEventListener("keydown", onKey, true);
		return () => document.removeEventListener("keydown", onKey, true);
	}, [target, close]);

	if (!target) return null;

	return (
		<div
			data-testid="material-viewer"
			className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-6 backdrop-blur-sm"
			onClick={close}
			role="presentation"
		>
			<div
				ref={panelRef}
				role="dialog"
				aria-modal="true"
				aria-label={target.title}
				onClick={(e) => e.stopPropagation()}
				className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm"
			>
				<div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/70 px-4 py-2.5">
					<div className="min-w-0">
						<div className="flex items-center gap-1.5">
							{target.imageDataUrl ? (
								<ImageIcon className="size-3.5 shrink-0 text-muted-foreground" />
							) : (
								<FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
							)}
							<h2 className="truncate font-ui text-sm font-medium text-foreground">{target.title}</h2>
						</div>
						{target.subtitle ? (
							<p className="truncate font-mono text-[10px] text-muted-foreground/70">{target.subtitle}</p>
						) : null}
					</div>
					<button
						type="button"
						data-testid="material-viewer-close"
						aria-label={zh ? "关闭原件" : "Close original"}
						onClick={close}
						className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[3px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					>
						<XIcon className="size-3.5" />
					</button>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
					{target.imageDataUrl ? (
						// eslint-disable-next-line @next/next/no-img-element
						<img
							src={target.imageDataUrl}
							alt={target.title}
							className="mb-3 max-h-[50vh] w-full rounded-[3px] border border-border/60 object-contain"
						/>
					) : null}
					{state === "loading" ? (
						<p className="font-ui text-xs text-muted-foreground">{zh ? "正在打开原件…" : "Opening the original…"}</p>
					) : null}
					{state === "ready" && body ? (
						/* Owner report 2026-11-28: an HTML demo showed up as raw source. Demos and
						   figures are meant to RUN, so they render in a sandboxed frame instead of a
						   <pre>. allow-scripts keeps interactive demos alive; no same-origin access. */
						isRenderable ? (
							<iframe
								title={target.title}
								sandbox="allow-scripts"
								srcDoc={body}
								className="h-[62vh] w-full rounded-[3px] border border-border/60 bg-white"
							/>
						) : (
							<pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-foreground">
								{body}
							</pre>
						)
					) : null}
					{state === "unavailable" ? (
						<div className="flex flex-col gap-2">
							<p className="font-ui text-xs text-muted-foreground">
								{zh
									? "原件读不出来（可能已被删除或还在生成）。下面是这条材料的摘要："
									: "The original could not be read (deleted, or still generating). Here is its summary:"}
							</p>
							<p className="whitespace-pre-wrap font-ui text-xs leading-relaxed text-foreground">
								{target.summary || "—"}
							</p>
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
}
