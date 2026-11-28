import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { BranchWaterfallRail } from "../components/review/branch-waterfall.tsx";
import type {
	ReviewMaterialLeaf,
	ReviewRailBucket,
	ReviewRailCategory,
} from "../lib/review-workbench.ts";
import { hover, setupDom, type Harness } from "./review-dom.tsx";

let harness: Harness | null = null;

afterEach(async () => {
	if (harness) {
		await harness.dispose();
		harness = null;
	}
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function leaf(id: string, category: ReviewRailCategory, title: string): ReviewMaterialLeaf {
	return {
		id,
		category,
		groupKey: `${category}:asset`,
		groupLabel: "asset",
		title,
		subtitle: "sub",
		preview: `preview of ${title}`,
		sourceKind: "asset",
		refId: id,
	} as unknown as ReviewMaterialLeaf;
}

function bucket(category: ReviewRailCategory, items: ReviewMaterialLeaf[]): ReviewRailBucket {
	return {
		category,
		groups: items.length > 0 ? [{ key: `${category}:asset`, label: "asset", items }] : [],
		total: items.length,
	};
}

function bucketsFor(externalCount = 0): Record<ReviewRailCategory, ReviewRailBucket> {
	return {
		notes: bucket("notes", [leaf("n1", "notes", "行列式笔记")]),
		lessons: bucket("lessons", []),
		visuals: bucket("visuals", []),
		external: bucket(
			"external",
			Array.from({ length: externalCount }, (_, i) => leaf(`e${i}`, "external", `外部材料 ${i}`)),
		),
	};
}

function props(overrides: Record<string, unknown> = {}) {
	return {
		buckets: bucketsFor(),
		openedIds: new Set<string>(),
		onOpenLeaf: () => {},
		...overrides,
	};
}

/**
 * REV-3..6 scope: the rail top bar has three mutually exclusive external-cluster
 * branches. None of them had a test, which is how an upload entry point can
 * silently disappear.
 */
describe("BranchWaterfallRail external cluster (three render branches)", () => {
	it("offers an upload entry point when there is nothing external yet", async () => {
		harness = await setupDom();
		const { root, document } = harness;
		await act(async () => {
			root.render(<BranchWaterfallRail {...props({ onPickExternalFiles: () => {} })} />);
		});
		assert.ok(document.querySelector("[data-testid='review-rail-upload']"), "the empty state still exposes '+ external'");
		assert.equal(
			document.querySelector("[data-testid='review-rail-external']"),
			null,
			"no external bucket item trigger when the bucket is empty",
		);
	});

	it("shows the bucket trigger plus the icon upload button when externals exist", async () => {
		harness = await setupDom();
		const { root, document } = harness;
		await act(async () => {
			root.render(
				<BranchWaterfallRail {...props({ buckets: bucketsFor(2), onPickExternalFiles: () => {} })} />,
			);
		});
		assert.ok(document.querySelector("[data-testid='review-rail-external']"), "the external bucket is reachable");
		assert.ok(document.querySelector("[data-testid='review-rail-upload']"), "adding more externals stays possible");
	});

	it("renders only the bucket trigger when no upload handler is wired", async () => {
		harness = await setupDom();
		const { root, document } = harness;
		await act(async () => {
			root.render(<BranchWaterfallRail {...props()} />);
		});
		assert.equal(document.querySelector("[data-testid='review-rail-upload']"), null);
		assert.ok(document.querySelector("[data-testid='review-rail-external']"), "the bucket trigger always renders");
	});

	it("auto-expands the first group so its leaves are reachable at once", async () => {
		harness = await setupDom();
		const { root, document } = harness;
		await act(async () => {
			root.render(<BranchWaterfallRail {...props()} />);
		});
		await act(async () => {
			document.querySelector<HTMLButtonElement>("[data-testid='review-rail-notes']")!.click();
		});
		assert.ok(document.querySelector("[data-testid='review-waterfall-panel']"), "the categories panel opens");
		// `branch-waterfall.tsx:180` seeds `expandedGroups` with the FIRST group, so
		// its leaves are visible without another click (clicking would collapse it —
		// which is what made an earlier version of this file look broken).
		assert.ok(document.querySelector("[data-testid='waterfall-leaf']"), "the first group's leaf is visible");
		assert.equal(
			document.querySelector<HTMLElement>("[data-testid='waterfall-group-notes:asset']")!.getAttribute("aria-expanded"),
			"true",
			"the group reports itself expanded",
		);
	});
});

/**
 * REV-5 mouse bridge: the hover preview opens after ~140ms, and closing is
 * delayed by HOVER_CLOSE_MS (120ms) so the pointer can cross the gap from the
 * row onto the card without the card vanishing under it.
 */
describe("BranchWaterfallRail hover preview bridge (REV-5)", () => {
	async function openPanelWithLeaf() {
		harness = await setupDom();
		const { root, document } = harness;
		await act(async () => {
			root.render(<BranchWaterfallRail {...props()} />);
		});
		await act(async () => {
			document.querySelector<HTMLButtonElement>("[data-testid='review-rail-notes']")!.click();
		});
		const row = document.querySelector<HTMLElement>("[data-testid='waterfall-leaf']");
		assert.ok(row, "the first group is expanded by default");
		return row!;
	}

	it("opens after the short hover delay, not on the first mouseover", async () => {
		const row = await openPanelWithLeaf();
		await act(async () => {
			hover(row, "mouseover");
		});
		assert.equal(document.querySelector("[data-testid='waterfall-preview-card']"), null, "no instant preview");
		// A synchronous check cannot tell a 140ms delay from a 0ms one (`setTimeout`
		// is a macrotask either way), so probe in between: the open timer must still
		// be pending at 60ms.
		await act(async () => {
			await sleep(60);
		});
		assert.equal(
			document.querySelector("[data-testid='waterfall-preview-card']"),
			null,
			"the ~140ms open delay is real, not an immediate show",
		);
		await act(async () => {
			await sleep(110);
		});
		assert.ok(document.querySelector("[data-testid='waterfall-preview-card']"), "the preview opens after the delay");
	});

	// NOTE (gate, 2026-11-28): the CLOSING half of the mouse bridge (leaving the
	// row keeps the card for HOVER_CLOSE_MS=120 and the pointer may cross onto it)
	// is NOT covered here. Driving it -- mount, hover, wait, leave -- crashes the
	// linkedom + framer-motion harness with `RangeError: Array buffer allocation
	// failed` after ~23s, i.e. the harness dies before any assertion can run; that
	// is a harness limit, not a product failure. The OPEN delay (140ms, no instant
	// preview) and the pure clamp are covered; the close half needs a real browser
	// or a fake-timer harness. Recorded in GATE_STATUS, not claimed as verified.
});