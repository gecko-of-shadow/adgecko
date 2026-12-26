// Which pop-up tricks open a window? Maintainer tool, not in CI.
//   node scripts/block-bench-popups.mjs --chrome <Chrome for Testing> [--ext DIR] [--no-chrome-blocker]
// Pages of this file only, on reserved .example names that the test browser
// maps to this computer. No other page is opened; the extension gets its lists. Clicks are trusted clicks
// sent through DevTools. "want": ad = should not open, ok = a person wants it.
// The case with "listed" adds ads.example to a downloaded page rule of the
// extension first (after its first list download, up to 90 s), as a real ad
// host is in the lists.
import http from "node:http";
import path from "node:path";
import { openChrome } from "./lib/chrome-shot.mjs";
import { startGuard } from "./lib/bench-guard.mjs";
await startGuard();
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AD = (p) => `http://ads.example:${p}/ad`;
const page = (body) => `<!doctype html><meta charset=utf-8><title>t</title><style>body{margin:0;font:16px sans-serif}#c{position:absolute;left:0;top:0;width:600px;height:400px;background:#eee}</style><div id=c>${body}</div>`;
// click: where to click (centre of the box by default); null = no click.
const CASES = {
  "open-while-parsing": { want: "ad", click: null, html: (a) => page(`text<script>window.open(${a})</script>`) },
  "open-at-load": { want: "ad", click: null, html: (a) => page(`text<script>addEventListener('load',()=>window.open(${a}))</script>`) },
  "open-after-2s": { want: "ad", click: null, html: (a) => page(`text<script>setTimeout(()=>window.open(${a}),2000)</script>`) },
  "click-text-open": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',()=>window.open(${a}))</script>`) },
  "click-text-open-after-1s": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',()=>setTimeout(()=>window.open(${a}),1000))</script>`) },
  "click-text-link-element": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',(e)=>{if(e.isTrusted){const l=document.createElement('a');l.href=${a};l.target='_blank';document.body.append(l);l.click()}})</script>`) },
  "click-text-form": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',()=>{const f=document.createElement('form');f.action=${a};f.target='_blank';document.body.append(f);f.submit()})</script>`) },
  "click-invisible-link-layer": { want: "ad", html: (a) => page(`text<a id=l target=_blank style="position:fixed;inset:0;opacity:0;z-index:9">x</a><script>l.href=${a}</script>`) },
  "click-text-new-frame-open": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',()=>{const f=document.createElement('iframe');document.body.append(f);f.contentWindow.open(${a})})</script>`) },
  "click-link-second-window": { want: "ad", html: (a) => page(`<a id=l href="/next" target=_blank style="display:block;height:400px">link</a><script>document.addEventListener('click',()=>window.open(${a}))</script>`), allowed: 1 },
  "click-button-ad-window": { want: "ad", html: (a) => page(`<button style="width:600px;height:400px">Play</button><script>document.addEventListener('click',()=>window.open(${a}))</script>`), listed: true },
  "tab-under": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',()=>{window.open(location.origin+'/next');location.href=${a}})</script>`), allowed: 1, self: true },
  "redirect-no-click": { want: "ad", click: null, html: (a) => page(`text<script>setTimeout(()=>{location.href=${a}},1500)</script>`), self: true },
  "click-text-blank-window-first": { want: "ad", html: (a) => page(`text<script>document.addEventListener('click',()=>{const w=window.open('about:blank');setTimeout(()=>{w.location=${a}},300)})</script>`) },
  "click-layer-with-handler": { want: "ad", html: (a) => page(`text<a id=l target=_blank style="position:fixed;inset:0;opacity:0;z-index:9">x</a><script>l.href=${a};l.addEventListener('click',()=>window.open(l.href))</script>`) },
  "wanted-blank-window-first": { want: "ok", html: () => page(`<button style="width:600px;height:400px" onclick="const w=window.open('about:blank');setTimeout(()=>{w.location='http://shop.example:PORT/x'},300)">Shop</button>`) },
  "wanted-print-window": { want: "ok", html: () => page(`text<script>document.addEventListener('click',()=>{const w=window.open('');w.document.write('receipt')})</script>`) },
  "wanted-card": { want: "ok", html: () => page(`<div style="width:600px;height:400px;cursor:pointer">card</div><script>document.querySelector('div div').addEventListener('click',()=>{const l=document.createElement('a');l.href='http://shop.example:PORT/x';l.target='_blank';l.click()})</script>`) },
  "wanted-dummy-link": { want: "ok", html: () => page(`<a href="#" target=_blank style="display:block;height:400px" onclick="window.open('http://shop.example:PORT/x')">pay</a>`), url: "shop.example" },
  "wanted-stand-in-link": { want: "ok", html: () => page(`<a href="http://shop.example:PORT/x" target=_blank style="display:block;height:400px" onclick="const l=document.createElement('a');l.href='http://go.example:PORT/x';l.target='_blank';l.click();return false">shop</a>`), url: "go.example" },
  "wanted-coupon": { want: "ok", html: () => page(`<button style="width:600px;height:400px" onclick="window.open('/next');location.href='http://shop.example:PORT/x'">Code</button>`), self: "shop.example" },
  "wanted-made-link": { want: "ok", html: () => page(`<button style="width:600px;height:400px">Shop</button><script>document.querySelector('button').addEventListener('click',()=>{const l=document.createElement('a');l.href='http://shop.example:PORT/x';l.target='_blank';l.click()})</script>`) },
  "wanted-form": { want: "ok", html: () => page(`<form action="http://shop.example:PORT/x" target=_blank><button style="width:600px;height:400px">Pay</button></form>`) },
  "wanted-tracked-link": { want: "ok", html: () => page(`<a href="http://shop.example:PORT/x" target=_blank style="display:block;height:400px">shop</a><script>document.addEventListener('click',(e)=>{e.preventDefault();window.open('http://count.example:PORT/to')})</script>`) },
  "wanted-link": { want: "ok", html: (a) => page(`<a href="http://shop.example:PORT/x" target=_blank style="display:block;height:400px">shop</a>`) },
  "wanted-button": { want: "ok", html: () => page(`<button style="width:600px;height:400px" onclick="window.open('http://shop.example:PORT/x')">Shop</button>`) },
};
const server = http.createServer((q, s) => {
  s.setHeader("content-type", "text/html");
  const m = /^\/case\/([a-z0-9-]+)/.exec(q.url); const port = server.address().port;
  if (m && CASES[m[1]]) s.end(CASES[m[1]].html(JSON.stringify(AD(port))).replaceAll("PORT", port)); else s.end("<!doctype html><title>x</title>other page");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const ext = arg("--ext") && path.resolve(arg("--ext"));
const args = ["--host-resolver-rules=MAP *.example 127.0.0.1" + (ext ? "" : ", MAP * ~NOTFOUND, EXCLUDE 127.0.0.1")];
if (process.argv.includes("--no-chrome-blocker")) args.push("--disable-popup-blocking");
if (ext) args.push("--disable-extensions-except=" + ext, "--load-extension=" + ext);
const b = await openChrome(arg("--chrome") || process.env.CHROME_PATH, args, { profilePrefix: "adgecko-bench-" });
const send = (m, p, s) => Promise.race([b.send(m, p, s), sleep(8000).then(() => { throw new Error("timeout " + m); })]);
const pages = async () => (await send("Target.getTargets")).targetInfos.filter((t) => t.type === "page");
if (ext) await sleep(9000);
let bad = 0;
async function listAdHost() {
  for (let i = 0; i < 45; i++) {
    const t = (await send("Target.getTargets")).targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith("/src/general-background.js"));
    if (t) {
      const { sessionId } = await send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
      const { result } = await send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
        const r = (await chrome.declarativeNetRequest.getDynamicRules()).find((x) => x.action.type === "block" && (x.condition.resourceTypes || []).join() === "main_frame" && x.condition.requestDomains);
        if (!r) return false;
        r.condition.requestDomains.push("ads.example");
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [r.id], addRules: [r] });
        return true;
      })()` }, sessionId);
      await send("Target.detachFromTarget", { sessionId }).catch(() => {});
      if (result.value) return true;
    }
    await sleep(2000);
  }
  return false;
}
// The listed case last: from then on the browser stops each page of ads.example.
for (const [name, c] of Object.entries(CASES).sort((a, b) => !!a[1].listed - !!b[1].listed)) {
  if (c.listed && ext) console.log(`ads.example is in the lists: ${await listAdHost()}`);
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const before = new Set((await pages()).map((t) => t.targetId));
  await send("Page.enable", {}, sessionId);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId).catch(() => {});
  await send("Page.navigate", { url: `http://site.example:${port}/case/${name}` }, sessionId);
  await sleep(1200);
  if (c.click !== null) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: 300, y: 200, button: "left", clickCount: 1 }, sessionId);
  await sleep(c.click === null ? 1800 : 1900);
  const now = await pages();
  const opened = now.filter((t) => !before.has(t.targetId));
  const self = now.find((t) => t.targetId === targetId);
  const adOpen = opened.filter((t) => t.url.includes("ads.example")).length + (c.self && self && self.url.includes("ads.example") ? 1 : 0);
  const got = c.want === "ad" ? (adOpen ? "OPENED" : "stopped") : (opened.length && !(typeof c.self === "string" && !(self && self.url.includes(c.self))) ? "opened" : "BLOCKED");
  // "allowed": the window that the click itself opens must still come.
  const lost = (c.allowed && !opened.some((t) => t.url.includes("site.example"))) || (c.url && !opened.some((t) => t.url.includes(c.url)));
  if (got === "OPENED" || got === "BLOCKED" || lost) bad++;
  console.log(`${name.padEnd(28)} want=${c.want} ${got}  windows=${opened.length}${lost ? "  THE WANTED WINDOW IS MISSING" : ""}`);
  for (const t of opened) await send("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
  await send("Target.closeTarget", { targetId }).catch(() => {});
}
console.log(`RESULT ${bad} of ${Object.keys(CASES).length} not as wanted`);
const end = await b.closeClean(); if (!end.removed) console.error("WARNING: profile not removed"); server.close(); process.exit(0);
