/**
 * The shelf tool's composition root (salt fork, 2026-11-28).
 *
 * Keeps the tool itself pure: this file is the only place that knows the
 * asset store, the course store, and the chat store at the same time, and it
 * lives on the server side of the same seam as buildCourseCatalog.
 */
import { assetImageBytes, createAsset, getShelfStats, openAsset, pageAssets } from "../store/assets.ts";
import { getCourse } from "../store/courses.ts";
import { learnerImageFromBytes } from "../agent/tools/learner-image.ts";
import type { ShelfContext, ShelfSummary } from "../agent/tools/shelf.ts";
import { shelfSummaryFrom } from "../agent/tools/shelf.ts";
import type { Asset } from "../core/assets.ts";
import type { ShowImageDetails } from "../core/contracts.ts";
import type { ChatStore } from "../core/ports.ts";

export interface ShelfContextOptions {
	chatId: string;
	chatStore: Pick<ChatStore, "saveImageSnapshot">;
}

function courseTitle(courseId: string): string | null {
	try {
		return getCourse(courseId)?.name ?? null;
	} catch {
		return null;
	}
}

export function buildShelfContext({ chatId, chatStore }: ShelfContextOptions): ShelfContext {
	return {
		stats: (): ShelfSummary | null => shelfSummaryFrom(getShelfStats(), courseTitle),
		page: (query) => pageAssets(query),
		open: (id) => openAsset(id),
		courseTitle,
		// A png on the shelf is shown, not described: same result shape as
		// show_image, so the learner sees the picture and the teacher gets one
		// line back. The bytes come from the record's data URL.
		showImage: async (asset: Asset) => {
			const bytes = assetImageBytes(asset);
			if (!bytes) throw new Error(`"${asset.title}" has no readable PNG data.`);
			const image = await learnerImageFromBytes(bytes, `shelf/${asset.id}.png`);
			chatStore.saveImageSnapshot(chatId, image.snapshotId, image);
			const details: ShowImageDetails = {
				path: image.path,
				caption: asset.title,
				mimeType: image.mimeType,
				snapshotId: image.snapshotId,
				width: image.width,
				height: image.height,
			};
			return {
				text: `Shown to the learner from the shelf: "${asset.title}" (${image.width}×${image.height}). The image is not sent back to you.`,
				details,
			};
		},
	};
}

/**
 * Learner-facing writes (2026-11-30): a file the teacher wrote into the session
 * workspace becomes a shelf asset, so the learner can open / save-as it without
 * hunting for a path. This is the composition root — the agent-side tool only
 * receives the function (architecture: agent never imports the store).
 */
export function registerWorkspaceFile(input: {
	chatId: string;
	courseId?: string;
	courseType?: string;
	file: string;
	title?: string;
	content: string;
	format: "svg" | "mermaid" | "html" | "md" | "png" | "text";
}): string {
	const result = createAsset({
		kind: "note",
		format: input.format,
		title: input.title?.trim() || input.file,
		content: input.content,
		sourceChatId: input.chatId,
		...(input.courseId ? { courseId: input.courseId } : {}),
		...(input.courseType ? { courseType: input.courseType as never } : {}),
	});
	return result.ok ? result.asset.id : "shelf skipped";
}
