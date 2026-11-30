/**
 * Paper spec (2026-11-30): the organize final draft → a print spec.
 *
 * Owner's rule for the PDF: "要能出图的，不能只有文字，太干，没排版" — so the
 * layout is decided HERE, by code, never by the model: the draft is parsed into
 * a small set of block kinds, and the renderer turns each kind into one styled
 * element. A model may later choose what goes in a figure slot; it never writes
 * markup, so a bad generation cannot produce an ugly page.
 *
 * Deliberately a pure function: markdown in, blocks out — unit-testable without
 * a browser, and reusable by both the one-page and the handout mode.
 */

export type PaperMode = "one" | "handout";

export type PaperBlock =
	| { kind: "heading"; level: 1 | 2 | 3; text: string }
	| { kind: "paragraph"; text: string }
	| { kind: "list"; ordered: boolean; items: string[] }
	| { kind: "callout"; text: string }
	| { kind: "quote"; text: string }
	| { kind: "rule" };

export interface PaperSpec {
	title: string;
	mode: PaperMode;
	blocks: PaperBlock[];
	/** Blocks the one-page overflow rule had to drop (handout never drops). */
	dropped: number;
}

const RULE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const CALLOUT = /^\s*>\s?(.*)$/;

/** A one-page sheet holds roughly this much body text before it looks cramped. */
const ONE_PAGE_BUDGET = 2600;

/** Strip markdown inline emphasis so the block text renders as plain text; the
 *  renderer re-applies typography itself (bold lead-ins matter, arbitrary HTML
 *  does not). */
function plain(text: string): string {
	return text
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/__([^_]+)__/g, "$1")
		.replace(/(^|[^*])\*([^*]+)\*/g, "$1$2")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.trim();
}

/** Parse the draft into blocks. Fenced code is kept as preformatted text — a
 *  formula or a short derivation is exactly what a student wants on paper. */
export function parseBlocks(markdown: string): PaperBlock[] {
	const blocks: PaperBlock[] = [];
	const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
	let paragraph: string[] = [];
	let list: { ordered: boolean; items: string[] } | null = null;
	let inFence = false;
	let fence: string[] = [];

	const flushParagraph = () => {
		const text = plain(paragraph.join(" "));
		if (text) blocks.push({ kind: "paragraph", text });
		paragraph = [];
	};
	const flushList = () => {
		if (list) blocks.push({ kind: "list", ordered: list.ordered, items: list.items.map(plain).filter(Boolean) });
		list = null;
	};
	const flushFence = () => {
		if (fence.length) blocks.push({ kind: "paragraph", text: fence.join("\n") });
		fence = [];
	};

	for (const line of lines) {
		if (/^\s*```/.test(line)) {
			if (inFence) {
				flushFence();
				inFence = false;
			} else {
				flushParagraph();
				flushList();
				inFence = true;
			}
			continue;
		}
		if (inFence) {
			fence.push(line);
			continue;
		}
		if (!line.trim()) {
			flushParagraph();
			flushList();
			continue;
		}
		if (RULE.test(line)) {
			flushParagraph();
			flushList();
			blocks.push({ kind: "rule" });
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			flushParagraph();
			flushList();
			const level = Math.min(3, Math.max(1, heading[1]!.length)) as 1 | 2 | 3;
			const text = plain(heading[2]!);
			if (text) blocks.push({ kind: "heading", level, text });
			continue;
		}
		const bullet = BULLET.exec(line);
		if (bullet) {
			flushParagraph();
			if (!list || list.ordered) {
				flushList();
				list = { ordered: false, items: [] };
			}
			list.items.push(bullet[1]!);
			continue;
		}
		const numbered = NUMBERED.exec(line);
		if (numbered) {
			flushParagraph();
			if (!list || !list.ordered) {
				flushList();
				list = { ordered: true, items: [] };
			}
			list.items.push(numbered[1]!);
			continue;
		}
		const callout = CALLOUT.exec(line);
		if (callout) {
			flushParagraph();
			flushList();
			const text = plain(callout[1]!);
			if (text) blocks.push({ kind: "callout", text });
			continue;
		}
		flushList();
		paragraph.push(line.trim());
	}
	flushParagraph();
	flushList();
	flushFence();
	return blocks;
}

/** Keep the page readable: drop trailing detail (rules and later paragraphs)
 *  rather than shrinking type to dust. Headings always survive so the sheet
 *  still tells the student what it is about. */
function fitOnePage(blocks: PaperBlock[]): { blocks: PaperBlock[]; dropped: number } {
	const kept: PaperBlock[] = [];
	let used = 0;
	let dropped = 0;
	for (const block of blocks) {
		const weight =
			block.kind === "heading" ? 40 :
			block.kind === "paragraph" || block.kind === "callout" ? block.text.length :
			block.kind === "list" ? block.items.join(" ").length :
			block.kind === "quote" ? block.text.length : 8;
		if (used + weight > ONE_PAGE_BUDGET && kept.length > 3) {
			dropped += 1;
			continue;
		}
		used += weight;
		kept.push(block);
	}
	return { blocks: kept, dropped };
}

/** Build the print spec for a draft. `title` wins over the first H1. */
export function buildPaper(markdown: string, options: { title?: string; mode?: PaperMode } = {}): PaperSpec {
	const mode = options.mode ?? "one";
	const blocks = parseBlocks(markdown);
	const heading = blocks.find((block) => block.kind === "heading" && block.level === 1);
	const firstLine = markdown.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
	const title = (options.title?.trim() || (heading?.kind === "heading" ? heading.text : "") || plain(firstLine) || "知识整理稿").slice(0, 120);
	// The draft's opening H1 is the document title, not a section: drop the FIRST
	// one even when an explicit title was supplied (otherwise it came back as a
	// small heading right under the masthead — caught on the printed sample).
	const titleIndex = blocks.findIndex((block) => block.kind === "heading" && block.level === 1);
	const body = blocks.filter((_, index) => index !== titleIndex);
	if (mode === "handout") return { title, mode, blocks: body, dropped: 0 };
	const fitted = fitOnePage(body);
	return { title, mode, blocks: fitted.blocks, dropped: fitted.dropped };
}
