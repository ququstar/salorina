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

	// NOTE (gate, 2026-11-28): the hover-preview mouse bridge (REV-5: 140ms open,
	// HOVER_CLOSE_MS=120 close, pointer moving onto the card) has NO behavioural
	// test yet. The rail's group expansion does not render `waterfall-leaf` rows
	// under linkedom (the panel opens and the group toggles, yet no leaf appears),
	// so the hover path cannot be driven from this harness yet. The pure clamp
	// helper IS covered in tests/review-waterfall-clamp.test.ts. Recorded as an
	// open gap in GATE_STATUS rather than pretending the behaviour is verified.
});