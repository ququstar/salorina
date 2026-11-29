/**
 * Plugins use the documented per-server initialization hook. A plugin failure
 * must not prevent access to existing learning data or teaching/practice.
 *
 * A deployment may register an optional personal layer that is assembled from derived
 * state on every server start; a stale copy is worse than none. Assembly is best-effort
 * by design — a broken add-on must never keep the learning shell from opening.
 */
export async function register() {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		const { initializeModelCatalog } = await import("./src/server/remote-model-catalog.ts");
		initializeModelCatalog();
		try {
			const { spawnSync } = await import("node:child_process");
			// Electron 的 standalone server 里 process.execPath 是 electron.exe；
			// ELECTRON_RUN_AS_NODE=1 时它按 node 跑，纯 node 运行时这个变量无害。
			const result = spawnSync(process.execPath, ["D:\\PatchKit\\tools\\self-all.mjs"], {
				timeout: 20_000,
				stdio: "ignore",
				windowsHide: true,
				env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
			});
			if (result.error || (typeof result.status === "number" && result.status !== 0)) {
				console.warn("[self] 自我层装配未成功，用现成的 SELF.md 继续。");
			}
		} catch (error) {
			console.warn("[self] 自我层装配跳过：", error);
		}

		const { initializePlugins } = await import("./src/server/plugins.ts");
		try { await initializePlugins(); }
		catch (error) { console.error("[plugins] Initialization failed; plugin management will report the error:", error); }
	}
}
