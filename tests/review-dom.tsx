import React, { act } from "react";
import { parseHTML } from "linkedom";

(globalThis as Record<string, unknown>).React = React;

export interface Harness {
	root: import("react-dom/client").Root;
	document: Document;
	window: Window & typeof globalThis;
	/** Resolves once the tree is unmounted and the globals are restored. */
	teardown: () => Promise<void>;
	/** Use in `afterEach`: calls teardown if the case left it mounted. */
	dispose: () => Promise<void>;
}

/**
 * Minimal linkedom + react-dom harness shared by the review-surface tests.
 * `reduceMotion: true` makes `matchMedia` report a reduced-motion preference, so
 * motion components render without exit animations (assertions then never see
 * a node that is merely animating out).
 */
export async function setupDom(options: { reduceMotion?: boolean } = {}): Promise<Harness> {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	Object.defineProperty(dom.document, "oninput", { configurable: true, value: null });
	const win = dom.window as unknown as Record<string, unknown>;
	const htmlProto = (dom.window as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
	for (const prop of [
		"scrollHeight",
		"clientHeight",
		"clientWidth",
		"scrollTop",
		"offsetHeight",
		"offsetWidth",
		"offsetTop",
	] as const) {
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
	const box = { top: 0, bottom: 24, left: 0, right: 320, width: 320, height: 24, x: 0, y: 0, toJSON() {} };
	Object.defineProperty(htmlProto, "getBoundingClientRect", {
		configurable: true,
		writable: true,
		value() {
			return box;
		},
	});
	for (const proto of [htmlProto, (dom.window as unknown as { Element: { prototype: object } }).Element.prototype]) {
		if (!Object.getOwnPropertyDescriptor(proto, "getBBox")) {
			Object.defineProperty(proto, "getBBox", {
				configurable: true,
				writable: true,
				value() {
					return { x: 0, y: 0, width: 120, height: 12 };
				},
			});
		}
	}
	win.getComputedStyle = (element: HTMLElement) => ({
		display: element.style?.display || "block",
		visibility: element.style?.visibility || "visible",
		opacity: element.style?.opacity || "1",
	});
	win.innerWidth = 1280;
	win.innerHeight = 800;
	const reduceMotion = options.reduceMotion !== false;
	if (typeof win.matchMedia !== "function") {
		win.matchMedia = (query: string) => ({
			matches: reduceMotion && /prefers-reduced-motion/.test(query),
			media: query,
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
	// DeskSurface reads the caret selection to build the point-to-ask excerpt.
	if (typeof (win as { getSelection?: unknown }).getSelection !== "function") {
		win.getSelection = () => ({
			toString: () => "选中的一句话",
			removeAllRanges() {},
			addRange() {},
			getRangeAt: () => ({ getBoundingClientRect: () => box }),
			rangeCount: 0,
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
		getSelection: (win as { getSelection?: unknown }).getSelection,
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

	const teardown = async () => {
		await act(async () => root.unmount());
		for (const [key, descriptor] of previous) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else Reflect.deleteProperty(globalThis, key);
		}
	};

	return {
		root,
		document: dom.document,
		window: dom.window as unknown as Window & typeof globalThis,
		teardown,
		dispose: teardown,
	};
}

/** React synthesizes enter/leave from mouseover/mouseout, so drive those. */
export function hover(target: Element, type: "mouseover" | "mouseout", relatedTarget: Element | null = null) {
	const event = new window.Event(type, { bubbles: true, cancelable: true });
	Object.assign(event, { relatedTarget });
	target.dispatchEvent(event);
}

export function pressKey(key: string, init: Record<string, unknown> = {}) {
	const event = new window.Event("keydown", { bubbles: true, cancelable: true });
	Object.assign(event, { key, code: key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init });
	document.body.dispatchEvent(event);
	return event;
}
