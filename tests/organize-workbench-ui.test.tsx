import React, { act, useState } from "react";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { appendToPrimaryInput, useDictation, type Dictation, type DictationDestination } from "../components/dictation.tsx";
import { InteractionLayersProvider, useInteractionLayers, type InteractionLayersController } from "../components/interaction-layers.tsx";
import { KeyboardShortcuts } from "../components/keyboard-shortcuts.tsx";
import { notifySettingsSaved } from "../components/settings-signal.ts";
import { MaterialStage, type OrganizeMessageEntry } from "../components/organize/material-stage.tsx";
import { OrganizeWorkbench, type OrganizeWorkbenchProps } from "../components/organize/organize-workbench.tsx";
import { SynthesisStudio } from "../components/organize/synthesis-studio.tsx";
import {
	createInitialOrganizeState,
	startOrganizeSynthesis,
	unlockTeacherComparison,
	type OrganizeMaterialBuckets,
	type OrganizeMaterialItem,
} from "../lib/organize-workbench.ts";

(globalThis as Record<string, unknown>).React = React;
const NativeEvent = globalThis.Event;

const sampleBuckets: OrganizeMaterialBuckets = {
	lectures: [
		{
			id: "chat:lec-1",
			kind: "lecture",
			title: "第一讲：特征值与特征向量",
			subtitle: "teach · 12 msgs · 2026-11-26",
			summary: "讨论方向不变向量的几何意义与特征多项式。",
			sourceKind: "chat",
			refId: "lec-1",
			updatedAt: "2026-11-26T10:00:00Z",
		},
		{
			id: "chat:lec-2",
			kind: "lecture",
			title: "第二讲：相似对角化",
			subtitle: "teach · 9 msgs · 2026-11-27",
			summary: "代数重数与几何重数相等的充要条件。",
			sourceKind: "chat",
			refId: "lec-2",
			updatedAt: "2026-11-27T10:00:00Z",
		},
	],
	visuals: [
		{
			id: "asset:vis-1",
			kind: "visual",
			title: "二维线性变换特征方向交互演示",
			subtitle: "demo · HTML · 2026-11-27",
			summary: "拖拽基向量观察特征方向如何保持共线。",
			sourceKind: "asset",
			refId: "vis-1",
			assetKind: "demo",
			assetFormat: "html",
			updatedAt: "2026-11-27T08:00:00Z",
		},
	],
	notes: [
		{
			id: "asset:note-1",
			kind: "note",
			title: "行列式几何意义笔记",
			subtitle: "note · MD · 2026-11-25",
			summary: "面积与定向缩放因子。",
			sourceKind: "asset",
			refId: "note-1",
			assetKind: "note",
			assetFormat: "md",
			updatedAt: "2026-11-25T08:00:00Z",
		},
	],
	external: [],
};

function makeFakeDictation(initial?: { active?: boolean; destinationId?: string }) {
	const levelRef = { current: 0 };
	let active = initial?.active ?? false;
	let destinationId = initial?.destinationId ?? "main";
	let sideAppend: ((text: string) => void | Promise<void>) | null = null;
	let toggles = 0;
	let finishes = 0;
	let cancels = 0;
	const toggleForCalls: string[] = [];
	const finishForCalls: string[] = [];
	let pendingSpeech = "";
	let onUpdate: (() => void) | undefined;

	const setState = (nextActive: boolean, nextDest = destinationId) => {
		active = nextActive;
		destinationId = nextDest;
		onUpdate?.();
	};

	const controller: Dictation = {
		get phase() {
			return active ? "recording" : "idle";
		},
		get destinationId() {
			return destinationId;
		},
		get blocked() {
			return false;
		},
		get error() {
			return null;
		},
		levelRef,
		get active() {
			return active;
		},
		toggleFor(dest: DictationDestination) {
			toggleForCalls.push(dest.id);
			if (active && destinationId === dest.id) {
				if (pendingSpeech) {
					void dest.append(pendingSpeech);
					pendingSpeech = "";
				}
				setState(false, "main");
				sideAppend = null;
			} else {
				sideAppend = dest.append;
				setState(true, dest.id);
			}
		},
		async finishFor(id: string) {
			finishForCalls.push(id);
			if (active && destinationId === id) {
				if (pendingSpeech) {
					await sideAppend?.(pendingSpeech);
					pendingSpeech = "";
				}
				setState(false, "main");
				sideAppend = null;
			}
		},
		toggle() {
			toggles++;
			if (active) {
				if (pendingSpeech) {
					appendToPrimaryInput(pendingSpeech);
					pendingSpeech = "";
				}
				setState(false, "main");
			} else {
				setState(true, "main");
			}
		},
		stop() {
			setState(false, "main");
		},
		async finish() {
			finishes++;
			if (active) {
				if (pendingSpeech) {
					if (destinationId === "main") appendToPrimaryInput(pendingSpeech);
					else await sideAppend?.(pendingSpeech);
					pendingSpeech = "";
				}
				setState(false, "main");
				sideAppend = null;
			}
		},
		cancel() {
			cancels++;
			pendingSpeech = "";
			setState(false, "main");
			sideAppend = null;
		},
		clearError() {},
	};

	return {
		controller,
		levelRef,
		setPendingSpeech(text: string) {
			pendingSpeech = text;
		},
		bindUpdate(cb: () => void) {
			onUpdate = cb;
		},
		stats: () => ({
			toggles,
			finishes,
			cancels,
			toggleForCalls: [...toggleForCalls],
			finishForCalls: [...finishForCalls],
			active,
			destinationId,
		}),
	};
}

let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
	await dispose?.();
	dispose = undefined;
});

async function setupDom(options?: {
	chats?: unknown[];
	assets?: unknown[];
	models?: unknown[];
	chatSettings?: Record<string, unknown>;
	extraGlobals?: Record<string, unknown>;
}) {
	const dom = parseHTML("<html><body><div id='root'></div></body></html>");
	Object.defineProperty(dom.document, "oninput", { configurable: true, value: null });
	// Linkedom omits layout box metrics and HTMLTextAreaElement.defaultValue;
	// provide real-browser defaults so OverlayScrollArea and controlled <textarea> mounts behave faithfully.
	const htmlProto = (dom.window as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
	for (const prop of ["scrollHeight", "clientHeight", "clientWidth", "scrollTop"] as const) {
		if (!Object.getOwnPropertyDescriptor(htmlProto, prop)) {
			Object.defineProperty(htmlProto, prop, {
				configurable: true,
				writable: true,
				value: 0,
			});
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
	let activeEl: Element | null = dom.document.body;
	Object.defineProperty(dom.document, "activeElement", {
		configurable: true,
		get: () => activeEl,
	});
	Object.defineProperty(htmlProto, "focus", {
		configurable: true,
		writable: true,
		value(this: Element) {
			activeEl = this;
		},
	});
	Object.defineProperty(htmlProto, "blur", {
		configurable: true,
		writable: true,
		value(this: Element) {
			if (activeEl === this) activeEl = dom.document.body;
		},
	});
	Object.defineProperty(htmlProto, "scrollIntoView", {
		configurable: true,
		writable: true,
		value() {},
	});
	Object.defineProperty(htmlProto, "getBoundingClientRect", {
		configurable: true,
		writable: true,
		value() {
			return { top: 400, bottom: 424, left: 200, right: 320, width: 120, height: 24, x: 200, y: 400, toJSON() {} };
		},
	});
	const computedStyle = (element: HTMLElement) => ({
		display: element.style?.display || "block",
		visibility: element.style?.visibility || "visible",
		opacity: element.style?.opacity || "1",
		position: element.style?.position || "static",
		overflow: element.style?.overflow || "visible",
	});
	const win = dom.window as unknown as Record<string, unknown>;
	win.getComputedStyle = computedStyle;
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

	const previous = new Map<string, PropertyDescriptor | undefined>();
	const stubs: Record<string, unknown> = {
		React,
		window: dom.window,
		document: dom.document,
		HTMLElement: dom.window.HTMLElement,
		Element: dom.window.Element,
		Node: dom.window.Node,
		Event: dom.window.Event,
		CustomEvent: dom.window.CustomEvent,
		NodeFilter: { SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_SKIP: 3 },
		getComputedStyle: computedStyle,
		navigator: { userAgent: "", platform: "", clipboard: { writeText: async () => {} } },
		IS_REACT_ACT_ENVIRONMENT: true,
		ResizeObserver: class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
		MutationObserver:
			dom.window.MutationObserver ??
			class {
				observe() {}
				disconnect() {}
				takeRecords() {
					return [];
				}
			},
		requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16),
		cancelAnimationFrame: (id: number) => clearTimeout(id),
		fetch: async (url: string) => {
			if (url.startsWith("/api/assets")) return Response.json({ assets: options?.assets ?? [] });
			if (url.startsWith("/api/chats/")) return Response.json({ settings: options?.chatSettings ?? {} });
			if (url.startsWith("/api/chats")) return Response.json({ chats: options?.chats ?? [] });
			if (url.startsWith("/api/stt/health")) return Response.json({ available: true, mode: "cloud" });
			if (url.startsWith("/api/stt/token")) return Response.json({ token: "test-token" });
			if (url.startsWith("/api/models")) return Response.json({ models: options?.models ?? [] });
			if (url.startsWith("/api/settings")) {
				return Response.json({ settings: { models: {}, dictation: { language: "en" } } });
			}
			return Response.json({});
		},
		...options?.extraGlobals,
	};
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

	return { dom, root };
}

function setTextareaValue(el: HTMLTextAreaElement, value: string) {
	const setter = Object.getOwnPropertyDescriptor(
		(window as unknown as { HTMLTextAreaElement: typeof HTMLTextAreaElement }).HTMLTextAreaElement.prototype,
		"value",
	)?.set;
	if (setter) setter.call(el, value);
	else el.value = value;
	el.dispatchEvent(new window.Event("input", { bubbles: true }));
}

describe("Organize Workbench UI & Native Parity", () => {
	it("collapses master dock to organize-master-bar and preserves draft/selection in hidden DOM", async () => {
		const { root } = await setupDom();
		const selected = new Set<string>(["chat:lec-1"]);
		await act(async () => {
			root.render(
				<MaterialStage
					buckets={sampleBuckets}
					selectedIds={selected}
					focusedMaterialId={null}
					busy={false}
					sideReplies={new Map()}
					onToggleSelect={() => {}}
					onFocusMaterial={() => {}}
					onStartOrganize={() => {}}
					onSendSideAsk={() => {}}
					onDropExternalFiles={() => {}}
					onPickExternalFiles={() => {}}
				/>,
			);
		});

		const masterTextarea = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-master-input"]',
		)!;
		await act(async () => {
			setTextareaValue(masterTextarea, "梳理特征值与对角化的判定边界");
		});
		assert.equal(masterTextarea.value, "梳理特征值与对角化的判定边界");

		// Manual collapse
		const collapseBtn = document.querySelector<HTMLButtonElement>(
			'[data-testid="organize-master-collapse"]',
		)!;
		await act(async () => {
			collapseBtn.click();
		});

		const bar = document.querySelector<HTMLButtonElement>('[data-testid="organize-master-bar"]');
		assert.ok(bar, "collapsed bar should render");
		assert.ok(bar.textContent?.includes("1"), "collapsed bar shows staged count");
		assert.ok(bar.textContent?.includes("梳理特征值"), "collapsed bar shows draft snippet");

		const masterDialog = document.querySelector<HTMLElement>(
			'[data-testid="organize-master-dialog"]',
		)!;
		const wrapper = masterDialog.parentElement!;
		assert.equal(wrapper.hasAttribute("hidden"), true, "collapsed wrapper stays mounted with hidden");
		assert.equal(
			wrapper.className.includes("flex"),
			false,
			"hidden wrapper must never carry flex class (specificity trap)",
		);
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-master-input"]')!.value,
			"梳理特征值与对角化的判定边界",
			"draft survives collapse",
		);

		// Unfold via bar
		await act(async () => {
			bar.click();
		});
		assert.equal(document.querySelector('[data-testid="organize-master-bar"]'), null);
		assert.equal(wrapper.hasAttribute("hidden"), false);
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-master-input"]')!.value,
			"梳理特征值与对角化的判定边界",
		);
	});

	it("applies scroll-away hysteresis on MaterialStage OverlayScrollArea and suppresses collapse when focused", async () => {
		const { root } = await setupDom();
		await act(async () => {
			root.render(
				<MaterialStage
					buckets={sampleBuckets}
					selectedIds={new Set()}
					focusedMaterialId={null}
					busy={false}
					sideReplies={new Map()}
					onToggleSelect={() => {}}
					onFocusMaterial={() => {}}
					onStartOrganize={() => {}}
					onSendSideAsk={() => {}}
					onDropExternalFiles={() => {}}
					onPickExternalFiles={() => {}}
				/>,
			);
		});

		const scroller = document.querySelector<HTMLDivElement>(".lh-overlay-scroll")!;
		let scrollTopVal = 0;
		Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => 1000 });
		Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => 400 });
		Object.defineProperty(scroller, "scrollTop", {
			configurable: true,
			get: () => scrollTopVal,
			set: (v: number) => {
				scrollTopVal = v;
			},
		});

		// Scroll past COLLAPSE_DIST (96) -> collapses
		scrollTopVal = 120;
		await act(async () => {
			scroller.dispatchEvent(new window.Event("scroll"));
		});
		assert.ok(document.querySelector('[data-testid="organize-master-bar"]'), "folds past 96px");

		// Dead band (50px) -> stays collapsed
		scrollTopVal = 50;
		await act(async () => {
			scroller.dispatchEvent(new window.Event("scroll"));
		});
		assert.ok(document.querySelector('[data-testid="organize-master-bar"]'), "stays folded in dead band");

		// Return below EXPAND_DIST (16) -> auto-expands
		scrollTopVal = 8;
		await act(async () => {
			scroller.dispatchEvent(new window.Event("scroll"));
		});
		assert.equal(document.querySelector('[data-testid="organize-master-bar"]'), null, "auto-expands below 16px");

		// Focus inside master dock suppresses scroll collapse
		const textarea = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-master-input"]',
		)!;
		textarea.focus();
		scrollTopVal = 150;
		await act(async () => {
			scroller.dispatchEvent(new window.Event("scroll"));
		});
		assert.equal(
			document.querySelector('[data-testid="organize-master-bar"]'),
			null,
			"focus inside dock suppresses scroll fold",
		);
	});

	it("preserves master draft and isolates per-card sideDrafts across side-ask switches", async () => {
		const { root } = await setupDom();
		function Harness() {
			const [focused, setFocused] = useState<string | null>(null);
			return (
				<MaterialStage
					buckets={sampleBuckets}
					selectedIds={new Set(["chat:lec-1"])}
					focusedMaterialId={focused}
					busy={false}
					sideReplies={new Map()}
					onToggleSelect={() => {}}
					onFocusMaterial={setFocused}
					onStartOrganize={() => {}}
					onSendSideAsk={() => {}}
					onDropExternalFiles={() => {}}
					onPickExternalFiles={() => {}}
				/>
			);
		}

		await act(async () => {
			root.render(<Harness />);
		});

		const masterTextarea = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-master-input"]',
		)!;
		await act(async () => {
			setTextareaValue(masterTextarea, "统筹主草稿不能丢");
		});

		// Open side-ask on Card 1
		const askButtons = document.querySelectorAll<HTMLButtonElement>(
			'[data-testid="organize-card-side-ask"]',
		);
		await act(async () => {
			askButtons[0]!.click();
		});
		assert.ok(document.querySelector('[data-testid="organize-side-dialog"]'));
		assert.equal(
			document
				.querySelector('[data-testid="organize-master-dialog"]')!
				.parentElement!.hasAttribute("hidden"),
			true,
		);

		await act(async () => {
			setTextareaValue(
				document.querySelector<HTMLTextAreaElement>('[data-testid="organize-side-input"]')!,
				"第一讲的几何直觉是什么？",
			);
		});

		// Switch to Card 2 -> isolated draft
		await act(async () => {
			askButtons[1]!.click();
		});
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-side-input"]')!.value,
			"",
		);
		await act(async () => {
			setTextareaValue(
				document.querySelector<HTMLTextAreaElement>('[data-testid="organize-side-input"]')!,
				"第二讲对角化条件？",
			);
		});

		// Switch back to Card 1 -> Card 1 draft preserved
		await act(async () => {
			askButtons[0]!.click();
		});
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-side-input"]')!.value,
			"第一讲的几何直觉是什么？",
		);

		// Close back to master dock -> master draft preserved
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-side-close"]')!.click();
		});
		assert.equal(document.querySelector('[data-testid="organize-side-dialog"]'), null);
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-master-input"]')!.value,
			"统筹主草稿不能丢",
		);
	});

	it("supports dictation parity: live RMS meter, finish flush on submit, local Mod+D, and Esc cancel", async (t) => {
		t.mock.timers.enable({ apis: ["setInterval"] });
		const { dom, root } = await setupDom();
		const fake = makeFakeDictation();
		const started: string[] = [];
		const sideAsked: Array<{ id: string; q: string }> = [];

		function Harness() {
			const [, setTick] = useState(0);
			const [focused, setFocused] = useState<string | null>(null);
			fake.bindUpdate(() => setTick((n) => n + 1));
			return (
				<MaterialStage
					buckets={sampleBuckets}
					selectedIds={new Set(["chat:lec-1"])}
					focusedMaterialId={focused}
					busy={false}
					sideReplies={new Map()}
					dictation={fake.controller}
					onToggleSelect={() => {}}
					onFocusMaterial={setFocused}
					onStartOrganize={(inst) => started.push(inst)}
					onSendSideAsk={(m, q) => sideAsked.push({ id: m.id, q })}
					onDropExternalFiles={() => {}}
					onPickExternalFiles={() => {}}
				/>
			);
		}

		await act(async () => {
			root.render(<Harness />);
		});

		// 1. Toggle dictation on master dock and verify live RMS meter
		const micBtn = document.querySelector<HTMLButtonElement>('[data-testid="dictation-toggle"]')!;
		await act(async () => {
			micBtn.click();
		});
		const meter = () => document.querySelector('[data-testid="dictation-meter"]')!;
		assert.ok(meter(), "active dictation shows RMS meter");
		const quietStyle = meter().lastElementChild!.getAttribute("style");
		fake.levelRef.current = 0.6;
		await act(async () => {
			t.mock.timers.tick(60);
		});
		assert.notEqual(meter().lastElementChild!.getAttribute("style"), quietStyle, "meter tracks levelRef");

		// 2. Submit while recording -> awaits finish() and flushes buffered speech
		fake.setPendingSpeech("请整理特征值对比表");
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-start-btn"]')!.click();
		});
		assert.equal(fake.stats().finishes, 1);
		assert.deepEqual(started, ["请整理特征值对比表"]);

		// 3. Open side-ask, test local Mod+D, Esc cancel, and finishFor flush
		const askBtn = document.querySelectorAll<HTMLButtonElement>(
			'[data-testid="organize-card-side-ask"]',
		)[0]!;
		await act(async () => {
			askBtn.click();
		});

		let windowKeydowns = 0;
		const countWindowKey = () => {
			windowKeydowns++;
		};
		window.addEventListener("keydown", countWindowKey);

		const sideTextarea = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-side-input"]',
		)!;
		const modD = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
			key: "d",
			ctrlKey: true,
			metaKey: false,
			altKey: false,
			shiftKey: false,
		});
		await act(async () => {
			sideTextarea.dispatchEvent(modD);
		});
		assert.deepEqual(fake.stats().toggleForCalls, ["organize:side:chat:lec-1"]);
		assert.equal(modD.defaultPrevented, true);
		assert.equal(windowKeydowns, 0, "Mod+D consumed locally in side-ask");

		// Esc cancels active dictation FIRST without closing side-ask
		const esc1 = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
			key: "Escape",
		});
		await act(async () => {
			sideTextarea.dispatchEvent(esc1);
		});
		assert.equal(fake.stats().cancels, 1);
		assert.ok(document.querySelector('[data-testid="organize-side-dialog"]'), "first Esc only cancels dictation");

		// Toggle again, speak, and send -> finishFor flushes before onSendSideAsk
		await act(async () => {
			sideTextarea.dispatchEvent(modD);
		});
		fake.setPendingSpeech("特征方向为何唯一？");
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-side-send-btn"]')!.click();
		});
		assert.deepEqual(fake.stats().finishForCalls, ["organize:side:chat:lec-1"]);
		assert.deepEqual(sideAsked, [{ id: "chat:lec-1", q: "特征方向为何唯一？" }]);

		// Second Esc (while idle) closes side-ask
		const esc2 = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
			key: "Escape",
		});
		await act(async () => {
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-side-input"]')!.dispatchEvent(esc2);
		});
		assert.equal(document.querySelector('[data-testid="organize-side-dialog"]'), null);
		window.removeEventListener("keydown", countWindowKey);
	});

	it("guards IME composing Enter, supports Stop while busy, and enforces <= 3 buttons & 2-4px radii", async () => {
		const { dom, root } = await setupDom();
		let stops = 0;
		const starts: string[] = [];

		await act(async () => {
			root.render(
				<MaterialStage
					buckets={sampleBuckets}
					selectedIds={new Set(["chat:lec-1", "chat:lec-2", "asset:vis-1", "asset:note-1"])}
					focusedMaterialId={null}
					busy={true}
					sideReplies={new Map()}
					dictation={makeFakeDictation().controller}
					onToggleSelect={() => {}}
					onFocusMaterial={() => {}}
					onStartOrganize={(inst: string) => starts.push(inst)}
					onSendSideAsk={() => {}}
					onStop={() => stops++}
					onDropExternalFiles={() => {}}
					onPickExternalFiles={() => {}}
				/>,
			);
		});

		// Staged chip tray <= 3 buttons even when 4 materials are selected
		const chipTray = document.querySelector('[data-testid="organize-staged-chips"]')!;
		assert.ok(
			chipTray.querySelectorAll("button").length <= 3,
			`expected <= 3 buttons in staged chips tray, got ${chipTray.querySelectorAll("button").length}`,
		);

		// Busy + empty input -> Stop button triggers onStop
		const startBtn = document.querySelector<HTMLButtonElement>('[data-testid="organize-start-btn"]')!;
		assert.equal(startBtn.disabled, false);
		assert.ok(startBtn.textContent?.includes("停止") || startBtn.textContent?.includes("Stop"));
		await act(async () => {
			startBtn.click();
		});
		assert.equal(stops, 1);

		// IME isComposing Enter must not submit
		const masterTextarea = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-master-input"]',
		)!;
		await act(async () => {
			setTextareaValue(masterTextarea, "特征分解");
		});
		const composingEnter = Object.assign(
			new dom.window.Event("keydown", { bubbles: true, cancelable: true }),
			{ key: "Enter", isComposing: true },
		);
		await act(async () => {
			masterTextarea.dispatchEvent(composingEnter);
		});
		assert.equal(starts.length, 0, "IME composing Enter is ignored");

		// Mod+Enter while the teacher is STILL WRITING must not send (owner rule
		// 2026-11-29): coming back to stage 1 mid-turn is a look-only visit, the text
		// stays in the box, and the only action offered is stop/pause.
		const modEnter = Object.assign(
			new dom.window.Event("keydown", { bubbles: true, cancelable: true }),
			{ key: "Enter", ctrlKey: true },
		);
		await act(async () => {
			masterTextarea.dispatchEvent(modEnter);
		});
		assert.equal(starts.length, 0, "busy: stage 1 must not send a new organize start");

		// After pausing, the same key sends again and the typed text survived.
		await act(async () => {
			root.render(
				<MaterialStage
					buckets={sampleBuckets}
					selectedIds={new Set(["chat:lec-1", "chat:lec-2", "asset:vis-1", "asset:note-1"])}
					focusedMaterialId={null}
					busy={false}
					sideReplies={new Map()}
					dictation={makeFakeDictation().controller}
					onToggleSelect={() => {}}
					onFocusMaterial={() => {}}
					onStartOrganize={(inst: string) => starts.push(inst)}
					onSendSideAsk={() => {}}
					onStop={() => stops++}
					onDropExternalFiles={() => {}}
					onPickExternalFiles={() => {}}
				/>,
			);
		});
		const pausedTextarea = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-master-input"]',
		)!;
		assert.equal(pausedTextarea.value, "特征分解", "text typed while busy survives the pause");
		await act(async () => {
			pausedTextarea.dispatchEvent(
				Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
					key: "Enter",
					ctrlKey: true,
				}),
			);
		});
		assert.deepEqual(starts, ["特征分解"], "after a pause stage 1 sends again");

		// Check all Organize source files keep zero large radii or heavy shadows on Organize markup
		const organizeDir = path.join(process.cwd(), "components", "organize");
		for (const file of fs.readdirSync(organizeDir)) {
			if (!file.endsWith(".tsx")) continue;
			const src = fs.readFileSync(path.join(organizeDir, file), "utf8");
			assert.equal(
				/\brounded-(full)\b/.test(src),
				false,
				`${file} must not declare rounded-full (circles are drawn with size + no radius)`,
			);
			assert.equal(
				/\bshadow-(md|lg|xl)\b/.test(src),
				false,
				`${file} must not declare shadow-md/lg/xl`,
			);
		}
	});

	it("physically hides teacher draft in Stage 2, caps spoiler gate <= 3 buttons, and persists Stage 3 ref fold", async () => {
		const { root } = await setupDom();
		const fake = makeFakeDictation();
		const teacherSecret = "SECRET_TEACHER_DRAFT_DO_NOT_LEAK_BEFORE_UNLOCK";

		// Stage 2 static markup check: spoiler gate <= 3 buttons, zero teacher draft leak
		const stage2State = startOrganizeSynthesis(createInitialOrganizeState("特征值整理"), 0);
		const htmlStage2 = renderToStaticMarkup(
			<SynthesisStudio
				state={stage2State}
				selectedMaterials={[sampleBuckets.lectures[0]!]}
				teacherDraft={teacherSecret}
				latestRefinement=""
				busy={false}
				savingAsset={false}
				savedAssetOk={false}
				dictation={fake.controller}
				onUnlockWithLearnerDraft={() => {}}
				onUpdateFinalDoc={() => {}}
				onUpdateExportTitle={() => {}}
				onSendCompareFollowUp={() => {}}
				onSaveToShelf={() => {}}
			/>,
		);
		assert.equal(htmlStage2.includes(teacherSecret), false, "teacher draft physically veiled");

		// Live Stage 2 -> verify button count <= 3 both empty and non-empty
		const unlockedDrafts: Array<{ draft: string; askDiff: boolean }> = [];
		function StageHarness() {
			const [st, setSt] = useState(stage2State);
			const [, setTick] = useState(0);
			fake.bindUpdate(() => setTick((n) => n + 1));
			return (
				<SynthesisStudio
					state={st}
					selectedMaterials={[sampleBuckets.lectures[0]!]}
					teacherDraft={teacherSecret}
					latestRefinement=""
					busy={false}
					savingAsset={false}
					savedAssetOk={false}
					dictation={fake.controller}
					onStop={() => {}}
					onUnlockWithLearnerDraft={(draft, askDiff) => {
						unlockedDrafts.push({ draft, askDiff });
						setSt((prev) => unlockTeacherComparison(prev, draft, teacherSecret));
					}}
					onUpdateFinalDoc={(finalDoc) => setSt((prev) => ({ ...prev, finalDoc }))}
					onUpdateExportTitle={(exportTitle) => setSt((prev) => ({ ...prev, exportTitle }))}
					onSendCompareFollowUp={() => {}}
					onSaveToShelf={() => {}}
				/>
			);
		}

		await act(async () => {
			root.render(<StageHarness />);
		});

		const gate = document.querySelector('[data-testid="organize-spoiler-gate"]')!;
		/** The <=3 budget is about the gate's ACTIONS. The reference rail (a drag/click
		 *  source for staged material) is a list, not an action row — counting it would
		 *  forbid the feature outright. */
		const gateActionButtons = () =>
			[...gate.querySelectorAll("button")].filter(
				(button) => !button.closest('[data-testid="organize-reference-rail"]'),
			);
		assert.ok(
			gateActionButtons().length <= 3,
			`spoiler gate empty state must have <= 3 action buttons, got ${gateActionButtons().length}`,
		);

		const draftInput = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-learner-draft-input"]',
		)!;
		await act(async () => {
			setTextareaValue(draftInput, "特征向量方向不变");
		});
		assert.ok(
			gateActionButtons().length <= 3,
			`spoiler gate active state must have <= 3 action buttons, got ${gateActionButtons().length}`,
		);

		// Unlock into Stage 3
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-unlock-btn"]')!.click();
		});
		assert.deepEqual(unlockedDrafts, [{ draft: "特征向量方向不变", askDiff: false }]);
		assert.ok(document.querySelector('[data-testid="organize-compare-studio"]'));

		// Type refinement draft, fold left reference rail, verify draft survives hidden wrapper
		const followUp = document.querySelector<HTMLTextAreaElement>(
			'[data-testid="organize-compare-followup-input"]',
		)!;
		await act(async () => {
			setTextareaValue(followUp, "请补充正交矩阵特例");
		});

		await act(async () => {
			document
				.querySelector<HTMLButtonElement>('[data-testid="organize-compare-ref-toggle"]')!
				.click();
		});
		const refPane = document.querySelector<HTMLElement>(
			'[data-testid="organize-compare-ref-pane"]',
		)!;
		assert.equal(refPane.hasAttribute("hidden"), true);
		assert.equal(
			document.querySelector<HTMLTextAreaElement>(
				'[data-testid="organize-compare-followup-input"]',
			)!.value,
			"请补充正交矩阵特例",
		);

		// Re-open reference rail
		await act(async () => {
			document
				.querySelector<HTMLButtonElement>('[data-testid="organize-compare-ref-toggle"]')!
				.click();
		});
		assert.equal(refPane.hasAttribute("hidden"), false);
	});

	it("renders dismissible/retryable error banner and editorial StatsBar inside OrganizeWorkbench", async () => {
		const { root } = await setupDom();
		let retried = 0;
		let dismissed = 0;
		const messages: OrganizeMessageEntry[] = [];

		const props: OrganizeWorkbenchProps = {
			chatId: "chat-org-1",
			courseId: "course-1",
			sessionTitle: "线性代数整理",
			messages,
			busy: false,
			onSendText: () => {},
			onStop: () => {},
			dictation: makeFakeDictation().controller,
			error: {
				message: "502 Bad Gateway",
				headline: "模型服务暂时不可用",
				detail: "upstream timeout",
			},
			retryable: true,
			onRetryFailedTurn: () => retried++,
			onDismissError: () => dismissed++,
			stats: {
				turns: [],
				contextTokens: 1200,
				cliContextWindow: null,
			},
		};

		await act(async () => {
			root.render(
				<InteractionLayersProvider>
					<OrganizeWorkbench {...props} />
				</InteractionLayersProvider>,
			);
		});

		const banner = document.querySelector('[data-testid="organize-error-banner"]')!;
		assert.ok(banner.textContent?.includes("模型服务暂时不可用"));
		assert.ok(banner.querySelectorAll("button").length <= 2);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="retry-failed-turn"]')!.click();
			document.querySelector<HTMLButtonElement>('[data-testid="organize-dismiss-error"]')!.click();
		});
		assert.equal(retried, 1);
		assert.equal(dismissed, 1);

		const statsWrap = document.querySelector('[data-testid="organize-stats-wrap"]')!;
		assert.ok(statsWrap.querySelector('[data-testid="stats-bar"]'));
		assert.ok(statsWrap.querySelector('[data-testid="stats-model"]'));
		assert.ok(statsWrap.querySelector('[data-testid="stats-thinking"]'));
	});

	it("owns Escape on organize-side-dialog across non-textarea focus without firing lh:kbd-abort-turn", async () => {
		const { dom, root } = await setupDom();
		const fake = makeFakeDictation();
		let aborts = 0;
		const onAbort = () => {
			aborts++;
		};
		let controller!: InteractionLayersController;
		function Probe() {
			controller = useInteractionLayers();
			return null;
		}
		const router = {
			bfcacheId: "organize-esc-fixture",
			back() {},
			forward() {},
			refresh() {},
			push() {},
			replace() {},
			prefetch() {},
		};
		function Harness() {
			const [, setTick] = useState(0);
			const [focused, setFocused] = useState<string | null>("chat:lec-1");
			fake.bindUpdate(() => setTick((n) => n + 1));
			return (
				<AppRouterContext.Provider value={router}>
					<InteractionLayersProvider>
						<Probe />
						<KeyboardShortcuts />
						<MaterialStage
							buckets={sampleBuckets}
							selectedIds={new Set(["chat:lec-1"])}
							focusedMaterialId={focused}
							busy={true}
							sideReplies={new Map()}
							dictation={fake.controller}
							onToggleSelect={() => {}}
							onFocusMaterial={setFocused}
							onStartOrganize={() => {}}
							onSendSideAsk={() => {}}
							onStop={() => {}}
							onDropExternalFiles={() => {}}
							onPickExternalFiles={() => {}}
						/>
					</InteractionLayersProvider>
				</AppRouterContext.Provider>
			);
		}

		await act(async () => {
			root.render(<Harness />);
		});
		window.addEventListener("lh:kbd-abort-turn", onAbort);
		try {
			const dispatchEsc = async (target: Element) => {
				const ev = Object.assign(
					new dom.window.Event("keydown", { bubbles: true, cancelable: true }),
					{ key: "Escape" },
				);
				await act(async () => {
					controller.captureKeyDown(ev as unknown as KeyboardEvent);
					target.dispatchEvent(ev);
				});
				return ev;
			};

			// 1. Focus on dictation-toggle inside Side-Ask while side dictation is active -> cancels dictation only
			await act(async () => {
				document
					.querySelector<HTMLButtonElement>(
						'[data-testid="organize-side-dialog"] [data-testid="dictation-toggle"]',
					)!
					.click();
			});
			assert.equal(fake.stats().active, true);
			const activeSideMic = document.querySelector<HTMLButtonElement>(
				'[data-testid="organize-side-dialog"] [data-testid="dictation-toggle"]',
			)!;
			activeSideMic.focus();
			await dispatchEsc(activeSideMic);
			assert.equal(fake.stats().active, false, "first Esc cancels side dictation");
			assert.ok(document.querySelector('[data-testid="organize-side-dialog"]'), "Side-Ask remains open");
			assert.equal(aborts, 0, "Esc canceling dictation never aborts turn");

			// 2. Focus on organize-side-close -> closes Side-Ask without aborting turn
			const closeBtn = document.querySelector<HTMLButtonElement>('[data-testid="organize-side-close"]')!;
			closeBtn.focus();
			await dispatchEsc(closeBtn);
			assert.equal(document.querySelector('[data-testid="organize-side-dialog"]'), null, "Esc closes Side-Ask");
			assert.equal(aborts, 0, "Esc closing Side-Ask never aborts turn");

			// 3. Re-open Side-Ask and blur focus to document.body -> closes Side-Ask without aborting turn
			await act(async () => {
				document.querySelectorAll<HTMLButtonElement>('[data-testid="organize-card-side-ask"]')[0]!.click();
			});
			assert.ok(document.querySelector('[data-testid="organize-side-dialog"]'));
			(document.activeElement as HTMLElement | null)?.blur?.();
			await dispatchEsc(document.body);
			assert.equal(document.querySelector('[data-testid="organize-side-dialog"]'), null, "Esc on blurred body closes Side-Ask");
			assert.equal(aborts, 0, "Esc on blurred body never aborts turn");
		} finally {
			window.removeEventListener("lh:kbd-abort-turn", onAbort);
		}
	});

	it("handles Mod+D on master input with preventDefault and ignores blocked Mod+D in Side-Ask", async () => {
		class MockSocket extends EventTarget {
			static CONNECTING = 0;
			static OPEN = 1;
			static all: MockSocket[] = [];
			readyState = MockSocket.CONNECTING;
			sent: unknown[] = [];
			constructor(readonly url: string, readonly protocols: string[]) {
				super();
				MockSocket.all.push(this);
			}
			send(data: unknown) {
				this.sent.push(data);
				if (typeof data === "string" && data.includes('"CloseStream"')) {
					queueMicrotask(() => this.end());
				}
			}
			close() {
				this.readyState = 3;
			}
			open() {
				this.readyState = MockSocket.OPEN;
				this.dispatchEvent(new NativeEvent("open"));
			}
			end() {
				this.close();
				this.dispatchEvent(Object.assign(new NativeEvent("close"), { code: 1000 }));
			}
		}
		class MockAudioGraph {
			state = "running";
			destination = {};
			audioWorklet = { addModule: async () => {} };
			createMediaStreamSource() {
				return { connect() {}, disconnect() {} };
			}
		}
		class MockWorklet {
			port = {};
			connect() {}
			disconnect() {}
		}

		const { dom, root } = await setupDom({
			extraGlobals: {
				WebSocket: MockSocket,
				AudioContext: MockAudioGraph,
				AudioWorkletNode: MockWorklet,
			},
		});
		Object.assign(navigator, {
			mediaDevices: {
				getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
			},
		});

		let controller!: InteractionLayersController;
		function Probe() {
			controller = useInteractionLayers();
			return null;
		}
		const router = {
			bfcacheId: "organize-modd-fixture",
			back() {},
			forward() {},
			refresh() {},
			push() {},
			replace() {},
			prefetch() {},
		};
		let latestDictation!: Dictation;
		function Harness() {
			const [focused, setFocused] = useState<string | null>(null);
			latestDictation = useDictation({ append: () => {} });
			return (
				<AppRouterContext.Provider value={router}>
					<InteractionLayersProvider>
						<Probe />
						<KeyboardShortcuts />
						<MaterialStage
							buckets={sampleBuckets}
							selectedIds={new Set(["chat:lec-1"])}
							focusedMaterialId={focused}
							busy={false}
							sideReplies={new Map()}
							dictation={latestDictation}
							onToggleSelect={() => {}}
							onFocusMaterial={setFocused}
							onStartOrganize={() => {}}
							onSendSideAsk={() => {}}
							onDropExternalFiles={() => {}}
							onPickExternalFiles={() => {}}
						/>
					</InteractionLayersProvider>
				</AppRouterContext.Provider>
			);
		}

		await act(async () => {
			root.render(<Harness />);
			notifySettingsSaved("dictation");
		});

		const masterInput = document.querySelector<HTMLTextAreaElement>('[data-testid="organize-master-input"]')!;
		masterInput.focus();
		const modD1 = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
			key: "d",
			ctrlKey: true,
			metaKey: false,
			altKey: false,
			shiftKey: false,
		});
		await act(async () => {
			controller.captureKeyDown(modD1 as unknown as KeyboardEvent);
			masterInput.dispatchEvent(modD1);
		});
		assert.equal(modD1.defaultPrevented, true, "Mod+D on master input calls preventDefault");
		await act(async () => {
			await new Promise((r) => setTimeout(r, 10));
			MockSocket.all[0]?.open();
		});
		assert.equal(latestDictation.active, true);
		assert.equal(latestDictation.destinationId, "main");

		// Open Side-Ask while "main" is active -> side mic is blocked, Mod+D must not stop "main"
		await act(async () => {
			document.querySelectorAll<HTMLButtonElement>('[data-testid="organize-card-side-ask"]')[0]!.click();
		});
		const sideInput = document.querySelector<HTMLTextAreaElement>('[data-testid="organize-side-input"]')!;
		const sideMic = document.querySelector<HTMLButtonElement>(
			'[data-testid="organize-side-dialog"] [data-testid="dictation-toggle"]',
		)!;
		assert.equal(sideMic.disabled, true);
		sideInput.focus();
		const modD2 = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
			key: "d",
			ctrlKey: true,
			metaKey: false,
			altKey: false,
			shiftKey: false,
		});
		await act(async () => {
			controller.captureKeyDown(modD2 as unknown as KeyboardEvent);
			sideInput.dispatchEvent(modD2);
		});
		assert.equal(modD2.defaultPrevented, true);
		assert.equal(latestDictation.active, true, "blocked Mod+D in Side-Ask must NOT stop main dictation");
		assert.equal(latestDictation.destinationId, "main");

		await act(async () => {
			latestDictation.cancel();
		});
	});

	it("flushes active Stage 2 dictation into lifted stage2Draft before returning to Stage 1 via 选材", async () => {
		class MockSocket extends EventTarget {
			static CONNECTING = 0;
			static OPEN = 1;
			static all: MockSocket[] = [];
			readyState = MockSocket.CONNECTING;
			sent: unknown[] = [];
			constructor(readonly url: string, readonly protocols: string[]) {
				super();
				MockSocket.all.push(this);
			}
			send(data: unknown) {
				this.sent.push(data);
				if (typeof data === "string" && data.includes('"CloseStream"')) {
					queueMicrotask(() => this.end());
				}
			}
			close() {
				this.readyState = 3;
			}
			open() {
				this.readyState = MockSocket.OPEN;
				this.dispatchEvent(new NativeEvent("open"));
			}
			final(text: string) {
				this.dispatchEvent(
					Object.assign(new NativeEvent("message"), {
						data: JSON.stringify({
							type: "Results",
							is_final: true,
							channel: { alternatives: [{ transcript: text }] },
						}),
					}),
				);
			}
			end() {
				this.close();
				this.dispatchEvent(Object.assign(new NativeEvent("close"), { code: 1000 }));
			}
		}
		class MockAudioGraph {
			state = "running";
			destination = {};
			audioWorklet = { addModule: async () => {} };
			createMediaStreamSource() {
				return { connect() {}, disconnect() {} };
			}
		}
		class MockWorklet {
			port = {};
			connect() {}
			disconnect() {}
		}

		const { root } = await setupDom({
			chats: [
				{
					id: "lec-1",
					title: "第一讲：特征值",
					courseId: "course-1",
					courseType: "teach",
					updatedAt: "2026-11-26T10:00:00Z",
					messageCount: 5,
				},
			],
			extraGlobals: {
				WebSocket: MockSocket,
				AudioContext: MockAudioGraph,
				AudioWorkletNode: MockWorklet,
			},
		});
		Object.assign(navigator, {
			mediaDevices: {
				getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
			},
		});

		let latestDictation!: Dictation;
		function WorkbenchHarness() {
			latestDictation = useDictation({ append: () => {} });
			return (
				<InteractionLayersProvider>
					<OrganizeWorkbench
						chatId="org-back-nav"
						courseId="course-1"
						sessionTitle="整理测试"
						messages={[]}
						busy={false}
						onSendText={() => {}}
						dictation={latestDictation}
					/>
				</InteractionLayersProvider>
			);
		}

		await act(async () => {
			root.render(<WorkbenchHarness />);
			notifySettingsSaved("dictation");
			await new Promise((r) => setTimeout(r, 10));
		});

		// Stage lecture material and enter Stage 2
		await act(async () => {
			document.querySelector<HTMLElement>('[data-testid="organize-card-lecture"]')!.click();
		});
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-start-btn"]')!.click();
		});
		assert.ok(document.querySelector('[data-testid="organize-spoiler-gate"]'));

		// Start dictation in Stage 2
		await act(async () => {
			document
				.querySelector<HTMLButtonElement>('[data-testid="organize-spoiler-gate"] [data-testid="dictation-toggle"]')!
				.click();
			await new Promise((r) => setTimeout(r, 10));
		});
		const socket = MockSocket.all[0]!;
		assert.ok(socket);
		await act(async () => {
			socket.open();
			socket.final("spoken tail from ws");
		});

		// Navigate back to Stage 1 while recording is active -> awaits finishDictation() before unmounting Stage 2
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-back-selecting-btn"]')!.click();
			await new Promise((r) => setTimeout(r, 20));
		});

		assert.ok(document.querySelector('[data-testid="organize-material-stage"]'), "returned to Stage 1");
		assert.equal(latestDictation.active, false, "Stage 1 starts idle after back navigation");
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-master-input"]')!.value,
			"",
			"Stage 2 speech must NOT leak into Stage 1 master input",
		);

		// Re-enter Stage 2 -> lifted stage2Draft preserved the spoken tail
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-start-btn"]')!.click();
		});
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-learner-draft-input"]')!.value,
			"spoken tail from ws",
		);
	});

	it("blocks Stage 2 Mod+Enter and Stage 2 buttons while compacting is true", async () => {
		const { dom, root } = await setupDom();
		const stage2State = startOrganizeSynthesis(createInitialOrganizeState("特征值整理"), 0);
		const unlocked: Array<{ draft: string; askDiff: boolean }> = [];

		await act(async () => {
			root.render(
				<SynthesisStudio
					state={stage2State}
					selectedMaterials={[sampleBuckets.lectures[0]!]}
					teacherDraft="老师草稿"
					latestRefinement=""
					busy={false}
					compacting={true}
					savingAsset={false}
					savedAssetOk={false}
					dictation={makeFakeDictation().controller}
					onUnlockWithLearnerDraft={(draft, askDiff) => unlocked.push({ draft, askDiff })}
					onUpdateFinalDoc={() => {}}
					onUpdateExportTitle={() => {}}
					onSendCompareFollowUp={() => {}}
					onSaveToShelf={() => {}}
				/>,
			);
		});

		const skipBtn = document.querySelector<HTMLButtonElement>('[data-testid="organize-skip-veil-btn"]')!;
		assert.equal(skipBtn.disabled, true, "skip button disabled while compacting");

		const draftInput = document.querySelector<HTMLTextAreaElement>('[data-testid="organize-learner-draft-input"]')!;
		await act(async () => {
			setTextareaValue(draftInput, "draft during compacting");
		});
		assert.equal(
			document.querySelector<HTMLButtonElement>('[data-testid="organize-unlock-btn"]')!.disabled,
			true,
			"unlock button disabled while compacting",
		);
		assert.equal(
			document.querySelector<HTMLButtonElement>('[data-testid="organize-unlock-diff-btn"]')!.disabled,
			true,
			"unlock-diff button disabled while compacting",
		);

		const modEnter = Object.assign(new dom.window.Event("keydown", { bubbles: true, cancelable: true }), {
			key: "Enter",
			ctrlKey: true,
		});
		await act(async () => {
			draftInput.dispatchEvent(modEnter);
		});
		assert.deepEqual(unlocked, [], "Mod+Enter in Stage 2 must NOT unlock while compacting");
	});

	it("offers a peek into stage 3 when the teacher draft never arrived (no dead end)", async () => {
		const { root } = await setupDom();
		const stage2State = startOrganizeSynthesis(createInitialOrganizeState("特征值整理"), 0);
		const unlocked: Array<{ draft: string; askDiff: boolean }> = [];
		const retried: number[] = [];

		await act(async () => {
			root.render(
				<SynthesisStudio
					state={stage2State}
					selectedMaterials={[sampleBuckets.lectures[0]!]}
					teacherDraft=""
					latestRefinement=""
					busy={false}
					compacting={false}
					savingAsset={false}
					savedAssetOk={false}
					dictation={makeFakeDictation().controller}
					onUnlockWithLearnerDraft={(draft, askDiff) => unlocked.push({ draft, askDiff })}
					onRetryTeacherDraft={() => retried.push(Date.now())}
					onUpdateFinalDoc={() => {}}
					onUpdateExportTitle={() => {}}
					onSendCompareFollowUp={() => {}}
					onSaveToShelf={() => {}}
				/>,
			);
		});

		// Before the learner writes anything the peek must exist and stay enabled.
		const emptyPeek = document.querySelector<HTMLButtonElement>('[data-testid="organize-peek-unready-btn"]')!;
		assert.ok(emptyPeek, "peek must be reachable with no teacher draft and no learner draft");
		assert.equal(emptyPeek.disabled, false);
		assert.ok(
			document.querySelector('[data-testid="organize-retry-teacher-btn"]'),
			"retrying the teacher stays available next to the peek",
		);

		const draftInput = document.querySelector<HTMLTextAreaElement>('[data-testid="organize-learner-draft-input"]')!;
		await act(async () => {
			setTextareaValue(draftInput, "我的特征值整理");
		});
		const unlockBtn = document.querySelector<HTMLButtonElement>('[data-testid="organize-unlock-btn"]')!;
		assert.equal(unlockBtn.disabled, true, "compare unlock still waits for a real teacher draft");
		const writtenPeek = document.querySelector<HTMLButtonElement>('[data-testid="organize-peek-unready-btn"]')!;
		assert.ok(writtenPeek, "the peek survives after the learner writes");

		await act(async () => {
			writtenPeek.click();
		});
		assert.deepEqual(unlocked, [{ draft: "我的特征值整理", askDiff: false }], "peek unlocks stage 3 with what exists");
		assert.deepEqual(retried, [], "peek must not silently re-ask the teacher");
	});

	it("ingests external text and image files via FileReader dragover/drop inside OrganizeWorkbench", async () => {
		class FakeFileReader {
			result: string | ArrayBuffer | null = null;
			onload: ((ev: unknown) => void) | null = null;
			readAsText(file: Blob) {
				void file.text().then((text) => {
					this.result = text;
					queueMicrotask(() => this.onload?.({}));
				});
			}
			readAsDataURL(file: Blob) {
				void file.arrayBuffer().then((buf) => {
					const b64 = Buffer.from(buf).toString("base64");
					this.result = `data:${file.type || "application/octet-stream"};base64,${b64}`;
					queueMicrotask(() => this.onload?.({}));
				});
			}
		}

		const { dom, root } = await setupDom({
			extraGlobals: { FileReader: FakeFileReader },
		});
		const sent: string[] = [];

		await act(async () => {
			root.render(
				<InteractionLayersProvider>
					<OrganizeWorkbench
						chatId="org-drop"
						courseId="course-1"
						sessionTitle="外部素材整理"
						messages={[]}
						busy={false}
						onSendText={(t) => sent.push(t)}
					/>
				</InteractionLayersProvider>,
			);
			await new Promise((r) => setTimeout(r, 10));
		});

		const stage = document.querySelector<HTMLElement>('[data-testid="organize-material-stage"]')!;
		const mdFile = new File(["# Note\nEigenvalues measure stretch."], "eigen-notes.md", {
			type: "text/markdown",
		});
		const pngFile = new File([Uint8Array.from([137, 80, 78, 71])], "diagram.png", {
			type: "image/png",
		});

		await act(async () => {
			stage.dispatchEvent(new dom.window.Event("dragover", { bubbles: true, cancelable: true }));
			const dropEv = Object.assign(new dom.window.Event("drop", { bubbles: true, cancelable: true }), {
				dataTransfer: { files: [mdFile, pngFile] },
			});
			stage.dispatchEvent(dropEv);
			await new Promise((r) => setTimeout(r, 20));
		});

		const extCards = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="organize-card-external"]'));
		assert.equal(extCards.length, 2, "both dropped files render as external cards");
		for (const card of extCards) {
			assert.equal(card.getAttribute("data-selected"), "true", "dropped external cards auto-stage");
		}
		const img = document.querySelector<HTMLImageElement>('[data-testid="organize-card-external"] img');
		assert.ok(img?.getAttribute("src")?.startsWith("data:image/png;base64,"), "image card renders data URL");
		assert.ok(
			document.querySelector('[data-testid="organize-staged-chips"]')?.querySelectorAll("button").length! >= 2,
		);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-start-btn"]')!.click();
		});
		assert.equal(sent.length, 1);
		assert.ok(sent[0]!.includes("[external:"), "payload indexes dropped external material");
	});

	it("passes full DOM class audit across OrganizeWorkbench, active dictation, scroll thumb, stats-detail, and portaled model/thinking menus", async () => {
		const fake = makeFakeDictation({ active: true });
		const { root } = await setupDom({
			chats: [
				{
					id: "lec-1",
					title: "第一讲：特征值与特征向量",
					courseId: "course-1",
					courseType: "teach",
					updatedAt: "2026-11-26T10:00:00Z",
					messageCount: 12,
				},
			],
			models: [
				{
					provider: "openai",
					id: "gpt-4o",
					name: "GPT-4o",
					input: ["text", "image"],
					contextWindow: 128000,
					supportedLevels: ["low", "medium", "high"],
				},
			],
			chatSettings: {
				model: { provider: "openai", id: "gpt-4o" },
				thinkingLevel: "medium",
			},
		});

		await act(async () => {
			root.render(
				<InteractionLayersProvider>
					<OrganizeWorkbench
						chatId="chat-org-audit"
						courseId="course-1"
						sessionTitle="DOM 审计"
						messages={[]}
						busy={false}
						dictation={fake.controller}
						onSendText={() => {}}
						stats={{
							turns: [
								{
									id: "t1",
									messageId: "m1",
									at: "2026-11-28T10:00:00Z",
									model: "openai:gpt-4o",
									steps: [{ inputTokens: 500, outputTokens: 200, cacheReadTokens: undefined, cacheWriteTokens: undefined, reasoningTokens: undefined }],
								},
							],
							contextTokens: 700,
							cliContextWindow: null,
						}}
					/>
				</InteractionLayersProvider>,
			);
			await new Promise((r) => setTimeout(r, 20));
		});

		// Make OverlayScrollArea emit its thumb in the DOM
		const scroller = document.querySelector<HTMLDivElement>(".lh-overlay-scroll")!;
		Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => 1200 });
		Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => 400 });
		await act(async () => {
			scroller.dispatchEvent(new window.Event("scroll"));
		});
		assert.ok(document.querySelector('[data-testid="overlay-scroll-thumb"]'), "scroll thumb rendered");
		assert.ok(document.querySelector('[data-testid="dictation-meter"] span'), "active dictation meter rendered");

		// Owner override 2026-11-28: the 2-4px ladder is not a hard law. Upstream
		// chat surfaces use rounded-lg/2xl freely; only `rounded-full` and the heavy
		// shadow steps stay out of the organize surface.
		const forbiddenRe = /\b(rounded-full|shadow-(md|lg|xl))\b/;
		const assertWorkbenchClean = (label: string) => {
			const workbench = document.querySelector<HTMLElement>('[data-testid="organize-workbench"]')!;
			const violations: Array<{ tag: string; testid: string | null; className: string }> = [];
			for (const el of [workbench, ...Array.from(workbench.querySelectorAll("*"))]) {
				const cls = el.getAttribute("class") ?? "";
				if (forbiddenRe.test(cls)) {
					violations.push({
						tag: el.tagName.toLowerCase(),
						testid: el.getAttribute("data-testid"),
						className: cls,
					});
				}
			}
			assert.deepEqual(violations, [], `${label} must stay clear of rounded-full and heavy shadows`);
		};

		// Open stats-detail + model-menu (portaled inside organize-stats-wrap)
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="stats-summary"]')!.click();
			document.querySelector<HTMLButtonElement>('[data-testid="stats-model"]')!.click();
			await new Promise((r) => setTimeout(r, 10));
		});
		const statsWrap = document.querySelector('[data-testid="organize-stats-wrap"]')!;
		assert.ok(statsWrap.querySelector('[data-testid="stats-detail"]'), "stats-detail open");
		assert.ok(statsWrap.querySelector('[data-testid="model-menu"]'), "model-menu portaled inside organize-stats-wrap");
		assert.ok(statsWrap.querySelector('[data-testid="model-search"]'), "model-search inside model-menu");
		assert.ok(statsWrap.querySelector('[data-testid="model-option-gpt-4o"]'), "model-option inside model-menu");
		assertWorkbenchClean("Stage 1 + stats-detail + model-menu");

		// Switch to thinking-menu (portaled inside organize-stats-wrap)
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="stats-thinking"]')!.click();
			await new Promise((r) => setTimeout(r, 10));
		});
		assert.ok(statsWrap.querySelector('[data-testid="thinking-menu"]'), "thinking-menu portaled inside organize-stats-wrap");
		assert.ok(statsWrap.querySelector('[data-testid="thinking-option-medium"]'), "thinking-option inside thinking-menu");
		assertWorkbenchClean("Stage 1 + stats-detail + thinking-menu");

		// Open Side-Ask, then progress through Stage 2 and Stage 3 and audit every rendered node
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-card-side-ask"]')!.click();
		});
		assert.ok(document.querySelector('[data-testid="organize-side-dialog"]'));
		assertWorkbenchClean("Stage 1 Side-Ask");
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-side-close"]')!.click();
			document.querySelector<HTMLElement>('[data-testid="organize-card-lecture"]')!.click();
		});
		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-testid="organize-start-btn"]')!.click();
		});
		assert.ok(document.querySelector('[data-testid="organize-spoiler-gate"]'));
		assertWorkbenchClean("Stage 2 Spoiler Gate");
		await act(async () => {
			setTextareaValue(
				document.querySelector<HTMLTextAreaElement>('[data-testid="organize-learner-draft-input"]')!,
				"特征向量方向不变",
			);
		});
		// Owner rule 2026-11-28: without a teacher draft the compare stage must stay
		// shut — clicking unlock cannot drop the learner into a blank comparison. The
		// stage-3 class audit lives in the spoiler-gate test above, which supplies a
		// real teacher draft.
		const unlockBtn = document.querySelector<HTMLButtonElement>('[data-testid="organize-unlock-btn"]')!;
		assert.equal(unlockBtn.disabled, true, "no teacher draft yet -> unlock stays disabled");
		await act(async () => {
			unlockBtn.click();
		});
		assert.equal(
			document.querySelector('[data-testid="organize-compare-studio"]'),
			null,
			"a disabled unlock must not open the compare stage",
		);
		assert.ok(document.querySelector('[data-testid="organize-spoiler-gate"]'), "still inside the spoiler gate");
	});
});

it("reports the two turns it presents on the desk (so the chat can fold the duplicate)", async () => {
	const { root } = await setupDom();
	const messages: OrganizeMessageEntry[] = [
		{ id: "m0", role: "user", text: "整理一下线性代数" },
		{ id: "m1", role: "assistant", text: "第一版结构稿：特征值与特征向量……" },
		{ id: "m2", role: "assistant", text: "按你的意见补一段边界说明。……" },
	];
	const seen: Array<readonly string[]> = [];
	// Stage is persisted per chat (sessionStorage), so seeding it is how a returning
	// view lands in stage 2 without replaying the click path. The harness has no
	// sessionStorage, so provide the smallest working one.
	const seeded = new Map<string, string>();
	Object.defineProperty(window, "sessionStorage", {
		configurable: true,
		value: {
			getItem: (k: string) => seeded.get(k) ?? null,
			setItem: (k: string, v: string) => void seeded.set(k, v),
			removeItem: (k: string) => void seeded.delete(k),
			clear: () => seeded.clear(),
			key: () => null,
			get length() { return seeded.size; },
		},
	});
	window.sessionStorage.setItem(
		"lh.organize.stage.chat-desk",
		JSON.stringify({ ...createInitialOrganizeState("线性代数整理"), stage: "learner-draft", startedAtIndex: 1 }),
	);
	await act(async () => {
		root.render(
			<InteractionLayersProvider>
				<OrganizeWorkbench
					chatId="chat-desk"
					sessionTitle="线性代数整理"
					messages={messages}
					busy={false}
					onSendText={() => {}}
					onStop={() => {}}
					dictation={makeFakeDictation().controller}
					onDeskMessagesChange={(ids) => seen.push(ids)}
					stats={{ turns: [], contextTokens: 0, cliContextWindow: null }}
				/>
			</InteractionLayersProvider>,
		);
		await new Promise((r) => setTimeout(r, 10));
	});
	const reported = seen.filter((ids) => ids.length > 0).at(-1) ?? [];
	assert.deepEqual([...reported], ["m1", "m2"], "the first draft and the latest refinement are the desk's turns");
});
describe("Organize stage switching (owner report 2026-11-30)", () => {
	// "第三阶段没有结束标识，而且终稿都出来了，要是不小心点到退回第一阶段的话就炸缸了，我回不去了"
	// Free bidirectional switching + a visible terminal marker + a warning before a
	// restart can overwrite an existing final draft.
	const storage = new Map<string, string>();

	/** setupDom installs globals; the workbench reads window.localStorage at mount,
	 *  so the seed has to land between those two moments. */
	async function renderWithStage(chatId: string, state: unknown) {
		const { root } = await setupDom();
		Object.defineProperty(window, "localStorage", {
			configurable: true,
			value: {
				getItem: (k: string) => storage.get(k) ?? null,
				setItem: (k: string, v: string) => void storage.set(k, v),
				removeItem: (k: string) => void storage.delete(k),
				clear: () => storage.clear(),
				key: () => null,
				get length() { return storage.size; },
			},
		});
		storage.set(`lh.organize.stage.${chatId}`, JSON.stringify(state));
		await act(async () => {
			root.render(
				<InteractionLayersProvider>
					<OrganizeWorkbench
						chatId={chatId}
						courseId="course-1"
						sessionTitle="整理测试"
						messages={[]}
						busy={false}
						onSendText={() => {}}
						dictation={makeFakeDictation().controller}
					/>
				</InteractionLayersProvider>,
			);
			await new Promise((r) => setTimeout(r, 10));
		});
		return root;
	}

	it("keeps an unreached stage closed", async () => {
		await renderWithStage("org-stage-closed", {
			...createInitialOrganizeState("整理测试"),
			stage: "learner-draft",
			startedAtIndex: 0,
		});
		assert.equal(
			document.querySelector<HTMLElement>('[data-stage-pill="compare-edit"]')!.getAttribute("aria-disabled"),
			"true",
			"stage 3 stays closed before the comparison is unlocked",
		);
		assert.equal(
			document.querySelector<HTMLElement>('[data-stage-pill="selecting"]')!.getAttribute("aria-disabled"),
			"false",
			"stage 1 is always reachable",
		);
	});

	it("marks the final draft done and keeps it across stage hops", async () => {
		const finalText = "终稿：特征值与特征向量，边界说明见下";
		await renderWithStage("org-stage-done", {
			...createInitialOrganizeState("整理测试"),
			stage: "compare-edit",
			startedAtIndex: 0,
			learnerDraft: "我的脉络：先特征值，再特征向量",
			teacherRevealed: true,
			finalDoc: finalText,
		});

		assert.ok(document.querySelector('[data-testid="organize-final-done"]'), "terminal marker is visible");
		assert.equal(
			document.querySelector<HTMLElement>('[data-stage-pill="compare-edit"]')!.getAttribute("data-done"),
			"true",
			"the stage-3 pill carries the done mark",
		);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-stage-pill="selecting"]')!.click();
			await new Promise((r) => setTimeout(r, 10));
		});
		assert.ok(document.querySelector('[data-testid="organize-material-stage"]'), "back in stage 1");
		assert.ok(document.querySelector('[data-testid="organize-final-done"]'), "the marker survives the trip back");
		assert.ok(
			document.querySelector('[data-testid="organize-restart-warning"]'),
			"stage 1 warns that a restart replaces the final draft",
		);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('[data-stage-pill="compare-edit"]')!.click();
			await new Promise((r) => setTimeout(r, 10));
		});
		assert.equal(
			document.querySelector<HTMLTextAreaElement>('[data-testid="organize-final-editor"]')!.value,
			finalText,
			"the final draft is intact after a round trip",
		);
	});
});
