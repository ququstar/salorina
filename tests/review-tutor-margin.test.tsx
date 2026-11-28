import React, { act, useState } from "react";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { TutorMargin, type ReviewMarginMessage } from "../components/review/tutor-margin.tsx";
import type { Dictation } from "../components/dictation.tsx";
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

function keydown(win: unknown, init: Record<string, unknown>): Event {
	const EventCtor = (win as { Event: typeof Event }).Event;
	const event = Object.assign(new EventCtor("keydown", { bubbles: true, cancelable: true }), {
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		...init,
	});
	return event;
}

/** The owner of the draft in production is `ReviewWorkbench`: this harness
 *  mirrors its state + synchronous ref, so a dictation flush lands before the
 *  re-render exactly as it does in the real workbench. */
const bridge: { append: ((text: string) => void) | null } = { append: null };

function stubDictation(overrides: Partial<Dictation> = {}): Dictation {
	return {
		phase: "idle",
		destinationId: "review-margin",
		error: null,
		levelRef: { current: 0 },
		active: false,
		toggleFor: () => {},
		finishFor: async () => {},
		toggle: () => {},
		stop: () => {},
		finish: async () => {},
		cancel: () => {},
		clearError: () => {},
		...overrides,
	};
}

function ControlledMargin({
	dictation,
	busy = false,
	onStop,
	onSend,
}: {
	dictation?: Dictation;
	busy?: boolean;
	onStop?: () => void;
	onSend: (text: string) => void;
}) {
	const [draft, setDraft] = useState("");
	const liveRef = React.useRef("");
	const apply = (value: string) => {
		liveRef.current = value;
		setDraft(value);
	};
	bridge.append = (text: string) => apply(liveRef.current ? `${liveRef.current.replace(/\s+$/, "")} ${text}` : text);
	return (
		<TutorMargin
			messages={marginMessages}
			attachedSources={attachedSources}
			busy={busy}
			collapsed={false}
			onToggleCollapsed={() => {}}
			onToggleSource={() => {}}
			onSendText={onSend}
			onStop={onStop}
			dictation={dictation}
			draft={draft}
			onDraftChange={apply}
			readDraft={() => liveRef.current}
		/>
	);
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

/** ReviewWorkbench-shaped fold harness: the collapsed flag and the draft both
 *  live in the owner, the way the real workbench keeps them. */
function FoldedOwnerMargin({ onSend }: { onSend: (text: string) => void }) {
	const [collapsed, setCollapsed] = useState(false);
	const [draft, setDraft] = useState("");
	return (
		<TutorMargin
			messages={marginMessages}
			attachedSources={attachedSources}
			busy={false}
			collapsed={collapsed}
			onToggleCollapsed={() => setCollapsed((value) => !value)}
			onToggleSource={() => {}}
			onSendText={onSend}
			draft={draft}
			onDraftChange={setDraft}
			readDraft={() => draft}
		/>
	);
}

describe("Review TutorMargin composer — native craft, stop, keys (REV-1 / REV-2)", () => {
	it("uses the native craft input and gates send on a real draft", async () => {
		const { root, document } = await setupDom();
		await act(async () => root.render(<ControlledMargin onSend={() => {}} />));

		const input = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		// Same composer craft as the organize/dock inputs: `.lh-input` typography
		// + `field-sizing-content` growth, no bare `text-xs`.
		assert.ok(input.classList.contains("lh-input"), "lh-input craft");
		assert.ok(input.classList.contains("field-sizing-content"), "field-sizing-content growth");
		assert.equal(input.classList.contains("text-xs"), false, "the bare text-xs craft is gone");

		const send = document.querySelector<HTMLButtonElement>("[data-testid='review-margin-send']")!;
		assert.equal(send.disabled, true, "send waits for a draft");
		await act(async () => setTextareaValue(input, "这里为什么先取转置"));
		assert.equal(
			document.querySelector<HTMLButtonElement>("[data-testid='review-margin-send']")!.disabled,
			false,
			"send unlocks once the draft has text",
		);
	});

	it("stops a busy turn from the margin while the draft is empty", async () => {
		const { root, document } = await setupDom();
		let stops = 0;
		await act(async () => root.render(<ControlledMargin busy onStop={() => { stops++; }} onSend={() => {}} />));

		const stop = document.querySelector<HTMLButtonElement>("[data-testid='review-margin-stop']")!;
		assert.ok(stop, "busy with an empty draft renders the SquareIcon stop");
		assert.equal(document.querySelector("[data-testid='review-margin-send']"), null, "send gives way to stop");
		await act(async () => stop.click());
		assert.equal(stops, 1, "clicking stop aborts the in-flight turn");
	});

	it("still allows an interjection while busy once the draft has text", async () => {
		const { root, document } = await setupDom();
		const sent: string[] = [];
		let stops = 0;
		await act(async () =>
			root.render(<ControlledMargin busy onStop={() => { stops++; }} onSend={(text) => sent.push(text)} />),
		);
		const input = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => setTextareaValue(input, "先别再讲了，我插一句"));
		assert.equal(document.querySelector("[data-testid='review-margin-stop']"), null, "stop yields to send");
		const send = document.querySelector<HTMLButtonElement>("[data-testid='review-margin-send']")!;
		await act(async () => send.click());
		assert.deepEqual(sent, ["先别再讲了，我插一句"]);
		assert.equal(stops, 0, "an interjection never aborts the turn");
	});

	it("submits on Enter and Mod+Enter, but keeps Shift+Enter and IME Enter local", async () => {
		const { root, document, window } = await setupDom();
		const sent: string[] = [];
		await act(async () => root.render(<ControlledMargin onSend={(text) => sent.push(text)} />));
		const input = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;

		await act(async () => setTextareaValue(input, "第一问"));
		const shift = keydown(window, { key: "Enter", shiftKey: true });
		await act(async () => input.dispatchEvent(shift));
		assert.deepEqual(sent, [], "Shift+Enter stays a newline");
		assert.equal(shift.defaultPrevented, false);

		const ime = keydown(window, { key: "Enter", isComposing: true });
		await act(async () => input.dispatchEvent(ime));
		assert.deepEqual(sent, [], "an IME composition Enter never submits");

		const plain = keydown(window, { key: "Enter" });
		await act(async () => input.dispatchEvent(plain));
		assert.deepEqual(sent, ["第一问"], "Enter submits");
		assert.equal(plain.defaultPrevented, true);

		await act(async () => setTextareaValue(input, "第二问"));
		const mod = keydown(window, { key: "Enter", ctrlKey: true });
		await act(async () => input.dispatchEvent(mod));
		assert.deepEqual(sent, ["第一问", "第二问"], "Mod+Enter submits too");
	});

	it("mounts the native dictation bar and flushes the spoken tail before sending", async () => {
		const { root, document, window } = await setupDom();
		const sent: string[] = [];
		const dictation = stubDictation({
			active: true,
			phase: "recording",
			finish: async () => {
				bridge.append?.("语音尾巴");
			},
		});
		await act(async () => root.render(<ControlledMargin dictation={dictation} onSend={(text) => sent.push(text)} />));

		assert.ok(document.querySelector("[data-testid='dictation-bar']"), "the native mic/meter bar is mounted");
		const input = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => input.dispatchEvent(keydown(window, { key: "Enter" })));
		assert.deepEqual(sent, ["语音尾巴"], "finish() flushes the tail into the draft before the payload is built");
		assert.equal(
			document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!.value,
			"",
			"the draft is cleared after the flush-submit",
		);
	});

	it("shows the dictation affordance blocked while another destination records", async () => {
		const { root, document } = await setupDom();
		await act(async () =>
			root.render(<ControlledMargin dictation={stubDictation({ blocked: true })} onSend={() => {}} />),
		);
		const mic = document.querySelector<HTMLButtonElement>("[data-testid='dictation-toggle']")!;
		assert.ok(mic, "the margin always shows the mic button");
		assert.equal(mic.disabled, true, "a foreign recording blocks the margin mic instead of stealing it");
	});

	it("keeps the lifted draft across a fold — one buffer for speech, folding and submit", async () => {
		const { root, document } = await setupDom();
		await act(async () => root.render(<FoldedOwnerMargin onSend={() => {}} />));
		const input = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => setTextareaValue(input, "折叠前的草稿"));
		await act(async () => document.querySelector<HTMLButtonElement>("[data-testid='review-margin-collapse']")!.click());
		assert.equal(
			document.querySelector<HTMLElement>("[data-testid='review-tutor-margin']")!.getAttribute("data-collapsed"),
			"true",
		);
		await act(async () => document.querySelector<HTMLButtonElement>("[data-testid='review-margin-expand']")!.click());
		assert.equal(
			document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!.value,
			"折叠前的草稿",
			"the owner's draft is the only draft — folding never forks or drops it",
		);
	});

	it("routes Mod+D on the composer to the margin destination", async () => {
		const { root, document, window } = await setupDom();
		let toggles = 0;
		await act(async () =>
			root.render(<ControlledMargin dictation={stubDictation({ toggle: () => { toggles++; } })} onSend={() => {}} />),
		);
		const input = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		const event = keydown(window, { key: "d", ctrlKey: true });
		await act(async () => input.dispatchEvent(event));
		assert.equal(event.defaultPrevented, true, "the margin composer claims Mod+D");
		assert.equal(toggles, 1, "Mod+D toggles the margin dictation, not the composer's");
	});
});

