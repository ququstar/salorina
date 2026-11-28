import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { DeskSurface } from "../components/review/desk-surface.tsx";
import type { DeskMaterial } from "../lib/review-workbench.ts";
import { setupDom, type Harness } from "./review-dom.tsx";

let harness: Harness | null = null;

afterEach(async () => {
	if (harness) {
		await harness.dispose();
		harness = null;
	}
});

const material: DeskMaterial = {
	id: "m1",
	title: "行列式笔记",
	category: "notes",
	sourceKind: "asset",
	refId: "asset-1",
	content: "第一段：行列式是面积缩放因子。\n\n第二段：交换两行会改变符号。",
};

function props() {
	return {
		materials: [material],
		activeMaterialId: "m1",
		quickPicks: [],
		onSelectMaterial: () => {},
		onCloseMaterial: () => {},
		onOpenLeaf: () => {},
		onDropLeafId: () => {},
		onDropExternalFiles: () => {},
		onPointAsk: () => {},
		onPickExternalFiles: () => {},
	};
}

/**
 * REV-6: the point-to-ask bar used to sit at `-top-8` for every block, so on the
 * FIRST block it floated out of the scroll container and got clipped. Block 0
 * now places the bar INSIDE the block (`data-placement="inside"` + `top-1.5`).
 */
describe("DeskSurface point-to-ask placement (REV-6 block-0 clipping)", () => {
	it("places block 0's bar inside the block and later blocks above it", async () => {
		harness = await setupDom();
		const { root, document } = harness;

		await act(async () => {
			root.render(<DeskSurface {...props()} />);
		});

		const blocks = [...document.querySelectorAll("[data-testid='desk-block']")];
		assert.ok(blocks.length >= 2, `expected >= 2 addressable blocks, got ${blocks.length}`);

		await act(async () => {
			(blocks[0] as HTMLElement).click();
		});
		const first = document.querySelector<HTMLElement>("[data-testid='point-to-ask-bar']");
		assert.ok(first, "clicking a block reveals its point-to-ask bar");
		assert.equal(first!.getAttribute("data-placement"), "inside", "block 0 must not float above the first row");
		assert.match(first!.className, /\btop-1\.5\b/, "block 0 is positioned inside the block");
		assert.ok(!/\B-top-8\b/.test(first!.className), "block 0 must not use the clipped -top-8 offset");

		await act(async () => {
			(blocks[1] as HTMLElement).click();
		});
		// Exit transitions may leave the previous bar in the DOM for a frame, so
		// look for the bar that actually belongs to block 1.
		const bars = [...document.querySelectorAll<HTMLElement>("[data-testid='point-to-ask-bar']")];
		const above = bars.find((bar) => bar.getAttribute("data-placement") === "above");
		assert.ok(above, `expected a bar placed above (got ${bars.map((b) => b.getAttribute("data-placement")).join(", ")})`);
		assert.match(above!.className, /\B-top-8\b/, "later blocks keep the above-the-row offset");
	});
});
