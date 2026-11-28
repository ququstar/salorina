import React, { act, useState } from "react";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { TutorMargin, type ReviewMarginMessage } from "../components/review/tutor-margin.tsx";
import type { AttachedContextSource } from "../lib/review-workbench.ts";

(globalThis as Record<string, unknown>).React = React;

let dispose: (() => Promise<void>) | null = null;

const attachedSources: AttachedContextSource[] = [
	{
		id: "asset:note-1",
		title: "行列式几何意义笔记",
		sourceKind: "asset",
		refId: "note-1",
		summary: "面积与定向缩放因子。",
		enabled: true,
	},
	{
		id: "chat:lec-1",
		title: "第一讲：特征值与特征向量",
		sourceKind: "chat",
		refId: "lec-1",
		summary: "方向不变向量。",
		enabled: false,
	},
];

const marginMessages: ReviewMarginMessage[] = [
	{ id: "m1", role: "user", text: "为什么这里要转置？" },
	{ id: "m2", role: "assistant", text: "因为内积要在同一个基下对齐。" },
];

async function setupDom() {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	Object.defineProperty(dom.document, "oninput", { configurable: true, value: null });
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
	const win = dom.window as unknown as Record<string, unknown>;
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

	const computedStyle = win.getComputedStyle;
	const stubs: Record<string, unknown> = {
		React,
		window: dom.window,
		document: dom.document,
		HTMLElement: dom.window.HTMLElement,
		Element: dom.window.Element,
		Node: dom.window.Node,
		Event: dom.window.Event,
		CustomEvent: dom.window.CustomEvent,
		getComputedStyle: computedStyle,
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
		NodeFilter: { SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_SKIP: 3 },
		requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16),
		cancelAnimationFrame: (id: number) => clearTimeout(id),
		fetch: async () => Response.json({}),
	};
	const previous = new Map<string, PropertyDescriptor | undefined>();
	for (const [key, value] of Object.entries(stubs)) {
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

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
	const setter = Object.getOwnPropertyDescriptor(
		(window as unknown as { HTMLTextAreaElement: typeof HTMLTextAreaElement }).HTMLTextAreaElement.prototype,
		"value",
	)?.set;
	if (setter) setter.call(el, value);
	else el.value = value;
	el.dispatchEvent(new window.Event("input", { bubbles: true }));
}

/** Wrapper that owns the collapsed flag, the way ReviewWorkbench owns marginCollapsed. */
function MarginHarness({ busy = false, startCollapsed = false }: { busy?: boolean; startCollapsed?: boolean }) {
	const [collapsed, setCollapsed] = useState(startCollapsed);
	return (
		<TutorMargin
			messages={marginMessages}
			attachedSources={attachedSources}
			busy={busy}
			collapsed={collapsed}
			onToggleCollapsed={() => setCollapsed((value) => !value)}
			onToggleSource={() => {}}
			onSendText={() => {}}
		/>
	);
}

function marginBody(document: Document): HTMLElement {
	return document.querySelector<HTMLElement>("[data-testid='review-margin-body']")!;
}

describe("Review TutorMargin collapsed rail & draft persistence", () => {
	it("keeps the expanded composer mounted in hidden DOM when collapsed", async () => {
		const { root, document } = await setupDom();
		await act(async () => root.render(<MarginHarness startCollapsed />));

		const aside = document.querySelector<HTMLElement>("[data-testid='review-tutor-margin']")!;
		assert.equal(aside.getAttribute("data-collapsed"), "true");
		assert.ok(document.querySelector("[data-testid='review-margin-rail']"), "collapsed rail is rendered");
		assert.ok(document.querySelector("[data-testid='review-margin-expand']"), "expand affordance exists");

		// Native pattern (components/review-dock.tsx): the expanded form stays
		// mounted behind `hidden` so cursor, undo, and scroll position survive.
		const body = marginBody(document);
		assert.ok(body, "expanded body stays mounted behind a hidden wrapper");
		assert.equal(body.hasAttribute("hidden"), true);
		assert.ok(
			body.querySelector("[data-testid='review-margin-input']"),
			"composer textarea is still in the DOM while collapsed",
		);
		assert.ok(body.querySelector("[data-testid='review-margin-send']"), "send button survives collapse");
	});

	it("reports transcript and enabled-source counts on the collapsed rail, with the busy spinner", async () => {
		const { root, document } = await setupDom();
		await act(async () => root.render(<MarginHarness startCollapsed busy />));

		const count = document.querySelector("[data-testid='review-margin-rail-count']")!;
		assert.equal(count.textContent?.trim(), String(marginMessages.length));
		const sources = document.querySelector("[data-testid='review-margin-rail-sources']")!;
		assert.equal(sources.textContent?.trim(), "1", "only enabled sources are counted");
		assert.ok(document.querySelector("[data-testid='braille-spinner']"), "busy state stays visible while collapsed");
	});

	it("drops the busy spinner when idle", async () => {
		const { root, document } = await setupDom();
		await act(async () => root.render(<MarginHarness startCollapsed busy={false} />));
		assert.equal(document.querySelector("[data-testid='braille-spinner']"), null);
	});

	it("preserves a typed draft across a collapse/expand round-trip", async () => {
		const { root, document } = await setupDom();
		await act(async () => root.render(<MarginHarness />));

		const textarea = marginBody(document).querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => setTextareaValue(textarea, "这里为什么先取转置再乘"));
		assert.equal(
			marginBody(document).querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!.value,
			"这里为什么先取转置再乘",
		);

		await act(async () => {
			document.querySelector<HTMLButtonElement>("[data-testid='review-margin-collapse']")!.click();
		});
		assert.equal(
			document.querySelector<HTMLElement>("[data-testid='review-tutor-margin']")!.getAttribute("data-collapsed"),
			"true",
		);

		await act(async () => {
			document.querySelector<HTMLButtonElement>("[data-testid='review-margin-expand']")!.click();
		});
		const aside = document.querySelector<HTMLElement>("[data-testid='review-tutor-margin']")!;
		assert.notEqual(aside.getAttribute("data-collapsed"), "true", "aside is expanded again");
		const reopened = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		assert.equal(reopened.value, "这里为什么先取转置再乘", "draft survives the fold");
		assert.equal(reopened.closest("[hidden]"), null, "composer is visible again after expanding");
	});
});
