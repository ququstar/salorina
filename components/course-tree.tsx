"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRightIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { useInteractionLayers } from "@/components/interaction-layers";
import { MenuShell } from "@/components/menu-shell";
import { RenameRow, SessionRow } from "@/components/sidebar";
import {
	SIDEBAR_COMPACT_ROW,
	SidebarFolderRule,
	sidebarFolderBox,
	sidebarNameFont,
	sidebarRail,
	sidebarRowBox,
} from "@/components/sidebar-folders";
import { getPresetSpec, ORDERED_COURSE_MODES } from "@/lib/course-modes";
import { buildCourseTreeModel } from "@/lib/course-tree-model";
import { useLocale } from "@/lib/i18n/locale-context";
import type { MessageKey } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";
import type { ChatListItem, CourseListItem, CourseType, StudyPreset } from "@/src/core";

const COLLAPSED_KEY = "lh:course-collapsed";

function loadCollapsed(): Record<string, boolean> {
	if (typeof window === "undefined") return {};
	try {
		const raw = localStorage.getItem(COLLAPSED_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as unknown;
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return parsed as Record<string, boolean>;
		}
	} catch {
		/* ignore corrupt storage */
	}
	return {};
}

function saveCollapsed(state: Record<string, boolean>): void {
	if (typeof window === "undefined") return;
	try {
		localStorage.setItem(COLLAPSED_KEY, JSON.stringify(state));
	} catch {
		/* ignore storage quota */
	}
}

/**
 * Course tree built strictly on LearnHarness v0.7.0's native sidebar-folders
 * geometry: zero rounded corners on rows, SidebarFolderRule only at folder
 * outer boundaries, 1px vertical rail on expanded folders, and unfiled
 * sessions sitting directly at depth 0 below courses.
 */
export function CourseTree({
	courses,
	chats,
	preset,
	feynmanEnabled,
	query,
	compact = false,
	creatingCourse,
	onCloseCreateCourse,
	activeChatId,
	kbdChatId,
	renamingId,
	onCommitRenameChat,
	onCancelRenameChat,
	onOpenChat,
	onOpenNewSection,
	onContextMenu,
	onCoursesChanged,
}: {
	courses: readonly CourseListItem[] | null;
	chats: readonly ChatListItem[] | null;
	preset: StudyPreset;
	feynmanEnabled: boolean;
	query: string;
	compact?: boolean;
	creatingCourse: boolean;
	onCloseCreateCourse: () => void;
	activeChatId: string | null;
	kbdChatId: string | null;
	renamingId: string | null;
	onCommitRenameChat: (id: string, next: string) => void;
	onCancelRenameChat: () => void;
	onOpenChat: (chatId: string) => void;
	onOpenNewSection: (courseId: string, courseType: CourseType) => void;
	onContextMenu: (e: React.MouseEvent<HTMLButtonElement>, chat: ChatListItem) => void;
	onCoursesChanged: () => void;
}) {
	const { t } = useLocale();
	const interactions = useInteractionLayers();
	const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
	const [newCourseName, setNewCourseName] = useState("");
	const [creatingBusy, setCreatingBusy] = useState(false);
	const newInputRef = useRef<HTMLInputElement>(null);

	const [renamingCourseId, setRenamingCourseId] = useState<string | null>(null);
	const [renameDraft, setRenameDraft] = useState("");

	const [ctxCourseId, setCtxCourseId] = useState<string | null>(null);
	const [ctxSubmenu, setCtxSubmenu] = useState<"new-section" | "confirm-delete" | null>(null);
	const ctxAnchorRef = useRef<HTMLElement | null>(null);

	useEffect(() => {
		setCollapsed(loadCollapsed());
	}, []);

	useEffect(() => {
		if (creatingCourse) {
			setNewCourseName("");
			requestAnimationFrame(() => newInputRef.current?.focus());
		}
	}, [creatingCourse]);

	useEffect(() => {
		if (!ctxCourseId) return;
		const onPointerDown = (e: PointerEvent) => {
			if (!interactions.isElementEligible(document.querySelector<HTMLElement>('[data-testid="course-context-menu"]'))) {
				return;
			}
			const target = e.target as Node;
			if (ctxAnchorRef.current?.contains(target)) return;
			if (target instanceof Element && target.closest("[data-lh-menu]")) return;
			setCtxCourseId(null);
			setCtxSubmenu(null);
		};
		document.addEventListener("pointerdown", onPointerDown);
		return () => document.removeEventListener("pointerdown", onPointerDown);
	}, [ctxCourseId, interactions]);

	const toggleGroup = useCallback((key: string, defaultCollapsed = false) => {
		setCollapsed((prev) => {
			const current = prev[key] ?? defaultCollapsed;
			const next = { ...prev, [key]: !current };
			saveCollapsed(next);
			return next;
		});
	}, []);

	const isExpanded = useCallback(
		(key: string, defaultCollapsed = false) => {
			if (query.trim()) return true;
			return !(collapsed[key] ?? defaultCollapsed);
		},
		[collapsed, query],
	);

	const handleCreateCourse = async () => {
		const trimmed = newCourseName.trim();
		if (!trimmed) {
			onCloseCreateCourse();
			return;
		}
		if (creatingBusy) return;
		setCreatingBusy(true);
		try {
			const res = await fetch("/api/courses", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ name: trimmed }),
			});
			if (res.ok) {
				setNewCourseName("");
				onCloseCreateCourse();
				onCoursesChanged();
			}
		} finally {
			setCreatingBusy(false);
		}
	};

	const handleCommitCourseRename = async (courseId: string) => {
		const trimmed = renameDraft.trim();
		setRenamingCourseId(null);
		if (!trimmed) return;
		const res = await fetch(`/api/courses/${courseId}`, {
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: trimmed }),
		});
		if (res.ok) onCoursesChanged();
	};

	const handleDeleteCourse = async (courseId: string) => {
		setCtxCourseId(null);
		setCtxSubmenu(null);
		const res = await fetch(`/api/courses/${courseId}`, { method: "DELETE" });
		if (res.ok) onCoursesChanged();
	};

	const availableCourseModes = useMemo(() => {
		const allowed = getPresetSpec(preset).courseTypes;
		return ORDERED_COURSE_MODES.filter((spec) => {
			if (!allowed.includes(spec.type)) return false;
			if (spec.type === "feynman" && !feynmanEnabled) return false;
			return true;
		});
	}, [preset, feynmanEnabled]);

	const model = useMemo(
		() => buildCourseTreeModel(courses ?? [], chats ?? [], preset, query),
		[courses, chats, preset, query],
	);

	if (chats === null || courses === null) {
		return <div className="px-4 py-4 text-xs text-muted-foreground">{t("course.loading")}</div>;
	}

	const hasAnyVisible = model.groups.length > 0 || model.unclassified.length > 0 || model.otherPreset.length > 0;

	const renderSession = (chat: ChatListItem, depth: number) => (
		<div key={chat.id} className="relative" style={{ marginLeft: sidebarRowBox(depth).marginLeft }}>
			{renamingId === chat.id ? (
				<RenameRow
					chat={chat}
					depth={depth}
					compact={compact}
					onCommit={(next) => onCommitRenameChat(chat.id, next)}
					onCancel={onCancelRenameChat}
				/>
			) : (
				<SessionRow
					chat={chat}
					depth={depth}
					compact={compact}
					active={activeChatId === chat.id}
					kbdSelected={kbdChatId === chat.id}
					onOpen={() => onOpenChat(chat.id)}
					onContextMenu={(e) => onContextMenu(e, chat)}
				/>
			)}
		</div>
	);

	return (
		<div data-testid="course-tree">
			{creatingCourse && (
				<div
					data-testid="sidebar-new-folder-row"
					className={cn("relative flex w-full items-center gap-1 pr-3", compact ? SIDEBAR_COMPACT_ROW : "py-1.5")}
					style={sidebarFolderBox(0)}
				>
					<SidebarFolderRule depth={0} edge="top" />
					<span aria-hidden="true" className="size-3.5 shrink-0" />
					<FolderIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
					<input
						ref={newInputRef}
						type="text"
						value={newCourseName}
						data-testid="new-course-input"
						onChange={(e) => setNewCourseName(e.target.value)}
						onBlur={() => void handleCreateCourse()}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								void handleCreateCourse();
							} else if (e.key === "Escape") {
								e.stopPropagation();
								setNewCourseName("");
								onCloseCreateCourse();
							}
						}}
						placeholder={t("course.newPlaceholder")}
						className={cn(
							"min-w-0 flex-1 border-0 border-b border-border bg-transparent px-0 text-foreground outline-none placeholder:text-muted-foreground/60",
							sidebarNameFont(compact),
						)}
					/>
					<SidebarFolderRule depth={0} edge="bottom" />
				</div>
			)}

			{!hasAnyVisible && !creatingCourse && (
				<div className="px-4 py-4 text-xs text-muted-foreground">
					{query.trim() ? t("course.noMatch") : t("course.noSessions")}
				</div>
			)}

			{model.groups.map(({ course, sections }, index) => {
				const expanded = isExpanded(`c:${course.id}`, false);
				const Icon = expanded ? FolderOpenIcon : FolderIcon;
				const contentsShown = expanded && sections.length > 0;
				return (
					<div key={course.id} data-testid={`course-group-${course.id}`} className="relative">
						{index === 0 && !creatingCourse && <SidebarFolderRule depth={0} edge="top" />}
						{sections.length > 0 && (
							<div
								aria-hidden="true"
								data-testid={`course-folder-thread-${course.id}`}
								className={cn(
									"pointer-events-none absolute top-[23px] bottom-0 w-px bg-border/50 transition-opacity duration-150",
									contentsShown ? "opacity-100" : "opacity-0",
								)}
								style={{ left: sidebarRail(0) }}
							/>
						)}
						{renamingCourseId === course.id ? (
							<div
								className={cn("flex w-full items-center gap-1 pr-3", compact ? SIDEBAR_COMPACT_ROW : "py-1.5")}
								style={{ paddingLeft: sidebarFolderBox(0).paddingLeft }}
							>
								<ChevronRightIcon
									aria-hidden="true"
									className={cn("size-3.5 shrink-0 text-muted-foreground/70 transition-transform duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)]", expanded && "rotate-90")}
								/>
								<Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
								<input
									autoFocus
									value={renameDraft}
									onChange={(e) => setRenameDraft(e.target.value)}
									onBlur={() => void handleCommitCourseRename(course.id)}
									onKeyDown={(e) => {
										if (e.key === "Enter") e.currentTarget.blur();
										if (e.key === "Escape") {
											e.stopPropagation();
											setRenamingCourseId(null);
										}
									}}
									className={cn(
										"min-w-0 flex-1 border-0 border-b border-border bg-transparent px-0 text-foreground outline-none",
										sidebarNameFont(compact),
									)}
								/>
							</div>
						) : (
							<button
								type="button"
								data-testid={`sidebar-course-${course.id}`}
								aria-expanded={expanded}
								onClick={() => toggleGroup(`c:${course.id}`, false)}
								onContextMenu={(e) => {
									e.preventDefault();
									ctxAnchorRef.current = e.currentTarget;
									setCtxSubmenu(null);
									setCtxCourseId(course.id);
								}}
								className={cn(
									"flex w-full cursor-pointer items-center gap-1 pr-3 text-left transition-colors duration-150 hover:bg-accent",
									compact ? SIDEBAR_COMPACT_ROW : "py-1.5",
								)}
								style={{ paddingLeft: sidebarFolderBox(0).paddingLeft }}
							>
								<ChevronRightIcon
									aria-hidden="true"
									className={cn("size-3.5 shrink-0 text-muted-foreground/70 transition-transform duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)]", expanded && "rotate-90")}
								/>
								<Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
								<span className={cn("min-w-0 flex-1 truncate text-foreground", sidebarNameFont(compact))}>
									{course.name}
								</span>
							</button>
						)}
						{sections.length > 0 && (
							<div
								className={cn(
									"grid transition-[grid-template-rows,opacity] duration-180 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
									expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
								)}
							>
								<div className="min-h-0 overflow-hidden">
									{sections.map((chat) => renderSession(chat, 1))}
								</div>
							</div>
						)}
						<SidebarFolderRule depth={0} edge="bottom" />
					</div>
				);
			})}

			{/* Unfiled sessions sit directly at depth 0 under courses, matching v0.7.0
			    native layout — but they now get a caption: without one they read as
			    rows of some course (and `nav.unclassified` was a dead string). */}
			{model.unclassified.length > 0 && (
				<div data-testid="course-group-unclassified" className="relative">
					<SidebarFolderRule depth={0} edge="top" />
					<div className="flex items-center gap-1.5 px-3 py-1 font-ui text-[11px] uppercase tracking-wider text-muted-foreground">
						<FolderIcon className="size-3 shrink-0" />
						<span className="truncate">{t("nav.unclassified")}</span>
						<span className="font-mono text-[10px] tabular-nums text-muted-foreground/70">
							{model.unclassified.length}
						</span>
					</div>
				</div>
			)}
			{model.unclassified.map((chat) => renderSession(chat, 0))}

			{/* Hidden-by-preset sessions remain reachable in a single collapsed folder at the bottom. */}
			{model.otherPreset.length > 0 && (() => {
				const expanded = isExpanded("other-preset", true);
				const Icon = expanded ? FolderOpenIcon : FolderIcon;
				return (
					<div data-testid="course-group-other-preset" className="relative">
						<SidebarFolderRule depth={0} edge="top" />
						<div
							aria-hidden="true"
							className={cn(
								"pointer-events-none absolute top-[23px] bottom-0 w-px bg-border/50 transition-opacity duration-150",
								expanded ? "opacity-100" : "opacity-0",
							)}
							style={{ left: sidebarRail(0) }}
						/>
						<button
							type="button"
							aria-expanded={expanded}
							onClick={() => toggleGroup("other-preset", true)}
							className={cn(
								"flex w-full cursor-pointer items-center gap-1 pr-3 text-left text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground",
								compact ? SIDEBAR_COMPACT_ROW : "py-1.5",
							)}
							style={{ paddingLeft: sidebarFolderBox(0).paddingLeft }}
						>
							<ChevronRightIcon
								aria-hidden="true"
								className={cn("size-3.5 shrink-0 text-muted-foreground/70 transition-transform duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)]", expanded && "rotate-90")}
							/>
							<Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
							<span className={cn("min-w-0 flex-1 truncate", sidebarNameFont(compact))}>
								{t("nav.otherCourseTypes")}
							</span>
						</button>
						<div
							className={cn(
								"grid transition-[grid-template-rows,opacity] duration-180 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
								expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
							)}
						>
							<div className="min-h-0 overflow-hidden">
								{model.otherPreset.map((chat) => renderSession(chat, 1))}
							</div>
						</div>
						<SidebarFolderRule depth={0} edge="bottom" />
					</div>
				);
			})()}

			{ctxCourseId && (
				<MenuShell
					anchorRef={ctxAnchorRef}
					testid="course-context-menu"
					preferredSide="down"
					onClose={() => {
						setCtxCourseId(null);
						setCtxSubmenu(null);
						return "closed";
					}}
					menuClass="flex w-52 flex-col gap-0.5 rounded-xl border bg-card p-2 text-xs shadow-xl"
				>
					<button
						type="button"
						data-testid="course-ctx-new-section"
						onClick={() => setCtxSubmenu((v) => (v === "new-section" ? null : "new-section"))}
						className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-accent"
					>
						<span>{t("course.newSection")}</span>
						<ChevronRightIcon
							className={cn("size-3 opacity-70 transition-transform", ctxSubmenu === "new-section" && "rotate-90")}
						/>
					</button>
					{ctxSubmenu === "new-section" && (
						<div className="ml-2 flex flex-col gap-0.5 border-l border-border/60 pl-1.5">
							{availableCourseModes.map((spec) => (
								<button
									key={spec.type}
									type="button"
									data-testid={`new-section-kind-${spec.type}`}
									onClick={() => {
										const targetId = ctxCourseId;
										setCtxCourseId(null);
										setCtxSubmenu(null);
										onOpenNewSection(targetId, spec.type);
									}}
									className="rounded-md px-2 py-1 text-left text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
								>
									{t(`courseType.${spec.type}` as MessageKey)}
								</button>
							))}
						</div>
					)}
					<button
						type="button"
						data-testid="course-ctx-rename"
						onClick={() => {
							const target = courses.find((c) => c.id === ctxCourseId);
							setCtxCourseId(null);
							setCtxSubmenu(null);
							if (target) {
								setRenamingCourseId(target.id);
								setRenameDraft(target.name);
							}
						}}
						className="flex items-center rounded-lg px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-accent"
					>
						{t("course.rename")}
					</button>
					{ctxSubmenu === "confirm-delete" ? (
						<div className="mt-1 border-t border-border/60 px-2 pt-2 pb-1">
							<p className="text-[11px] leading-relaxed text-muted-foreground">{t("course.deleteConfirm")}</p>
							<div className="mt-2 flex items-center justify-end gap-1.5">
								<button
									type="button"
									onClick={() => setCtxSubmenu(null)}
									className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
								>
									{t("course.cancel")}
								</button>
								<button
									type="button"
									onClick={() => void handleDeleteCourse(ctxCourseId)}
									className="rounded-md bg-destructive/20 px-2 py-1 text-[11px] font-medium text-error hover:bg-destructive/30"
								>
									{t("course.confirmDeleteBtn")}
								</button>
							</div>
						</div>
					) : (
						<button
							type="button"
							data-testid="course-ctx-delete"
							onClick={() => setCtxSubmenu("confirm-delete")}
							className="flex items-center rounded-lg px-2.5 py-1.5 text-left text-muted-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
						>
							{t("course.delete")}
						</button>
					)}
				</MenuShell>
			)}
		</div>
	);
}
