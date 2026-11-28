import React, { act } from "react";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { parseHTML } from "linkedom";
import type { Dictation } from "../components/dictation.tsx";
import {
	REVIEW_MARGIN_DESTINATION,
	ReviewWorkbench,
	toReviewMarginDictation,
} from "../components/review/review-workbench.tsx";

(globalThis as Record<string, unknown>).React = React;

let dispose: (() => Promise<void>) | null = null;

interface RawCalls {
	toggle: number;
	toggleFor: string[];
	finishFor: string[];
	finish: number;
	stop: number;
	cancel: number;
}

/**
 * Raw page-level controller stand-in. `finish()` is deliberately wired the way
 * the real one behaves — it flushes into "main" — so routing bugs in
 * `toReviewMarginDictation` cannot hide behind a friendlier stub.
 */
function rawDictation(over: Partial<Dictation> = {}) {
	const calls: RawCalls = { toggle: 0, toggleFor: [], finishFor: [], finish: 0, stop: 0, cancel: 0 };
	let capturedAppend: ((text: string) => void) | null = null;
	const raw: Dictation = {
		phase: "idle",
		destinationId: "main",
		active: false,
		blocked: false,
		error: null,
		levelRef: { current: 0 },
		toggle: () => {
			calls.toggle += 1;
		},
		toggleFor: (destination) => {
			calls.toggleFor.push(destination.id);
			capturedAppend = destination.append;
		},
		finishFor: async (id: string) => {
			calls.finishFor.push(id);
		},
		finish: async () => {
			calls.finish += 1;
			await raw.finishFor("main");
		},
		stop: () => {
			calls.stop += 1;
		},
		cancel: () => {
			calls.cancel += 1;
		},
		clearError: () => {},
		...over,
	};
	return {
		raw,
		calls,
		flush: (text: string) => capturedAppend?.(text),
	};
}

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
	// BranchWaterfallRail measures SVG paths.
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

	// Record how listeners register. linkedom IGNORES the `capture` argument and
	// dispatches in registration order, so a capture-phase claim cannot be
	// proven behaviourally here — the registration flag is the only observable.
	const listenerLog: { type: string; capture: unknown }[] = [];
	const nativeAdd = dom.window.addEventListener.bind(dom.window);
	(dom.window as unknown as { addEventListener: typeof dom.window.addEventListener }).addEventListener = ((
		type: string,
		listener: EventListenerOrEventListenerObject,
		options?: boolean | AddEventListenerOptions,
	) => {
		listenerLog.push({ type, capture: typeof options === "boolean" ? options : options?.capture });
		nativeAdd(type, listener, options);
	}) as typeof dom.window.addEventListener;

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
		NodeFilter: { SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_SKIP: 3 },
		requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16),
		cancelAnimationFrame: (id: number) => clearTimeout(id),
		fetch: async (url: string) => {
			if (url.startsWith("/api/assets")) return Response.json({ assets: [] });
			if (url.startsWith("/api/chats")) return Response.json({ chats: [] });
			if (url.startsWith("/api/review")) return Response.json({ items: [] });
			return Response.json({});
		},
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

	return { root, document: dom.document, window: dom.window, listenerLog };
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

function pressModD(target: EventTarget) {
	// linkedom has no KeyboardEvent constructor; `eventBinding` only reads the
	// modifier flags + key, so a plain Event carrying them is faithful here.
	const event = new window.Event("keydown", { bubbles: true, cancelable: true });
	Object.assign(event, { key: "d", code: "KeyD", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false });
	target.dispatchEvent(event);
	return event;
}

describe("toReviewMarginDictation routing (production mapping)", () => {
	it("flushes through the review-margin destination, never into main", async () => {
		const { raw, calls } = rawDictation({ destinationId: REVIEW_MARGIN_DESTINATION, active: true });
		const scoped = toReviewMarginDictation(raw, () => {});
		await scoped.finish();
		assert.deepEqual(calls.finishFor, [REVIEW_MARGIN_DESTINATION], "flush must target review-margin");
		assert.equal(calls.finish, 0, "never call the raw finish() (that flushes into main)");
	});

	it("stays idle and blocked while another destination records, and never steals it", () => {
		const { raw, calls } = rawDictation({ destinationId: "main", active: true, phase: "recording" });
		const scoped = toReviewMarginDictation(raw, () => {});
		assert.equal(scoped.blocked, true);
		assert.equal(scoped.active, false);
		assert.equal(scoped.phase, "idle");
		scoped.toggle();
		assert.equal(calls.toggle, 0, "blocked margin must not toggle the foreign run");
		assert.deepEqual(calls.toggleFor, [], "blocked margin must not claim a destination");
	});

	it("re-claims review-margin (not the raw toggle) when a previous owned run ended", () => {
		// B1: the raw controller never resets `destinationId`, so after one run
		// `owns` is still true while `active` is false. A bare `raw.toggle()`
		// there re-starts on the DEFAULT destination (main).
		const { raw, calls } = rawDictation({ destinationId: REVIEW_MARGIN_DESTINATION, active: false });
		const scoped = toReviewMarginDictation(raw, () => {});
		scoped.toggle();
		assert.equal(calls.toggle, 0, "a stale owned destination must never toggle into the default 'main' run");
		assert.deepEqual(calls.toggleFor, [REVIEW_MARGIN_DESTINATION], "the second run re-claims review-margin");
	});

	it("toggles the raw recorder off only while an owned run is active", () => {
		const { raw, calls } = rawDictation({ destinationId: REVIEW_MARGIN_DESTINATION, active: true, phase: "recording" });
		const scoped = toReviewMarginDictation(raw, () => {});
		scoped.toggle();
		assert.equal(calls.toggle, 1, "an ACTIVE owned run is stopped through the raw toggle");
		// NOTE: this stub is `phase: "recording"`, not "stopping" — the `stopping`
		// window (dictation.tsx:723-728 has no branch for it) is NOT covered here;
		// pressing ⌘D while a run winds down is a silent no-op (challenger_m2_1d H2).
		assert.deepEqual(calls.toggleFor, [], "stopping an ACTIVE run never claims a destination");
	});

	it("a second dictation in one session never falls back to the main composer", async () => {
		// Stateful stand-in for the real `useDictation`: an idle `toggle()` starts
		// on "main" (dictation.tsx:723-729) and `finishFor` is destination-guarded
		// (dictation.tsx:709). The page re-derives the scoped controller on every
		// render (`chat.tsx`), so re-derive it here too.
		let destinationId = "main";
		let active = false;
		let rawToggles = 0;
		const raw: Dictation = {
			phase: "idle",
			destinationId: "main",
			active: false,
			blocked: false,
			error: null,
			levelRef: { current: 0 },
			toggle: () => {
				rawToggles += 1;
				if (active) {
					active = false;
					return;
				}
				destinationId = "main"; // the real default destination
				active = true;
			},
			toggleFor: (destination) => {
				if (active) {
					active = false;
					return;
				}
				destinationId = destination?.id ?? "main";
				active = true;
			},
			finishFor: async (id: string) => {
				if (destinationId === id) active = false;
			},
			finish: async () => {
				if (destinationId === "main") active = false;
			},
			stop: () => {
				active = false;
			},
			cancel: () => {
				active = false;
			},
			clearError: () => {},
		};
		const sync = () => {
			raw.destinationId = destinationId;
			raw.active = active;
			raw.phase = active ? "recording" : "idle";
		};

		const first = toReviewMarginDictation(raw, () => {});
		first.toggle();
		sync();
		assert.equal(raw.destinationId, REVIEW_MARGIN_DESTINATION, "first dictation claims the margin");
		const finishing = toReviewMarginDictation(raw, () => {});
		await finishing.finish();
		sync();
		assert.equal(active, false, "the owned run ended");
		assert.equal(raw.destinationId, REVIEW_MARGIN_DESTINATION, "finishing does not reset the destination");

		const second = toReviewMarginDictation(raw, () => {});
		second.toggle();
		sync();
		assert.equal(raw.destinationId, REVIEW_MARGIN_DESTINATION, "second dictation STAYS on the margin");
		assert.equal(rawToggles, 0, "the main-composer toggle was never reached");
	});

	it("claims the review-margin destination when idle", () => {
		const { raw, calls } = rawDictation({ destinationId: "main", active: false });
		const scoped = toReviewMarginDictation(raw, () => {});
		scoped.toggle();
		assert.deepEqual(calls.toggleFor, [REVIEW_MARGIN_DESTINATION]);
	});
});

describe("ReviewWorkbench ↔ tutor margin integration", () => {
	it("sends the flushed tail even when it lands before React commits the draft", async () => {
		const { root, document } = await setupDom();
		const appendRef: { current: ((text: string) => void) | null } = { current: null };
		const sent: string[] = [];
		const { raw } = rawDictation({ destinationId: "main", active: false });
		const scoped = toReviewMarginDictation(raw, (text) => appendRef.current?.(text));

		await act(async () => {
			root.render(
				<ReviewWorkbench
					chatId="chat_test"
					messages={[]}
					busy={false}
					activeReviewDeck={null}
					onSendText={(text) => {
						sent.push(text);
						return true;
					}}
					onSubmitReviewDeck={() => {}}
					dictation={scoped}
					onStop={() => {}}
					marginDraftAppendRef={appendRef}
				/>,
			);
		});

		assert.ok(appendRef.current, "the workbench publishes its append bridge");
		const textarea = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => setTextareaValue(textarea, "问题"));

		// A dictation tail lands in the ref, then the learner hits send in the same
		// tick: only a synchronous `readDraft` can see "尾巴".
		await act(async () => {
			appendRef.current!("尾巴");
			document.querySelector<HTMLButtonElement>("[data-testid='review-margin-send']")!.click();
		});

		assert.equal(sent.length, 1, "one submit");
		assert.match(sent[0]!, /问题/, "keeps what the learner typed");
		assert.match(sent[0]!, /尾巴/, "the flushed tail is not lost");
		assert.equal(
			document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!.value,
			"",
			"an accepted send clears the draft",
		);
	});

	it("keeps the draft when the host refuses the interjection", async () => {
		const { root, document } = await setupDom();
		const appendRef: { current: ((text: string) => void) | null } = { current: null };
		const { raw } = rawDictation({ destinationId: "main", active: false });
		const scoped = toReviewMarginDictation(raw, (text) => appendRef.current?.(text));

		await act(async () => {
			root.render(
				<ReviewWorkbench
					chatId="chat_test"
					messages={[]}
					busy
					activeReviewDeck={null}
					onSendText={() => false}
					onSubmitReviewDeck={() => {}}
					dictation={scoped}
					onStop={() => {}}
					marginDraftAppendRef={appendRef}
				/>,
			);
		});

		const textarea = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => setTextareaValue(textarea, "这半句不能被吞掉"));
		await act(async () => {
			document.querySelector<HTMLButtonElement>("[data-testid='review-margin-send']")!.click();
		});
		assert.equal(
			document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!.value,
			"这半句不能被吞掉",
			"refused interjection must not clear the draft",
		);
	});

	it("gives ⌘D to the margin and never to the primary controller", async () => {
		const { root, document, window } = await setupDom();
		let primaryToggles = 0;
		// Faithful stand-in for keyboard-shortcuts.tsx: it listens on window in the
		// bubble phase and bails out when the event is already prevented (:113).
		const onGlobalShortcut = (event: Event) => {
			const keyEvent = event as KeyboardEvent;
			if (keyEvent.defaultPrevented) return;
			if (!(keyEvent.ctrlKey && keyEvent.key.toLowerCase() === "d")) return;
			keyEvent.preventDefault();
			primaryToggles += 1;
		};

		const appendRef: { current: ((text: string) => void) | null } = { current: null };
		const { raw, calls } = rawDictation({ destinationId: "main", active: false });
		const scoped = toReviewMarginDictation(raw, (text) => appendRef.current?.(text));

		await act(async () => {
			root.render(
				<ReviewWorkbench
					chatId="chat_test"
					messages={[]}
					busy={false}
					activeReviewDeck={null}
					onSendText={() => true}
					onSubmitReviewDeck={() => {}}
					dictation={scoped}
					onStop={() => {}}
					marginDraftAppendRef={appendRef}
				/>,
			);
		});
		window.addEventListener("keydown", onGlobalShortcut);
		await act(async () => {
			pressModD(document.body);
		});
		assert.deepEqual(calls.toggleFor, [REVIEW_MARGIN_DESTINATION], "⌘D claims the margin destination");
		assert.equal(primaryToggles, 0, "the hidden main composer never receives ⌘D");
		window.removeEventListener("keydown", onGlobalShortcut);
	});

	it("does not toggle anything while another destination records", async () => {
		const { root, document, window } = await setupDom();
		let primaryToggles = 0;
		const onGlobalShortcut = (event: Event) => {
			const keyEvent = event as KeyboardEvent;
			if (keyEvent.defaultPrevented) return;
			if (!(keyEvent.ctrlKey && keyEvent.key.toLowerCase() === "d")) return;
			keyEvent.preventDefault();
			primaryToggles += 1;
		};
		const appendRef: { current: ((text: string) => void) | null } = { current: null };
		const { raw, calls } = rawDictation({ destinationId: "main", active: true, phase: "recording" });
		const scoped = toReviewMarginDictation(raw, (text) => appendRef.current?.(text));

		await act(async () => {
			root.render(
				<ReviewWorkbench
					chatId="chat_test"
					messages={[]}
					busy={false}
					activeReviewDeck={null}
					onSendText={() => true}
					onSubmitReviewDeck={() => {}}
					dictation={scoped}
					onStop={() => {}}
					marginDraftAppendRef={appendRef}
				/>,
			);
		});
		window.addEventListener("keydown", onGlobalShortcut);
		await act(async () => {
			pressModD(document.body);
		});
		assert.deepEqual(calls.toggleFor, [], "a foreign recording is never stolen");
		assert.equal(calls.toggle, 0);
		assert.equal(primaryToggles, 0, "blocked margin does not fall through to the main composer");
		window.removeEventListener("keydown", onGlobalShortcut);
		assert.equal(raw.active, true, "the foreign run keeps recording");
		assert.equal(raw.destinationId, "main", "the foreign destination is not rewritten");
	});

	it("flushes a real active run into the margin draft before sending", async () => {
		const { root, document } = await setupDom();
		const appendRef: { current: ((text: string) => void) | null } = { current: null };
		const sent: string[] = [];
		const { raw, calls } = rawDictation({
			destinationId: REVIEW_MARGIN_DESTINATION,
			active: true,
			phase: "recording",
		});
		// `finishFor` is destination-guarded in production (dictation.tsx:709);
		// the tail lands in the SAME appender the page published.
		const baseFinishFor = raw.finishFor;
		raw.finishFor = async (id: string) => {
			await baseFinishFor(id);
			if (id === REVIEW_MARGIN_DESTINATION) appendRef.current?.("尾巴");
		};
		const scoped = toReviewMarginDictation(raw, (text) => appendRef.current?.(text));

		await act(async () => {
			root.render(
				<ReviewWorkbench
					chatId="chat_test"
					messages={[]}
					busy={false}
					activeReviewDeck={null}
					onSendText={(text) => {
						sent.push(text);
						return true;
					}}
					onSubmitReviewDeck={() => {}}
					dictation={scoped}
					onStop={() => {}}
					marginDraftAppendRef={appendRef}
				/>,
			);
		});

		const textarea = document.querySelector<HTMLTextAreaElement>("[data-testid='review-margin-input']")!;
		await act(async () => setTextareaValue(textarea, "问题"));
		await act(async () => {
			document.querySelector<HTMLButtonElement>("[data-testid='review-margin-send']")!.click();
		});

		assert.equal(calls.finishFor.length, 1, "submit flushed the run first");
		assert.deepEqual(calls.finishFor, [REVIEW_MARGIN_DESTINATION], "the flush targeted review-margin");
		assert.equal(calls.finish, 0, "never the main-destination finish()");
		assert.equal(sent.length, 1);
		assert.match(sent[0]!, /问题/, "keeps the typed draft");
		assert.match(sent[0]!, /尾巴/, "the flushed tail reached the payload");
	});

	it("registers its ⌘D claim in the CAPTURE phase and drops the bridge on unmount", async () => {
		const { root, listenerLog } = await setupDom();
		const appendRef: { current: ((text: string) => void) | null } = { current: null };
		const { raw } = rawDictation({ destinationId: "main", active: false });
		const scoped = toReviewMarginDictation(raw, (text) => appendRef.current?.(text));

		await act(async () => {
			root.render(
				<ReviewWorkbench
					chatId="chat_test"
					messages={[]}
					busy={false}
					activeReviewDeck={null}
					onSendText={() => true}
					onSubmitReviewDeck={() => {}}
					dictation={scoped}
					onStop={() => {}}
					marginDraftAppendRef={appendRef}
				/>,
			);
		});

		// linkedom ignores `capture` and dispatches by registration order, so the
		// behavioural proof stops at "the claim runs"; the flag itself is asserted.
		assert.ok(
			listenerLog.some((entry) => entry.type === "keydown" && entry.capture === true),
			"the ⌘D claim must register with capture:true (bubble phase would lose to keyboard-shortcuts.tsx:168)",
		);
		assert.ok(appendRef.current, "the bridge is published while mounted");

		const unmount = dispose!;
		dispose = null;
		await unmount();
		assert.equal(appendRef.current, null, "a late flush must not write into a dead draft");
	});
});
