"use client";

import { useEffect, useState, type DragEvent } from "react";
import { BookmarkCheckIcon, BookmarkIcon } from "lucide-react";
import { useFeatures } from "@/components/features-provider";
import { LH_ASSET_MIME, useRightShelf, type AssetDragPayload } from "@/components/right-shelf/right-shelf-context";
import { useLocale } from "@/lib/i18n/locale-context";

const AUTO_SAVED_KEYS = new Set<string>();

/**
 * Auto-saves an artifact to `/api/assets` once per `dedupeKey` when
 * `features.assetAutoSave` is enabled. Silent on failure (manual save remains available).
 */
export function useAutoSaveAsset(payload: AssetDragPayload | null, dedupeKey: string | undefined) {
	const { features, mounted } = useFeatures();
	const { currentCourseId, notifyAssetsChanged } = useRightShelf();
	useEffect(() => {
		if (!mounted || !features.assetAutoSave || !payload || !payload.content || !dedupeKey) return;
		if (AUTO_SAVED_KEYS.has(dedupeKey)) return;
		AUTO_SAVED_KEYS.add(dedupeKey);
		void fetch("/api/assets", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				kind: payload.kind,
				title: payload.title,
				format: payload.format,
				content: payload.content,
				...(payload.courseId ?? currentCourseId ? { courseId: payload.courseId ?? currentCourseId } : {}),
				...(payload.chatId ? { chatId: payload.chatId } : {}),
			}),
		})
			.then((res) => {
				if (res.ok) notifyAssetsChanged();
				else AUTO_SAVED_KEYS.delete(dedupeKey);
			})
			.catch(() => {
				AUTO_SAVED_KEYS.delete(dedupeKey);
			});
	}, [mounted, features.assetAutoSave, payload, dedupeKey, currentCourseId, notifyAssetsChanged]);
}

/**
 * Quiet icon button placed beside native DownloadIcon on artifact cards.
 * Matches the exact geometry and color tokens of DownloadIcon buttons.
 */
export function AssetSaveButton({ payload }: { payload: AssetDragPayload }) {
	const { enabled, currentCourseId, notifyAssetsChanged } = useRightShelf();
	const { t } = useLocale();
	const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");

	if (!enabled) return null;

	const save = async () => {
		if (status === "saving") return;
		setStatus("saving");
		try {
			const res = await fetch("/api/assets", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					kind: payload.kind,
					title: payload.title,
					format: payload.format,
					content: payload.content,
					...(payload.courseId ?? currentCourseId ? { courseId: payload.courseId ?? currentCourseId } : {}),
					...(payload.chatId ? { chatId: payload.chatId } : {}),
				}),
			});
			if (!res.ok) throw new Error(`status ${res.status}`);
			setStatus("saved");
			notifyAssetsChanged();
		} catch {
			setStatus("failed");
		}
	};

	const label =
		status === "saved"
			? t("shelf.saved")
			: status === "failed"
				? t("asset.saveFailed")
				: t("shelf.save");

	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			data-testid="artifact-save-asset"
			disabled={status === "saving"}
			onClick={() => void save()}
			className={`rounded-md p-1.5 transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40 ${
				status === "failed" ? "text-error" : "text-muted-foreground"
			}`}
		>
			{status === "saved" ? (
				<BookmarkCheckIcon key="saved" className="lh-icon-swap size-3.5" />
			) : (
				<BookmarkIcon key="save" className="size-3.5" />
			)}
		</button>
	);
}

/**
 * Outer-frame drag props for artifact cards.
 * Writes ONLY custom MIME `application/x-lh-asset` (never `Files`), so
 * outer FilePathDropZone ignores card drags completely.
 */
export function useAssetDragProps(payload: AssetDragPayload) {
	const { enabled, currentCourseId, setDraggingAsset } = useRightShelf();
	if (!enabled) return {};
	return {
		draggable: true,
		onDragStart: (e: DragEvent) => {
			const resolvedCourseId = payload.courseId ?? currentCourseId ?? undefined;
			const body: AssetDragPayload = {
				...payload,
				...(resolvedCourseId ? { courseId: resolvedCourseId } : {}),
			};
			e.dataTransfer.setData(LH_ASSET_MIME, JSON.stringify(body));
			e.dataTransfer.effectAllowed = "copy";
			setDraggingAsset(true);
		},
		onDragEnd: () => {
			setDraggingAsset(false);
		},
	};
}
