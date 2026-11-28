import React, { act } from "react";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { TutorMargin } from "../components/review/tutor-margin.tsx";

(globalThis as Record<string, unknown>).React = React;

let dispose: (() => Promise<void>) | null = null;

async function setupDom() {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	Object.defineProperty(dom.document, "oninput", { configurable: true, value: null });
	const win = dom.window as unknown as Record<string, unknown>;
	const htmlProto = (dom.window as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
	for (const prop of ["scrollHeight", "clientHeight", "clientWidth", "scrollTop"] as const) {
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

	return { root, document: dom.document };
}

afterEach(async () => {
	if (dispose) {
		await dispose();
		dispose = null;
	}
});

const baseProps = {
	messages: [],
	attachedSources: [],
	busy: false,
	collapsed: false,
	onToggleCollapsed: () => {},
	onToggleSource: () => {},
	onSendText: () => true,
} as const;

/**
 * The review layout hides the main composer, so `chat.tsx`'s page-level error
 * banner is out of sight. Without this in-margin banner a failed turn in review
 * mode is completely silent — that is the behaviour these cases pin down.
 */
describe("TutorMargin error banner (review mode must never fail silently)", () => {
	it("shows the headline and the expandable detail", async () => {
		const { root, document } = await setupDom();
		await act(async () => {
			root.render(
				<TutorMargin
					{...baseProps}
					error={{ message: "provider failed", headline: "模型连接失败", detail: "ECONNRESET at provider.stream" }}
				/>,
			);
		});
		const banner = document.querySelector("[data-testid='review-error-banner']");
		assert.ok(banner, "the banner renders");
		assert.equal(banner!.getAttribute("role"), "alert", "assistive tech must announce it");
		assert.match(banner!.textContent!, /模型连接失败/);
		assert.match(banner!.querySelector("pre")?.textContent ?? "", /ECONNRESET/, "detail is available");
	});

	it("offers retry only when the turn is retryable and a handler exists", async () => {
		const { root, document } = await setupDom();
		let retries = 0;
		await act(async () => {
			root.render(
				<TutorMargin {...baseProps} error={{ message: "e", headline: "x" }} retryable onRetryFailedTurn={() => (retries += 1)} />,
			);
		});
		const retry = document.querySelector<HTMLButtonElement>("[data-testid='retry-failed-turn']");
		assert.ok(retry, "a retryable failure offers retry");
		await act(async () => retry!.click());
		assert.equal(retries, 1, "clicking retry runs the host handler");

		await act(async () => {
			root.render(<TutorMargin {...baseProps} error={{ message: "e", headline: "x" }} retryable={false} onRetryFailedTurn={() => {}} />);
		});
		assert.equal(document.querySelector("[data-testid='retry-failed-turn']"), null, "non-retryable hides retry");
	});

	it("dismisses through the host handler", async () => {
		const { root, document } = await setupDom();
		let dismissed = 0;
		await act(async () => {
			root.render(<TutorMargin {...baseProps} error={{ message: "e", headline: "x" }} onDismissError={() => (dismissed += 1)} />);
		});
		await act(async () => document.querySelector<HTMLButtonElement>("[data-testid='review-dismiss-error']")!.click());
		assert.equal(dismissed, 1);
	});

	it("renders nothing when there is no error and no preparation error", async () => {
		const { root, document } = await setupDom();
		await act(async () => {
			root.render(<TutorMargin {...baseProps} />);
		});
		assert.equal(document.querySelector("[data-testid='review-error-banner']"), null);

		await act(async () => {
			root.render(<TutorMargin {...baseProps} preparationError="材料还没准备好" />);
		});
		const banner = document.querySelector("[data-testid='review-error-banner']");
		assert.ok(banner, "a preparation error alone still surfaces");
		assert.match(banner!.textContent!, /材料还没准备好/);
	});
});
