/**
 * Declarative course modes, dock registry descriptors, and study desktop presets.
 *
 * Preserves ChatKind ("teach" | "practice") and Phase3 untouched while letting
 * each class kind declare its dock, default right-shelf tab, and feature gate.
 * StudyPreset trims visible entry points only; sessions outside the active
 * preset are never hidden or deleted — partitionByPreset places them in a
 * collapsible fallback group.
 */
import type { CourseType, FeaturesSettings, StudyPreset } from "../src/core/index.ts";

export type ShelfTab = "stationery" | "folder" | "bookshelf" | "review-desk";

export const ALL_SHELF_TABS: readonly ShelfTab[] = [
	"stationery",
	"folder",
	"bookshelf",
	"review-desk",
] as const;

export type FeatureFlagKey = Exclude<keyof FeaturesSettings, "studyPreset" | "reviewFrequency">;

export type DockKind = "question" | "practice" | "feynman" | "lab" | "review";

export interface CourseModeSpec {
	type: CourseType;
	/** Native underlying session kind ("teach" or "practice"). */
	underlyingKind: "teach" | "practice";
	/** Registered dock slot id, or null for the default composer. */
	dockKind: DockKind | null;
	/** Default right-shelf drawer tab when opening a section of this mode. */
	defaultShelfTab: ShelfTab;
	/** Optional feature switch gating creation/interactive mode. */
	featureFlag?: FeatureFlagKey;
	/** "ready" modes ship in the current milestone; "slot" reserves future pipelines. */
	status: "ready" | "slot";
}

export const COURSE_MODE_SPECS: Record<CourseType, CourseModeSpec> = {
	teach: {
		type: "teach",
		underlyingKind: "teach",
		dockKind: "question",
		defaultShelfTab: "bookshelf",
		status: "ready",
	},
	practice: {
		type: "practice",
		underlyingKind: "practice",
		dockKind: "practice",
		defaultShelfTab: "review-desk",
		status: "ready",
	},
	feynman: {
		type: "feynman",
		underlyingKind: "teach",
		dockKind: "feynman",
		defaultShelfTab: "folder",
		featureFlag: "feynmanDock",
		status: "ready",
	},
	organize: {
		type: "organize",
		underlyingKind: "teach",
		dockKind: null,
		defaultShelfTab: "folder",
		status: "ready",
	},
	"hands-on": {
		type: "hands-on",
		underlyingKind: "teach",
		dockKind: "lab",
		defaultShelfTab: "folder",
		status: "slot",
	},
	review: {
		type: "review",
		underlyingKind: "practice",
		dockKind: "review",
		defaultShelfTab: "review-desk",
		status: "slot",
	},
};

export const ORDERED_COURSE_MODES: readonly CourseModeSpec[] = [
	COURSE_MODE_SPECS.teach,
	COURSE_MODE_SPECS.practice,
	COURSE_MODE_SPECS.feynman,
	COURSE_MODE_SPECS.review,
	COURSE_MODE_SPECS.organize,
	COURSE_MODE_SPECS["hands-on"],
];

export interface StudyPresetSpec {
	id: StudyPreset;
	/** Class kinds surfaced in the left rail & creation menu. */
	courseTypes: readonly CourseType[];
	/** Right-shelf drawer tabs surfaced under this preset (empty = shelf folded/hidden). */
	shelfTabs: readonly ShelfTab[];
	/** Whether the course library grouping should stay active. */
	showCourseTree: boolean;
}

export const STUDY_PRESETS: Record<StudyPreset, StudyPresetSpec> = {
	full: {
		id: "full",
		courseTypes: ["teach", "practice", "feynman", "review", "organize", "hands-on"],
		shelfTabs: ["stationery", "folder", "bookshelf", "review-desk"],
		showCourseTree: true,
	},
	"drill-review": {
		id: "drill-review",
		courseTypes: ["practice", "review"],
		shelfTabs: ["review-desk", "folder"],
		showCourseTree: true,
	},
	"lecture-notes": {
		id: "lecture-notes",
		courseTypes: ["teach", "feynman", "organize"],
		shelfTabs: ["bookshelf", "folder", "stationery"],
		showCourseTree: true,
	},
	"feynman-sprint": {
		id: "feynman-sprint",
		courseTypes: ["feynman", "teach"],
		shelfTabs: ["folder", "bookshelf"],
		showCourseTree: true,
	},
	minimal: {
		id: "minimal",
		courseTypes: ["teach", "practice", "feynman", "review", "organize", "hands-on"],
		shelfTabs: [],
		showCourseTree: false,
	},
};

export const ORDERED_STUDY_PRESETS: readonly StudyPresetSpec[] = [
	STUDY_PRESETS.full,
	STUDY_PRESETS["drill-review"],
	STUDY_PRESETS["lecture-notes"],
	STUDY_PRESETS["feynman-sprint"],
	STUDY_PRESETS.minimal,
];

export function getCourseModeSpec(type?: CourseType | null): CourseModeSpec {
	if (!type) return COURSE_MODE_SPECS.teach;
	return COURSE_MODE_SPECS[type] ?? COURSE_MODE_SPECS.teach;
}

export function getPresetSpec(preset?: StudyPreset | null): StudyPresetSpec {
	if (!preset) return STUDY_PRESETS.full;
	return STUDY_PRESETS[preset] ?? STUDY_PRESETS.full;
}

export function isCourseTypeInPreset(courseType: CourseType | undefined, preset?: StudyPreset | null): boolean {
	const resolvedType: CourseType = courseType ?? "teach";
	return getPresetSpec(preset).courseTypes.includes(resolvedType);
}

export function getVisibleShelfTabs(preset?: StudyPreset | null): readonly ShelfTab[] {
	return getPresetSpec(preset).shelfTabs;
}

export function partitionByPreset<T extends { courseType?: CourseType }>(
	items: readonly T[],
	preset?: StudyPreset | null,
): { visible: T[]; hidden: T[] } {
	const visible: T[] = [];
	const hidden: T[] = [];
	for (const item of items) {
		if (isCourseTypeInPreset(item.courseType, preset)) visible.push(item);
		else hidden.push(item);
	}
	return { visible, hidden };
}
