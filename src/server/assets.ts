/**
 * Asset service (salt fork, contract 3, 2026-11-25).
 *
 * The shelf and the folder drawer are the SAME endpoint with different
 * filters — a shelf is `?courseId=x`, a folder is `?kind=y`. Two endpoints
 * would be two pagination stories and two caching stories for one dataset.
 */
import {
	createAsset,
	deleteAsset,
	listAssets,
	openAsset,
	updateAsset,
	type AssetFilter,
} from "../store/assets.ts";

export { createAsset, deleteAsset, listAssets, openAsset, updateAsset };
export type { AssetFilter };
