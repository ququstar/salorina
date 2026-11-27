// Throwaway: confirm the bundled fonts are actually applied.
import { writeFileSync } from "node:fs";
import WebSocket from "ws";

const port = Number(process.env.CDP_PORT ?? 9456);
const base = process.env.BASE_URL ?? "http://localhost:3111";
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const t = list.find((x) => x.type === "page");
const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false });
await new Promise((r, j) => { ws.once("open", r); ws.once("error", j); });
let id = 0;
const p = new Map();
ws.on("message", (b) => {
  const m = JSON.parse(b.toString());
  if (m.id && p.has(m.id)) { p.get(m.id)(m); p.delete(m.id); }
});
const call = (method, params = {}) => new Promise((res) => { const n = ++id; p.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (e) => (await call("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true })).result?.result?.value;

await call("Page.enable");
await call("Emulation.setDeviceMetricsOverride", { width: 1500, height: 1000, deviceScaleFactor: 1, mobile: false });
await call("Page.navigate", { url: base + "/" });
await new Promise((r) => setTimeout(r, 7000));

const fonts = await ev(`(() => {
  const body = getComputedStyle(document.body);
  const h1 = document.querySelector("p, span, div");
  const faces = Array.from(document.fonts).map((f) => f.family + " " + f.weight + " " + f.status);
  const loaded = Array.from(document.fonts).filter((f) => f.status === "loaded").map((f) => f.family);
  return {
    uiVar: getComputedStyle(document.documentElement).getPropertyValue("--font-jetbrains").trim(),
    proseVar: getComputedStyle(document.documentElement).getPropertyValue("--font-sans3").trim(),
    loaded: Array.from(new Set(loaded)),
    fontCount: faces.length,
  };
})()`);
console.log(JSON.stringify(fonts, null, 1));

const s = await call("Page.captureScreenshot", { format: "png" });
writeFileSync("D:\\PatchKit\\tmp\\fonts_check.png", Buffer.from(s.result.data, "base64"));
console.log("saved");
ws.close();
