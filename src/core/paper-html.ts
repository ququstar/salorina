/**
 * Paper HTML (2026-11-30): the print document for `printToPDF`.
 *
 * Everything visual lives here as CSS — a page is a fixed layout, not a model
 * output. Two modes share one stylesheet: `one` fills a single A4 sheet with a
 * clear header, section rhythm and callout boxes; `handout` lets the content
 * flow with roomier leading and page-break protection.
 */
import type { PaperSpec } from "./paper.ts";

const CJK_STACK = `"Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "SimSun", serif`;
const UI_STACK = `"Source Han Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

function today(): string {
	const now = new Date();
	return `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${String(now.getDate()).padStart(2, "0")}`;
}

/** A run of body text: preserve author line breaks inside a paragraph so a
 *  derivation does not get reflowed into one long line. */
function textHtml(text: string): string {
	return escapeHtml(text).replace(/\n/g, "<br />");
}

function blocksHtml(spec: PaperSpec): string {
	const out: string[] = [];
	for (const block of spec.blocks) {
		if (block.kind === "heading") {
			const tag = block.level === 3 ? "h3" : "h2";
			out.push(`<${tag}>${escapeHtml(block.text)}</${tag}>`);
			continue;
		}
		if (block.kind === "paragraph") {
			out.push(`<p>${textHtml(block.text)}</p>`);
			continue;
		}
		if (block.kind === "list") {
			const tag = block.ordered ? "ol" : "ul";
			out.push(`<${tag}>${block.items.map((item) => `<li>${textHtml(item)}</li>`).join("")}</${tag}>`);
			continue;
		}
		if (block.kind === "callout" || block.kind === "quote") {
			out.push(`<aside class="${block.kind}">${textHtml(block.text)}</aside>`);
			continue;
		}
		out.push('<hr class="rule" />');
	}
	return out.join("\n");
}

export function renderPaperHtml(spec: PaperSpec): string {
	const handout = spec.mode === "handout";
	const note = spec.dropped > 0
		? `<p class="dropped">为保持一页，省略了 ${spec.dropped} 段次要内容（讲义模式不省略）。</p>`
		: "";
	return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(spec.title)}</title>
<style>
	@page { size: A4; margin: 14mm 13mm; }
	* { box-sizing: border-box; }
	html, body { margin: 0; padding: 0; }
	body {
		font-family: ${CJK_STACK};
		color: #14161a;
		font-size: ${handout ? "10.5pt" : "10pt"};
		line-height: ${handout ? "1.85" : "1.7"};
		-webkit-print-color-adjust: exact;
		print-color-adjust: exact;
	}
	.sheet { ${handout ? "" : "min-height: 265mm;"} display: flex; flex-direction: column; gap: 6mm; }
	header.masthead { border-bottom: 1.2pt solid #14161a; padding-bottom: 2.5mm; }
	header.masthead .kicker {
		font-family: ${UI_STACK};
		font-size: 7.5pt;
		letter-spacing: .16em;
		text-transform: uppercase;
		color: #6b7280;
	}
	header.masthead h1 {
		font-size: ${handout ? "20pt" : "18pt"};
		line-height: 1.35;
		margin: 1.5mm 0 1mm;
		letter-spacing: .01em;
	}
	header.masthead .meta {
		font-family: ${UI_STACK};
		font-size: 8pt;
		color: #6b7280;
	}
	main { display: flex; flex-direction: column; gap: 4mm; }
	h2 {
		font-size: 11.5pt;
		margin: 2mm 0 1mm;
		padding-left: 2.4mm;
		border-left: 3pt solid #2f6f4f;
		line-height: 1.4;
		break-after: avoid;
	}
	h3 { font-size: 10.5pt; margin: 2mm 0 1mm; break-after: avoid; }
	p { margin: 0; text-align: justify; }
	ul, ol { margin: 0; padding-left: 6mm; }
	li { margin: 3.5pt 0; }
	aside.callout {
		border: 0.8pt solid #b9d3c5;
		background: #f2f7f4;
		border-radius: 2mm;
		padding: 2.6mm 3mm;
		break-inside: avoid;
	}
	aside.quote {
		border-left: 2.5pt solid #cfd6dd;
		color: #43494f;
		padding: 1mm 0 1mm 3mm;
		break-inside: avoid;
	}
	hr.rule { border: none; border-top: 0.5pt dashed #c3c9d0; margin: 3mm 0; width: 100%; }
	p.dropped { font-family: ${UI_STACK}; font-size: 7.5pt; color: #8a9099; margin-top: 2mm; }
	footer {
		margin-top: auto;
		border-top: 0.6pt solid #c3c9d0;
		padding-top: 2mm;
		font-family: ${UI_STACK};
		font-size: 7.5pt;
		color: #6b7280;
		display: flex;
		justify-content: space-between;
	}
	@media print { .sheet { page-break-inside: auto; } }
</style>
</head>
<body>
<div class="sheet">
	<header class="masthead">
		<div class="kicker">Salorina · 整理稿</div>
		<h1>${escapeHtml(spec.title)}</h1>
		<div class="meta">${today()} · ${handout ? "讲义模式" : "一页核对版"}</div>
	</header>
	<main>
		${blocksHtml(spec)}
		${note}
	</main>
	<footer>
		<span>${escapeHtml(spec.title)}</span>
		<span>Salorina · 学而整理</span>
	</footer>
</div>
</body>
</html>`;
}
