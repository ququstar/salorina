import type { Locale } from "./messages";

/**
 * Display names for system-prompt segments (Salorina, 2026-11-27).
 *
 * These are LABELS ONLY. The English segment name derived from the file path is
 * the identity used everywhere else — mapping keys, API paths, stored overrides —
 * and it never changes. Translating the label must not translate the prompt body:
 * the bodies are pipeline text.
 */
const ZH: Record<string, string> = {
	"teacher/05-method.md": "教学法",
	"teacher/10-planning.md": "课程规划",
	"teacher/20-teaching.md": "讲解方式",
	"teacher/28-predictions.md": "预测与检查",
	"teacher/30-question-principles.md": "出题原则",
	"teacher/40-jobs.md": "后台研究",
	"teacher/50-demos.md": "互动演示",
	"teacher/55-images.md": "图片与图示",
	"teacher/60-course.md": "课程目录",
	"teacher/70-shelf.md": "产出物架子",
	"prober/10-probe-doctrine.md": "探针准则",
	"practice/00-base.md": "练习基础",
	"practice/10-doctrine.md": "判题准则",
	"shared/10-voice.md": "语气",
	"shared/15-accuracy.md": "准确性",
	"shared/16-mental-model.md": "学习者模型",
	"shared/20-question-tools.md": "出题工具",
	"shared/25-confidence.md": "把握度",
	"shared/30-learner-files.md": "学习者文件",
	"shared/35-side-conversations.md": "旁支问答",
	"shared/40-formatting.md": "排版与格式",
	"side-chat/00-base.md": "侧问基础",
	"side-chat/90-style.md": "侧问风格",
};

/** Fallback by derived name, for paths this table does not spell out. */
const ZH_BY_NAME: Record<string, string> = {
	Method: "教学法",
	Planning: "课程规划",
	Teaching: "讲解方式",
	Predictions: "预测与检查",
	"Question principles": "出题原则",
	Jobs: "后台研究",
	Demos: "互动演示",
	Images: "图片与图示",
	Course: "课程目录",
	Shelf: "产出物架子",
	"Probe doctrine": "探针准则",
	Doctrine: "判题准则",
	"System prompt": "系统提示词",
	Voice: "语气",
	Accuracy: "准确性",
	"Mental model": "学习者模型",
	"Question tools": "出题工具",
	Confidence: "把握度",
	"Learner files": "学习者文件",
	"Side conversations": "旁支问答",
	Formatting: "排版与格式",
};

export function segmentLabel(locale: Locale, path: string, derivedName: string): string {
	if (locale !== "zh-CN") return derivedName;
	return ZH[path] ?? ZH_BY_NAME[derivedName] ?? derivedName;
}
