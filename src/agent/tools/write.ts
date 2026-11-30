/**
 * Learner-facing writes (2026-11-30): the teacher could read the learner's
 * files but never write anything back, so "改我这份材料" was impossible and
 * every produced artifact had to ride a chat message.
 *
 * Confinement is the whole design:
 * - Everything lands under data/workspaces/<chatId>/ — never the learner's
 *   own folders, never the app's data files.
 * - Paths are relative, `..` and absolute escapes are refused, symlinked
 *   parents are resolved before the boundary check.
 * - 2 MB per file; an existing file is backed up as `<name>.bak-<stamp>`
 *   before it is replaced (same discipline as the packer's edits).
 * - Every write is also registered on the shelf (asset), so the learner can
 *   open / save-as it from the right shelf without hunting a path.
 */
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as path from "node:path";
import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";
import { PATHS } from "../../../config.ts";
import type { AssetFormat } from "../../core/assets.ts";

const MAX_WRITE_BYTES = 2 * 1024 * 1024;
const MAX_LIST_ENTRIES = 200;

/** The learner's Obsidian inbox (2026-11-30). A path starting with "vault/"
 *  lands here instead of the session workspace, so "整理完直接进库" does not need
 *  a second mechanism. The vault stays a plain folder; only this inbox is a write
 *  target, and the agent never touches the learner's own notes. */
export function vaultInboxRoot(): string {
	return process.env.LH_VAULT_INBOX || "D:\\Notes\\_inbox";
}

export function workspaceRoot(chatId: string): string {
	return path.join(PATHS.data, "workspaces", chatId);
}

/** Resolve a tool-supplied relative path inside the chat workspace. */
function resolveWorkspacePath(chatId: string, requested: string): string {
	const raw = requested.trim().replace(/^[\\/]+/, "");
	const inVault = raw.startsWith("vault/") || raw.startsWith("vault\\");
	const root = inVault ? vaultInboxRoot() : workspaceRoot(chatId);
	const cleaned = inVault ? raw.slice(6).replace(/^[\\/]+/, "") : raw;
	if (!cleaned) throw new Error("A file path is required (relative to this session's workspace).");
	if (path.isAbsolute(cleaned)) throw new Error("Absolute paths are not allowed — use a path relative to the session workspace.");
	const parts = cleaned.split(/[\\/]+/);
	if (parts.some((part) => part === "..")) throw new Error("`..` is not allowed in a workspace path.");
	const target = path.resolve(root, cleaned);
	// Resolve symlinks on the existing prefix so a link cannot smuggle the write
	// outside the workspace.
	let probe = target;
	while (!fsSync.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
	let realPrefix = probe;
	try {
		realPrefix = fsSync.realpathSync(probe);
	} catch {
		/* keep probe */
	}
	const realRoot = (() => {
		try {
			return fsSync.realpathSync(root);
		} catch {
			return root;
		}
	})();
	const boundary = realPrefix === realRoot || realPrefix.startsWith(realRoot + path.sep) || target.startsWith(root + path.sep);
	if (!boundary) throw new Error("That path resolves outside the session workspace.");
	return target;
}

function formatBytes(bytes: number): string {
	return bytes >= 1024 ? `${(bytes / 1024).toFixed(1)}KB` : `${bytes}B`;
}

function assetFormatFor(file: string): AssetFormat {
	const ext = path.extname(file).toLowerCase();
	if (ext === ".svg") return "svg";
	if (ext === ".html" || ext === ".htm") return "html";
	if (ext === ".md" || ext === ".markdown") return "md";
	if (ext === ".png") return "png";
	if (ext === ".mermaid" || ext === ".mmd") return "mermaid";
	return "text";
}

const writeInput = Type.Object({
	path: Type.String({ description: "File path relative to this session's workspace, e.g. notes/outline.md" }),
	content: Type.String({ description: "Full file content to write (UTF-8, max 2 MB)" }),
	title: Type.Optional(Type.String({ description: "Shelf title for the artifact (defaults to the file name)" })),
});

const editInput = Type.Object({
	path: Type.String({ description: "Existing workspace file to edit" }),
	oldText: Type.String({ description: "Exact text to replace; must appear exactly once" }),
	newText: Type.String({ description: "Replacement text" }),
});

const listInput = Type.Object({});

export function createWriteTools(ctx: {
	chatId: string;
	courseId?: string;
	courseType?: string;
	/** The shelf port (composition root): registers a written file as an asset.
	 *  Absent = writes still work, the shelf just does not learn about them.
	 *  Injected rather than imported — the agent layer never imports the store. */
	register?: (file: string, title?: string) => string;
}): Record<string, AgentTool<any>> {
	const register = (file: string, title?: string) => {
		if (!ctx.register) return "shelf skipped (no port)";
		try {
			return ctx.register(file, title);
		} catch {
			return "shelf skipped";
		}
	};

	const writeFile: AgentTool<typeof writeInput> = {
		name: "write_file",
		label: "write_file",
		description: `Write a text file into this session's workspace (relative paths only, max ${formatBytes(MAX_WRITE_BYTES)}). An existing file is backed up first. The file also appears on the learner's shelf (right panel) so they can open or save it. Use this to produce/patch a document the learner can keep; never to touch their own folders. A path starting with \`vault/\` writes into the learner's Obsidian inbox (_inbox) instead — use that when the document should land in their notes library.`,
		parameters: writeInput,
		execute: serverExecute("write_file", writeInput, async ({ path: requested, content, title }) => {
			const bytes = Buffer.byteLength(content, "utf8");
			if (bytes > MAX_WRITE_BYTES) throw new Error(`Content is ${formatBytes(bytes)} — over the ${formatBytes(MAX_WRITE_BYTES)} workspace limit.`);
			const target = resolveWorkspacePath(ctx.chatId, requested);
			await fs.mkdir(path.dirname(target), { recursive: true });
			let backup = "";
			if (fsSync.existsSync(target)) {
				const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
				backup = `${target}.bak-${stamp}`;
				await fs.copyFile(target, backup);
			}
			await fs.writeFile(target, content, "utf8");
			const rel = path.relative(workspaceRoot(ctx.chatId), target).replace(/\\/g, "/");
			const shelf = register(target, title);
			return [
				`Wrote ${rel} (${formatBytes(bytes)}, ${content.split("\n").length} lines).`,
				backup ? `Previous version backed up.` : "",
				shelf,
			].filter(Boolean).join(" ");
		}),
	};

	const editFile: AgentTool<typeof editInput> = {
		name: "edit_file",
		label: "edit_file",
		description: `Replace one exact text range in a workspace file. oldText must occur exactly once (otherwise nothing changes and the tool reports candidates). Use this for surgical edits instead of rewriting the whole file.`,
		parameters: editInput,
		execute: serverExecute("edit_file", editInput, async ({ path: requested, oldText, newText }) => {
			const target = resolveWorkspacePath(ctx.chatId, requested);
			if (!fsSync.existsSync(target)) throw new Error(`No such workspace file: ${requested}`);
			const before = await fs.readFile(target, "utf8");
			const hits = before.split(oldText).length - 1;
			if (hits === 0) throw new Error("oldText was not found — nothing changed.");
			if (hits > 1) {
				const lines = before.split("\n");
				const candidates = lines
					.map((line, index) => (line.includes(oldText.split("\n")[0]!) ? `line ${index + 1}: ${line.trim().slice(0, 80)}` : ""))
					.filter(Boolean)
					.slice(0, 5);
				throw new Error(`oldText appears ${hits} times; make it unique. Candidates:\n${candidates.join("\n")}`);
			}
			const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
			await fs.copyFile(target, `${target}.bak-${stamp}`);
			await fs.writeFile(target, before.replace(oldText, newText), "utf8");
			const rel = path.relative(workspaceRoot(ctx.chatId), target).replace(/\\/g, "/");
			return `Edited ${rel} (1 replacement; previous version backed up).`;
		}),
	};

	const listFiles: AgentTool<typeof listInput> = {
		name: "list_files",
		label: "list_files",
		description: `List the files this session has written to its workspace (path, size, modified time). Read one with the read tool, or edit it with edit_file.`,
		parameters: listInput,
		execute: serverExecute("list_files", listInput, async () => {
			const root = workspaceRoot(ctx.chatId);
			if (!fsSync.existsSync(root)) return "Workspace is empty — nothing has been written in this session yet.";
			const rows: string[] = [];
			const walk = (dir: string, depth: number) => {
				for (const entry of fsSync.readdirSync(dir, { withFileTypes: true })) {
					if (rows.length >= MAX_LIST_ENTRIES) return;
					const full = path.join(dir, entry.name);
					if (entry.isDirectory()) {
						if (depth < 3) walk(full, depth + 1);
						continue;
					}
					const stat = fsSync.statSync(full);
					const rel = path.relative(root, full).replace(/\\/g, "/");
					rows.push(`${formatBytes(stat.size).padStart(8)}  ${stat.mtime.toISOString().slice(0, 16)}  ${rel}`);
				}
			};
			walk(root, 0);
			if (!rows.length) return "Workspace is empty.";
			const suffix = rows.length >= MAX_LIST_ENTRIES ? `\n[${MAX_LIST_ENTRIES} entries limit]` : "";
			return rows.join("\n") + suffix;
		}),
	};

	return { write_file: writeFile, edit_file: editFile, list_files: listFiles };
}
