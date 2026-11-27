/**
 * Asset service (salt fork, contract 3, 2026-11-25).
 *
 * The shelf and the folder drawer are the SAME endpoint with different
 * filters — a shelf is `?courseId=x`, a folder is `?kind=y`. Two endpoints
 * would be two pagination stories and two caching stories for one dataset.
 *
 * `pageAssets` (salt fork, 2026-11-28) is the bounded form of `listAssets`:
 * a page plus the true total, served by the SQLite index when the runtime
 * has it and by a directory scan when it does not.
 */
import {
	createAsset,
	deleteAsset,
	getShelfStats,
	listAssets,
	openAsset,
	pageAssets,
	updateAsset,
	type AssetFilter,
} from "../store/assets.ts";

export { createAsset, deleteAsset, getShelfStats, listAssets, openAsset, pageAssets, updateAsset };
export type { AssetFilter };
