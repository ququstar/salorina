import React, { act, useEffect, useRef } from "react";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { parseHTML } from "linkedom";
import type { Dictation } from "../components/dictation.tsx";
import { CornerDeck } from "../components/review/corner-deck.tsx";
import { TutorMargin } from "../components/review/tutor-margin.tsx";
import {
	InteractionLayersProvider,
	useInteractionLayers,
} from "../components/interaction-layers.tsx";
import type { ActiveReviewDeck } from "../lib/review-deck-state.ts";

(globalThis as Record<string, unknown>).React = React;

let dispose: (() => Promise<void>) | null = null;

const deck = (): ActiveReviewDeck =>
	({
		toolCallId: "call_1",
		input: { title: "Deck", cards: [{ id: "c1", front: "front", back: "back" }] },
	}) as unknown as ActiveReviewDeck;

async function setupDom() {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	Object.defineProperty(dom.document, "oninput", { configurable: true, value: null });
	const win = dom.window as unknown as Record<string, unknown>;
	const htmlProto = (dom.window as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
	for (const prop of ["scrollHeight", "clientHeight", "clientWidth", "scrollTop", "offsetHeight", "offsetWidth"] as const) {
		if (!Object.getOwnPropertyDescriptor(htmlProto, prop)) {
			Object.defineProperty(htmlProto, prop, { configurable: true, writable: true, value: 0 });
		}
	}
	const taProto = (dom.window as unknown as { HTMLTextAreaElement: { prototype: HTMLTextAreaElement } })
		.HTMLTextAreaElement.prototype;
	if (!Object.getOwnPropertyDescriptor(taProto, "defaultValue")) {
		Object.defineProperty(taProto, "defaultValue", {
			configurable: true,
			get(this: HTMLTextAreaElement) {
				return this.textContent ?? "";
			},
			set(this: HTMLTextAreaElement, v: string) {
				this.textContent = v ?? "";
			},
		});
	}
	Object.defineProperty(htmlProto, "getBoundingClientRect", {
		configurable: true,
		writable: true,
		value() {
			return { top: 0, bottom: 24, left: 0, right: 320, width: 320, height: 24, x: 0, y: 0, toJSON() {} };
		},
	});
	win.getComputedStyle = (element: HTMLElement) => ({
		display: element.style?.display || "block",
		visibility: element.style?.visibility || "visible",
		opacity: element.style?.opacity || "1",
	});
	win.innerWidth = 1280;
	win.innerHeight = 800;
	if (typeof win.matchMedia !== "function") {
		win.matchMedia = () => ({
			matches: false,
			media: "",
			onchange: null,
			addEventListener() {},
			removeEventListener() {},
			addListener() {},
			removeListener() {},
			dispatchEvent() {
				return false;
			},
		});
	}

	const stubs: Record<string, unknown> = {
		React,
		window: dom.window,
		document: dom.document,
		HTMLElement: dom.window.HTMLElement,
		Element: dom.window.Element,
		Node: dom.window.Node,
		Event: dom.window.Event,
		CustomEvent: dom.window.CustomEvent,
		KeyboardEvent: (dom.window as unknown as { KeyboardEvent?: unknown }).KeyboardEvent,
		getComputedStyle: win.getComputedStyle,
		navigator: { userAgent: "", platform: "", clipboard: { writeText: async () => {} } },
		IS_REACT_ACT_ENVIRONMENT: true,
		ResizeObserver: class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
		MutationObserver:
			(dom.window as unknown as { MutationObserver?: unknown }).MutationObserver ??
			class {
				observe() {}
				disconnect() {}
				takeRecords() {
					return [];
				}
			},
		requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16),
		cancelAnimationFrame: (id: number) => clearTimeout(id),
		fetch: async () => Response.json({}),
	};
	const previous = new Map<string, PropertyDescriptor | undefined>();
	for (const [key, value] of Object.entries(stubs)) {
		if (value === undefined) continue;
		previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
	}
	const { createRoot } = await import("react-dom/client");
	const root = createRoot(dom.document.getElementById("root")!);

	dispose = async () => {
		await act(async () => root.unmount());
		for (const [key, descriptor] of previous) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else Reflect.deleteProperty(globalThis, key);
		}
	};

	return { root, document: dom.document, window: dom.window };
}

afterEach(async () => {
	if (dispose) {
		await dispose();
		dispose = null;
	}
});

function pressKey(key: string, init: Record<string, unknown> = {}) {
	const event = new window.Event("keydown", { bubbles: true, cancelable: true });
	Object.assign(event, { key, code: key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init });
	document.body.dispatchEvent(event);
	return event;
}

const stubDictation = (onToggle: () => void, over: Partial<Dictation> = {}): Dictation => ({
	phase: "idle",
	destinationId: "review-margin",
	active: false,
	blocked: false,
	error: null,
	levelRef: { current: 0 },
	toggle: onToggle,
	toggleFor: onToggle,
	finish: async () => {},
	finishFor: async () => {},
	stop: () => {},
	cancel: () => {},
	clearError: () => {},
	...over,
});

async function openDeck(root: ReturnType<typeof import("react-dom/client").createRoot>, submitted: string[]) {
	await act(async () => {
		root.render(<CornerDeck activeDeck={deck()} queueCards={[]} onSubmitDeck={(m) => submitted.push(m)} />);
	});
	await act(async () => {
		document.querySelector<HTMLButtonElement>("[data-testid='review-corner-deck-trigger']")!.click();
	});
	assert.ok(document.querySelector("[data-testid='review-corner-deck-popover']"), "the deck popover opens");
}

describe("CornerDeck keymap (REV-4: must match ReviewDock)", () => {
	for (const [key, rating] of [
		["1", "solid"],
		["2", "fuzzy"],
		["3", "forgot"],
	] as const) {
		it(`rates "${rating}" when ${key} is pressed on a flipped card`, async () => {
			const { root } = await setupDom();
			const submitted: string[] = [];
			await openDeck(root, submitted);

			await act(async () => {
				pressKey(" "); // flip first: the rating keys are inert before this
			});
			await act(async () => {
				pressKey(key);
			});

			assert.equal(submitted.length, 1, "the finished deck submits one summary");
			// The header line always lists "(N solid, N fuzzy, N forgot)", so a bare
			// /solid/ match can never fail. Assert the PER-CARD line instead.
			assert.match(
				submitted[0]!,
				new RegExp(`^- \\[${rating}\\] c1`, "m"),
				`1/2/3 must map to solid/fuzzy/forgot, got ${submitted[0]}`,
			);
		});
	}

	it("ignores the rating keys while the card is not flipped", async () => {
		const { root } = await setupDom();
		const submitted: string[] = [];
		await openDeck(root, submitted);
		await act(async () => {
			pressKey("1");
		});
		assert.equal(submitted.length, 0, "an unflipped card cannot be graded");
	});

	it("carries no heavyweight shadow (REV-6 matte craft)", async () => {
		const { root } = await setupDom();
		await openDeck(root, []);
		const html = document.querySelector("[data-testid='review-corner-deck-popover']")!.outerHTML;
		for (const cls of ["shadow-md", "shadow-lg", "shadow-xl"]) {
			assert.ok(!html.includes(cls), `${cls} must not appear on the deck`);
		}
	});
});

describe("⌘D in review mode must never fall through to the main composer", () => {
	/** Registers itself as the top interaction-layer popup, like an open modal. */
	function FakePopup() {
		const controller = useInteractionLayers();
		const ref = useRef<HTMLDivElement | null>(null);
		useEffect(() => {
			return controller.register({
				id: "test-popup",
				kind: "popup",
				rootRef: ref,
				onClose: () => "closed",
			});
		}, [controller]);
		return <div ref={ref} data-testid="fake-popup" />;
	}

	it("swallows ⌘D even while a popup layer owns the foreground", async () => {
		const { root } = await setupDom();
		let globalToggles = 0;
		let marginToggles = 0;

		await act(async () => {
			root.render(
				<InteractionLayersProvider>
					<FakePopup />
					<TutorMargin
						messages={[]}
						attachedSources={[]}
						busy={false}
						collapsed={false}
						onToggleCollapsed={() => {}}
						onToggleSource={() => {}}
						onSendText={() => true}
						dictation={stubDictation(() => {
							marginToggles += 1;
						})}
					/>
				</InteractionLayersProvider>,
			);
		});

		// Faithful stand-in for keyboard-shortcuts.tsx: window, BUBBLE phase,
		// bails out when the event is already prevented.
		const onGlobalShortcut = (event: Event) => {
			if (event.defaultPrevented) return;
			globalToggles += 1;
		};
		window.addEventListener("keydown", onGlobalShortcut);

		await act(async () => {
			pressKey("d", { key: "d", code: "KeyD", ctrlKey: true, metaKey: true });
		});

		assert.equal(globalToggles, 0, "⌘D must not reach the primary (main composer) controller");
		window.removeEventListener("keydown", onGlobalShortcut);
		assert.ok(marginToggles <= 1, "the margin claims the key at most once");
	});
});
