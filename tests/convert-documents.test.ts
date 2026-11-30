import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import AdmZip from "adm-zip";
import * as XLSX from "xlsx";
import { convertToText, convertibleExtension, legacyOfficeExtension } from "../src/agent/convert/index.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-convert-"));

function writeDocx(file: string, paragraphs: string[]) {
	const zip = new AdmZip();
	zip.addFile("word/document.xml", Buffer.from(
		`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
			.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
			.join("")}</w:body></w:document>`,
	));
	zip.writeZip(file);
}

describe("document conversion (office → text)", () => {
	it("knows which extensions it owns", () => {
		assert.equal(convertibleExtension("a.DOCX"), true);
		assert.equal(convertibleExtension("a.pdf"), false);
		assert.equal(legacyOfficeExtension("a.doc"), true);
	});

	it("converts docx paragraphs to text", async () => {
		const file = path.join(dir, "note.docx");
		writeDocx(file, ["第一段：方向不变", "第二段：练习"]);
		const out = await convertToText(file);
		assert.ok(out);
		assert.match(out.text, /converted from \.docx/);
		assert.match(out.text, /第一段：方向不变/);
	});

	it("converts a workbook to a pipe table", async () => {
		const file = path.join(dir, "book.xlsx");
		const wb = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["概念", "含义"], ["特征值", "方向不变"]]), "S1");
		XLSX.writeFile(wb, file);
		const out = await convertToText(file);
		assert.ok(out);
		assert.match(out.text, /## S1/);
		assert.match(out.text, /特征值 \| 方向不变/);
	});

	it("refuses legacy binary Office with an actionable message", async () => {
		await assert.rejects(() => convertToText(path.join(dir, "old.doc")), /另存为|save it as/);
	});

	it("returns null for extensions it does not own", async () => {
		assert.equal(await convertToText(path.join(dir, "plain.txt")), null);
	});
});