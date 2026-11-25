"use client";

import { useEffect, useState } from "react";
import { ArrowLeftIcon, ExternalLinkIcon, ShieldAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decideCitationAction, type CitationCheckResult, type CitationDecision } from "@/lib/citation-guard";
import { useLocale } from "@/lib/i18n/locale-context";

export function CitationPane({ url, onBack }: { url: string; onBack: () => void }) {
	const { t } = useLocale();
	const [state, setState] = useState<{ loading: true } | { loading: false; decision: CitationDecision }>({
		loading: true,
	});

	useEffect(() => {
		let alive = true;
		setState({ loading: true });
		fetch(`/api/citation/check?url=${encodeURIComponent(url)}`, { cache: "no-store" })
			.then(async (res) => {
				const data = (await res.json().catch(() => null)) as CitationCheckResult | null;
				if (!alive) return;
				if (!res.ok || !data) {
					setState({
						loading: false,
						decision: {
							mode: "isolate",
							finalUrl: url,
							reason: t("citation.checkFailed"),
						},
					});
					return;
				}
				setState({ loading: false, decision: decideCitationAction(url, data) });
			})
			.catch(() => {
				if (!alive) return;
				setState({
					loading: false,
					decision: {
						mode: "isolate",
						finalUrl: url,
						reason: t("citation.networkError"),
					},
				});
			});
		return () => {
			alive = false;
		};
	}, [url, t]);

	const displayUrl = state.loading ? url : state.decision.finalUrl;

	return (
		<div data-testid="citation-pane" className="flex min-h-0 flex-1 flex-col">
			<div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
				<button
					type="button"
					onClick={onBack}
					className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-1 font-ui text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				>
					<ArrowLeftIcon className="size-3.5" />
					<span>{t("shelf.citationBack")}</span>
				</button>
				<span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" title={displayUrl}>
					{displayUrl}
				</span>
			</div>

			{state.loading ? (
				<div className="px-4 py-6 text-xs text-muted-foreground">{t("shelf.citationChecking")}</div>
			) : state.decision.mode === "embed" ? (
				<iframe
					src={state.decision.finalUrl}
					title={state.decision.finalUrl}
					sandbox="allow-scripts allow-same-origin"
					className="min-h-0 w-full flex-1 bg-white"
					data-testid="citation-iframe"
				/>
			) : (
				<div className="p-3">
					<div
						data-testid="citation-isolated-card"
						className="rounded-xl border bg-card p-4 text-card-foreground"
					>
						<div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
							<ShieldAlertIcon className="size-3.5 shrink-0" />
							<span>{t("citation.blockedTitle")}</span>
						</div>
						<p className="mt-2 text-xs leading-relaxed text-muted-foreground">
							{state.decision.reason}
						</p>
						<p className="mt-2 truncate font-mono text-[11px] text-muted-foreground/80" title={state.decision.finalUrl}>
							{state.decision.finalUrl}
						</p>
						<div className="mt-3">
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={() => window.open(state.decision.finalUrl, "_blank", "noopener,noreferrer")}
							>
								<ExternalLinkIcon className="size-3.5" />
								<span>{t("citation.openBrowser")}</span>
							</Button>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}
