"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { BookOpenIcon, CommandIcon, FolderIcon, MessageSquareIcon, SearchIcon } from "lucide-react";
import { HostDialog } from "@/components/host-dialog";
import { BrailleSpinner } from "@/components/braille-spinner";
import { useSettingsDialog } from "@/components/settings/settings-dialog.tsx";
import { useRightShelf } from "@/components/right-shelf/right-shelf-context";
import { timeAgo } from "@/components/sidebar";
import { useLocale } from "@/lib/i18n/locale-context";
import { STUDY_SPRING } from "@/lib/motion-tokens";
import { cn } from "@/lib/utils";
import {
	bindingForAction,
	buildPaletteGroups,
	formatBinding,
	kbdEventForAction,
	KEYBOARD_ACTIONS,
	KEYMAP_CHANGED_EVENT,
	type ChatListItem,
	type CourseListItem,
	type KeyAction,
	type PaletteActionInput,
	type PaletteAssetInput,
	type PaletteGroupId,
	type PaletteItem,
} from "@/src/core";

export interface CommandPaletteProps {
	chats: readonly ChatListItem[] | null;
	courses: readonly CourseListItem[] | null;
}

const ACTION_ZH_LABELS: Partial<Record<KeyAction, string>> = {
	"new-session": "新讲一课",
	"open-settings": "打开设置",
	"open-model-picker": "切换模型",
	"toggle-sidebar": "展开 / 收起左栏",
	"toggle-right-shelf": "展开 / 收起右栏",
	"sessions-search": "筛选左栏会话",
	"jump-graph": "知识图谱首页",
	"toggle-dictation": "语音听写",
	"cycle-thinking": "切换思考强度",
	"rename-session": "重命名当前会话",
	"toggle-user-thinking": "展开 / 收起思考过程",
	"toggle-question-thread": "打开题目追问",
	find: "页内查找",
	"cheat-sheet": "快捷键速查",
};

export function CommandPalette({ chats, courses }: CommandPaletteProps) {
	const router = useRouter();
	const { open: openSettings } = useSettingsDialog();
	const { openShelf } = useRightShelf();
	const { locale, t } = useLocale();
	const reducedMotion = useReducedMotion();

	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [activeIndex, setActiveIndex] = useState(0);
	const [keymapTick, setKeymapTick] = useState(0);
	const [fallbackChats, setFallbackChats] = useState<ChatListItem[]>([]);
	const [fallbackCourses, setFallbackCourses] = useState<CourseListItem[]>([]);
	const [assets, setAssets] = useState<PaletteAssetInput[]>([]);
	const [assetsLoading, setAssetsLoading] = useState(false);

	const inputRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const headingId = useId();

	const close = useCallback(() => {
		setOpen(false);
		setQuery("");
		setActiveIndex(0);
		setAssets([]);
		setAssetsLoading(false);
	}, []);

	// Listen for Ctrl+K / Cmd+K (kbdEventForAction("command-palette"))
	useEffect(() => {
		const eventName = kbdEventForAction("command-palette");
		const onOpen = () => {
			setOpen((prev) => {
				if (prev) return false;
				setQuery("");
				setActiveIndex(0);
				return true;
			});
		};
		window.addEventListener(eventName, onOpen);
		return () => window.removeEventListener(eventName, onOpen);
	}, []);

	// Refresh shortcut badges when user rebinds keys in settings
	useEffect(() => {
		const onKeymapChanged = () => setKeymapTick((n) => n + 1);
		window.addEventListener(KEYMAP_CHANGED_EVENT, onKeymapChanged);
		return () => window.removeEventListener(KEYMAP_CHANGED_EVENT, onKeymapChanged);
	}, []);

	// If sidebar was collapsed and never fetched chats/courses yet, fetch once on open
	useEffect(() => {
		if (!open) return;
		if (chats !== null && courses !== null) return;
		let alive = true;
		Promise.all([
			chats === null ? fetch("/api/chats", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
			courses === null ? fetch("/api/courses", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
		]).then(([chatRes, courseRes]) => {
			if (!alive) return;
			if (chatRes && Array.isArray((chatRes as { chats?: unknown }).chats)) {
				setFallbackChats((chatRes as { chats: ChatListItem[] }).chats);
			}
			if (courseRes && Array.isArray((courseRes as { courses?: unknown }).courses)) {
				setFallbackCourses((courseRes as { courses: CourseListItem[] }).courses);
			}
		});
		return () => {
			alive = false;
		};
	}, [open, chats, courses]);

	// Debounced shelf search when query is non-empty
	useEffect(() => {
		if (!open) return;
		const trimmed = query.trim();
		if (!trimmed) {
			setAssets([]);
			setAssetsLoading(false);
			return;
		}
		let alive = true;
		const controller = new AbortController();
		setAssetsLoading(true);
		const timer = window.setTimeout(() => {
			fetch(`/api/assets?q=${encodeURIComponent(trimmed)}&limit=5`, {
				cache: "no-store",
				signal: controller.signal,
			})
				.then((res) => (res.ok ? res.json() : null))
				.then((data) => {
					if (!alive) return;
					const rows = Array.isArray((data as { assets?: unknown } | null)?.assets)
						? ((data as { assets: PaletteAssetInput[] }).assets)
						: [];
					setAssets(rows);
				})
				.catch(() => {
					if (alive) setAssets([]);
				})
				.finally(() => {
					if (alive) setAssetsLoading(false);
				});
		}, 150);
		return () => {
			alive = false;
			window.clearTimeout(timer);
			controller.abort();
		};
	}, [open, query]);

	const effectiveChats = chats ?? fallbackChats;
	const effectiveCourses = courses ?? fallbackCourses;

	const actions = useMemo<PaletteActionInput[]>(() => {
		void keymapTick;
		const registryActions: PaletteActionInput[] = KEYBOARD_ACTIONS.filter(
			(a) => !a.displayOnly && a.id !== "command-palette",
		).map((a) => {
			const binding = bindingForAction(a.id);
			const zhLabel = ACTION_ZH_LABELS[a.id];
			return {
				id: a.id,
				label: locale === "zh-CN" && zhLabel ? zhLabel : a.label,
				keywords: `${a.label} ${zhLabel ?? ""}`,
				shortcut: binding ? formatBinding(binding) : undefined,
			};
		});
		registryActions.push({
			id: "toggle-theme-mode",
			label: t("palette.action.toggleTheme"),
			keywords: "theme dark light 深色 浅色 主题",
		});
		return registryActions;
	}, [keymapTick, locale, t]);

	const courseNameById = useMemo(
		() => new Map(effectiveCourses.map((c) => [c.id, c.name])),
		[effectiveCourses],
	);

	const groups = useMemo(
		() =>
			buildPaletteGroups({
				query,
				chats: effectiveChats,
				courses: effectiveCourses,
				assets,
				actions,
				formatSessionMeta: (chat) => {
					const course = chat.courseId ? courseNameById.get(chat.courseId) : undefined;
					const when = timeAgo(chat.updatedAt, undefined, locale);
					return course ? `${course} · ${when}` : when;
				},
				formatAssetMeta: (asset) => {
					const date = asset.createdAt ? asset.createdAt.slice(0, 10) : "";
					return date ? `${asset.kind} · ${date}` : asset.kind;
				},
			}),
		[query, effectiveChats, effectiveCourses, assets, actions, courseNameById, locale],
	);

	const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

	useEffect(() => {
		setActiveIndex((idx) => (flatItems.length === 0 ? 0 : Math.min(idx, flatItems.length - 1)));
	}, [flatItems.length]);

	// Keep highlighted row visible when walking with arrows
	useEffect(() => {
		if (!open || flatItems.length === 0) return;
		const active = flatItems[activeIndex];
		if (!active) return;
		listRef.current
			?.querySelector(`[data-palette-key="${CSS.escape(active.key)}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [open, activeIndex, flatItems]);

	const runItem = useCallback(
		(item: PaletteItem) => {
			close();
			const { payload } = item;
			if (payload.type === "session") {
				router.push(`/chat/${payload.id}`);
				return;
			}
			if (payload.type === "course") {
				router.push(`/chat/new?courseId=${encodeURIComponent(payload.id)}`);
				return;
			}
			if (payload.type === "asset") {
				openShelf("bookshelf");
				return;
			}
			// Action execution mirrors KeyboardShortcuts
			const actionId = payload.id;
			if (actionId === "toggle-theme-mode") {
				window.dispatchEvent(new CustomEvent("lh:toggle-theme-mode"));
				return;
			}
			if (actionId === "new-session") {
				router.push("/chat/new");
				return;
			}
			if (actionId === "jump-graph") {
				router.push("/");
				return;
			}
			if (actionId === "open-settings") {
				openSettings();
				return;
			}
			window.dispatchEvent(new CustomEvent(kbdEventForAction(actionId)));
		},
		[close, openSettings, openShelf, router],
	);

	const groupLabel = (id: PaletteGroupId): string => {
		if (id === "sessions") return t("palette.group.sessions");
		if (id === "courses") return t("palette.group.courses");
		if (id === "assets") return t("palette.group.assets");
		return t("palette.group.actions");
	};

	const groupIcon = (id: PaletteGroupId) => {
		if (id === "sessions") return <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground/70" />;
		if (id === "courses") return <FolderIcon className="size-3.5 shrink-0 text-muted-foreground/70" />;
		if (id === "assets") return <BookOpenIcon className="size-3.5 shrink-0 text-muted-foreground/70" />;
		return <CommandIcon className="size-3.5 shrink-0 text-muted-foreground/70" />;
	};

	let runningFlatIndex = -1;

	return (
		<HostDialog
			open={open}
			onClose={() => {
				close();
				return "closed";
			}}
			initialFocusRef={inputRef}
			aria-labelledby={headingId}
			backdropProps={{
				"data-testid": "command-palette-backdrop",
				className: "fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[18vh]",
			}}
			frame={
				<motion.div
					data-testid="command-palette"
					initial={reducedMotion ? false : { opacity: 0, y: -4 }}
					animate={{ opacity: 1, y: 0 }}
					transition={reducedMotion ? { duration: 0 } : STUDY_SPRING}
					className="flex w-full max-w-[560px] flex-col overflow-hidden rounded-[4px] border border-border bg-popover text-popover-foreground shadow-lg"
					onClick={(e) => e.stopPropagation()}
				/>
			}
		>
			<span id={headingId} className="sr-only">
				{t("nav.commandPalette")}
			</span>
			<div className="flex h-11 items-center gap-2.5 border-b border-border px-3">
				<SearchIcon className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
				<input
					ref={inputRef}
					type="text"
					value={query}
					spellCheck={false}
					data-testid="command-palette-input"
					placeholder={t("palette.placeholder")}
					aria-label={t("palette.placeholder")}
					onChange={(e) => {
						setQuery(e.target.value);
						setActiveIndex(0);
					}}
					onKeyDown={(e) => {
						if (e.key === "Tab") {
							e.preventDefault();
							return;
						}
						if (e.key === "ArrowDown") {
							e.preventDefault();
							if (flatItems.length > 0) setActiveIndex((i) => (i + 1) % flatItems.length);
							return;
						}
						if (e.key === "ArrowUp") {
							e.preventDefault();
							if (flatItems.length > 0) setActiveIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
							return;
						}
						if (e.key === "Enter") {
							const item = flatItems[activeIndex];
							if (!item) return;
							e.preventDefault();
							runItem(item);
						}
					}}
					className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
				/>
				<kbd className="shrink-0 rounded-[3px] border border-border/80 bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
					Esc
				</kbd>
			</div>

			<div
				ref={listRef}
				role="listbox"
				data-testid="command-palette-list"
				className="max-h-[52vh] overflow-y-auto py-1.5"
			>
				{groups.map((group) => (
					<div key={group.id} className="mb-1 last:mb-0">
						<div className="flex items-center gap-2 px-3 py-1 text-[11px] uppercase tracking-widest text-muted-foreground/70">
							<span>{groupLabel(group.id)}</span>
							{group.id === "assets" && assetsLoading ? <BrailleSpinner className="h-2.5" /> : null}
						</div>
						{group.items.map((item) => {
							runningFlatIndex += 1;
							const idx = runningFlatIndex;
							const selected = idx === activeIndex;
							return (
								<button
									key={item.key}
									type="button"
									role="option"
									aria-selected={selected}
									data-palette-key={item.key}
									data-testid="command-palette-item"
									onMouseEnter={() => setActiveIndex(idx)}
									onClick={() => runItem(item)}
									className={cn(
										"relative flex min-h-8 w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-sm transition-colors",
										selected
											? "bg-accent text-foreground before:absolute before:bottom-0 before:left-0 before:top-0 before:w-0.5 before:bg-foreground"
											: "text-foreground/90 hover:bg-accent/60",
									)}
								>
									{groupIcon(group.id)}
									<span className="min-w-0 flex-1 truncate">{item.title}</span>
									{item.meta ? (
										<span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">
											{item.meta}
										</span>
									) : null}
									{item.shortcut ? (
										<kbd className="shrink-0 rounded-[3px] border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
											{item.shortcut}
										</kbd>
									) : null}
								</button>
							);
						})}
					</div>
				))}

				{query.trim() !== "" && assetsLoading && !groups.some((g) => g.id === "assets") ? (
					<div className="flex items-center gap-2 px-3 py-1.5 text-[11px] uppercase tracking-widest text-muted-foreground/70">
						<span>{t("palette.group.assets")}</span>
						<BrailleSpinner className="h-2.5" />
					</div>
				) : null}

				{flatItems.length === 0 && !assetsLoading ? (
					<div data-testid="command-palette-empty" className="px-3 py-6 text-center text-xs text-muted-foreground">
						{t("palette.empty")}
					</div>
				) : null}
			</div>

			<div className="flex items-center justify-between border-t border-border/70 px-3 py-1.5 text-[11px] text-muted-foreground/70">
				<span>{t("palette.hint")}</span>
			</div>
		</HostDialog>
	);
}
