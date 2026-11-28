/**
 * Look preview — for whoever owns look.ts.
 *
 *   node scripts/build.mjs
 *   node scripts/preview.mjs          → prints a URL, open it
 *
 * Serves the built plugin and renders three surfaces with the CURRENT look, so
 * a palette change can be judged in one reload without installing the app.
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
const port = Number(process.env.PORT ?? 7788);

const SPECS = [
	{ label: "saddle · x² − y²", spec: { title: "鞍点", surface: { fn: "x^2 - y^2", x: [-2, 2], y: [-2, 2], resolution: 48 } } },
	{ label: "ripple · sin(3x)·cos(3y)", spec: { title: "波纹", surface: { fn: "sin(3*x)*cos(3*y)", x: [-2, 2], y: [-2, 2], resolution: 56 } } },
	{ label: "bowl · x² + y²", spec: { title: "碗", surface: { fn: "x^2 + y^2", x: [-1.5, 1.5], y: [-1.5, 1.5], resolution: 40 }, view: { from: [2.2, 0.9, 1.4] } } },
	{ label: "polar · sin(r)", spec: { title: "极坐标涟漪", surface: { fn: "sin(r) * 2", x: [-4, 4], y: [-4, 4], resolution: 64 } } },
];

const page = `<!doctype html>
<html><head><meta charset="utf-8"><title>surface3d · look preview</title>
<link rel="stylesheet" href="/styles.css">
<style>
	body { margin: 0; padding: 28px 32px 60px; background: #12141a; color: #e8eaf0;
		font-family: ui-sans-serif, system-ui, sans-serif; }
	body.light { background: #f7f8fa; color: #14161c; }
	h1 { font-size: 17px; margin: 0 0 4px; }
	p.hint { margin: 0 0 22px; font-size: 12.5px; opacity: .7; }
	.grid { display: grid; gap: 26px; grid-template-columns: repeat(auto-fit, minmax(430px, 1fr)); }
	.cell { border: 1px solid rgba(127,127,127,.25); border-radius: 12px; padding: 12px; }
	.cell h2 { font-size: 12px; margin: 0 0 8px; font-weight: 600; opacity: .85; }
	details { margin-top: 26px; font-size: 12px; }
	pre { white-space: pre-wrap; opacity: .85; }
</style></head>
<body>
<h1>surface3d · look preview</h1>
<p class="hint">Everything below is rendered by the plugin's own stage, using <code>src/look.ts</code> as it stands in <code>dist/main.js</code>.
Rebuild the plugin, then reload this page. Add <code>?theme=light</code> for the light theme.</p>
<div class="grid" id="grid"></div>
<details><summary>resolved StageLook</summary><pre id="look"></pre></details>
<script type="module">
	const params = new URLSearchParams(location.search);
	if (params.get("theme") === "light") document.body.classList.add("light");

	// The stage reads its theme from the page, so a preview can flip it the same way the app does.
	if (document.body.classList.contains("light")) document.documentElement.style.colorScheme = "light";

	let module_;
	try {
		module_ = await import("/main.js");
	} catch (error) {
		document.getElementById("grid").textContent = "module failed to load: " + error;
		throw error;
	}

	const specs = ${JSON.stringify(SPECS)};
	const grid = document.getElementById("grid");
	for (const entry of specs) {
		const cell = document.createElement("div");
		cell.className = "cell";
		const heading = document.createElement("h2");
		heading.textContent = entry.label;
		cell.append(heading);
		grid.append(cell);
		const parsed = module_.parseSurfaceSpec(JSON.stringify(entry.spec));
		if (!parsed.ok) {
			cell.insertAdjacentText("beforeend", " spec refused: " + parsed.error);
			continue;
		}
		const host = document.createElement("div");
		host.className = "lh-surface3d";
		cell.append(host);
		try {
			module_.renderSurface(host, parsed.spec);
		} catch (error) {
			cell.insertAdjacentText("beforeend", " render failed: " + error);
		}
	}
	const look = module_.stageLook;
	if (look) document.getElementById("look").textContent = JSON.stringify(look({ dark: !document.body.classList.contains("light"), token: (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || null }), null, 1);
</script>
</body></html>`;

const types = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png" };

http
	.createServer((request, response) => {
		const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
		if (url.pathname === "/" || url.pathname === "/index.html") {
			response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
			response.end(page);
			return;
		}
		const file = path.join(dist, path.normalize(url.pathname).replace(/^([/\\])+/, ""));
		if (!file.startsWith(dist)) {
			response.writeHead(403).end();
			return;
		}
		fs.readFile(file, (error, bytes) => {
			if (error) {
				response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found: " + url.pathname);
				return;
			}
			response.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
			response.end(bytes);
		});
	})
	.listen(port, "127.0.0.1", () => {
		console.log(`look preview → http://127.0.0.1:${port}/          (add ?theme=light)`);
		console.log(`serving ${dist}`);
	});
