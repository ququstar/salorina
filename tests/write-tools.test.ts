import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, describe, it } from "node:test";

/**
 * write_file / edit_file / list_files (2026-11-30). The point of these tools is
 * the LEARNER's ability to keep what the teacher makes — and the point of the
 * confinement is that this must never reach their own folders.
 *
 * LH_DATA_DIR is redirected before the modules load, so the workspace and the
 * shelf both live in a throwaway directory.
 */
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-write-"));
process.env.LH_DATA_DIR = dataDir;

type Tools = Record<string, { execute: (id: string, input: unknown) => Promise<{ content: { type: string; text?: string }[] }> }>;
let tools: Tools;
const registered: { file: string; title?: string }[] = [];

const textOf = (result: { content: { type: string; text?: string }[] }) =>
	result.content.map((part) => part.text ?? "").join("\n");

before(async () => {
	const mod = await import("../src/agent/tools/write.ts");
	tools = mod.createWriteTools({
		chatId: "chat-w1",
		register: (file: string, title?: string) => {
			registered.push({ file, title });
			return "shelf: test-asset";
		},
	}) as unknown as Tools;
});

describe("workspace write tools", () => {
	it("writes a file and registers it on the shelf", async () => {
		const out = textOf(await tools.write_file!.execute("w1", { path: "notes/outline.md", content: "# 提纲\n- 特征值\n", title: "线性代数提纲" }));
		assert.match(out, /Wrote notes\/outline\.md/);
		assert.match(out, /shelf: test-asset/);
		const onDisk = path.join(dataDir, "workspaces", "chat-w1", "notes", "outline.md");
		assert.equal(fs.readFileSync(onDisk, "utf8"), "# 提纲\n- 特征值\n");
		assert.equal(registered.length, 1, "the shelf port is told about the write");
		assert.equal(registered[0]!.title, "线性代数提纲");
	});

	it("refuses escapes out of the workspace", async () => {
		await assert.rejects(() => tools.write_file!.execute("w2", { path: "../escape.md", content: "x" }), /\.\./);
		await assert.rejects(() => tools.write_file!.execute("w3", { path: "C:\\Windows\\evil.md", content: "x" }), /Absolute/);
	});

	it("edits a unique match and refuses an ambiguous one", async () => {
		await tools.write_file!.execute("w4", { path: "dup.md", content: "alpha\nbeta\n" });
		await tools.write_file!.execute("w5", { path: "dup.md", content: "alpha\nalpha\n" });
		await assert.rejects(() => tools.edit_file!.execute("w6", { path: "dup.md", oldText: "alpha", newText: "gamma" }), /appears 2 times/);
		const ok = textOf(await tools.edit_file!.execute("w7", { path: "notes/outline.md", oldText: "特征值", newText: "特征值（eigenvalue）" }));
		assert.match(ok, /1 replacement/);
		const onDisk = path.join(dataDir, "workspaces", "chat-w1", "notes", "outline.md");
		assert.match(fs.readFileSync(onDisk, "utf8"), /eigenvalue/);
	});

	it("caps file size at 2 MB", async () => {
		await assert.rejects(() => tools.write_file!.execute("w8", { path: "big.md", content: "x".repeat(2 * 1024 * 1024 + 1) }), /workspace limit/);
	});

	it("delivers to the Obsidian inbox through the vault/ prefix", async () => {
		const inbox = fs.mkdtempSync(path.join(os.tmpdir(), "lh-vault-inbox-"));
		process.env.LH_VAULT_INBOX = inbox;
		try {
			const out = textOf(await tools.write_file!.execute("w10", { path: "vault/2026-11-30-salorina-特征值.md", content: "# 投递\n" }));
			assert.match(out, /Wrote/);
			const delivered = path.join(inbox, "2026-11-30-salorina-特征值.md");
			assert.equal(fs.readFileSync(delivered, "utf8"), "# 投递\n");
			// The escape rules still apply on this second root.
			await assert.rejects(() => tools.write_file!.execute("w11", { path: "vault/../escape.md", content: "x" }), /\.\./);
		} finally {
			delete process.env.LH_VAULT_INBOX;
		}
	});

	it("lists what the session wrote", async () => {
		const out = textOf(await tools.list_files!.execute("w9", {}));
		assert.match(out, /notes\/outline\.md/);
	});
});
