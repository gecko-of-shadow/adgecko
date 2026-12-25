// What does the extension cost on ordinary pages, and while its icon breathes?
// Maintainer tool, not in CI.
//   node scripts/speed-check.mjs pages  --chrome <Chrome for Testing> --ext name=DIR [--ext name=DIR ...] [--rounds 4] [--loads 12]
//   node scripts/speed-check.mjs breath --chrome <Chrome for Testing> --ext name=DIR [--full]
//   node scripts/speed-check.mjs rest   --chrome <Chrome for Testing> --ext name=DIR [--ext name=DIR ...] [--rounds 3]
// pages:  each version in turn (and "none", no extension), several rounds, so that a
//         busy minute of the PC hits them all. Local pages only.
// breath: a visible window of Chrome off the screen (a headless one draws no
//         toolbar). Processor time of all its processes: at rest, while the icon
//         breathes, after the menu was opened; and when the worker sleeps again.
//         --full waits for the end of the 5 minutes.
// rest:   memory and processor time after a minute and a half with one page open.
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { openChrome } from "./lib/chrome-shot.mjs";
import { startGuard } from "./lib/bench-guard.mjs";
await startGuard();
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chromePath = arg("--chrome") || process.env.CHROME_PATH;
const exts = process.argv.flatMap((a, i) => (process.argv[i - 1] === "--ext" ? [[a.split("=")[0], path.resolve(a.slice(a.indexOf("=") + 1))]] : []));
const mid = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const show = (list) => `${mid(list).toFixed(1)} (${Math.min(...list).toFixed(1)}-${Math.max(...list).toFixed(1)})`;

const at = {}; // path -> when the server got it
const server = http.createServer((q, s) => {
  at[q.url] = performance.now();
  if (q.url.startsWith("/s")) { s.setHeader("content-type", "text/javascript"); return s.end("for(let i=0,x=0;i<2e4;i++)x+=i;document.addEventListener('scroll',()=>{});"); }
  s.setHeader("content-type", "text/html");
  if (q.url.startsWith("/frame")) return s.end("<!doctype html><p>frame");
  if (!q.url.startsWith("/page")) return s.end("<!doctype html><title>x</title>");
  // Like an ordinary news page: 40 scripts, 6 frames, 1500 elements, 200 links.
  s.end(`<!doctype html><meta charset=utf-8><title>p</title><a id=link href="/next?${q.url}" style="position:fixed;left:0;top:0;width:300px;height:200px;background:#eee">link</a><button id=b style="position:fixed;left:0;top:250px;width:300px;height:200px">b</button>
${Array.from({ length: 40 }, (_, i) => `<script src="/s${i}.js"></script>`).join("")}${Array.from({ length: 200 }, (_, i) => `<div class="card c${i}"><h3><a href="/a${i}">t${i}</a></h3><p>text<span>x</span><i>y</i></p><img alt="" width=1 height=1></div>`).join("")}${Array.from({ length: 6 }, (_, i) => `<iframe src="/frame${i}" width=50 height=20></iframe>`).join("")}
<script>window.lag=[];b.addEventListener('click',(e)=>{lag.push(performance.now()-e.timeStamp)});window.go=(u)=>{b.onclick=()=>{b.onclick=null;window.open(u)}};window.trick=(u)=>{link.onclick=(e)=>{e.preventDefault();window.open(u);history.pushState({},'',link.href)}}</script>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const site = (host, p) => `http://${host}.example:${port}${p}`;

async function start(ext, opts = {}, more = []) {
  const args = ["--host-resolver-rules=MAP *.example 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", ...more];
  if (ext) args.push("--disable-extensions-except=" + ext, "--load-extension=" + ext);
  const b = await openChrome(chromePath, args, { profilePrefix: "adgecko-bench-", ...opts });
  const send = (m, p, s) => Promise.race([b.send(m, p, s), sleep(20000).then(() => { throw new Error("timeout " + m); })]);
  const attach = async (targetId) => (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  const evalIn = async (s, expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s)).result.value;
  const mouse = async (s, y) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: 100, y, button: "left", clickCount: 1 }, s); };
  // Processor time in seconds and private memory in MB, all processes of this browser.
  const cost = async () => {
    const { processInfo } = await send("SystemInfo.getProcessInfo");
    const cpu = processInfo.reduce((n, p) => n + p.cpuTime, 0);
    const mb = execFileSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${processInfo.map((p) => p.id).join(",")} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB`]).toString();
    return { cpu, mb: Number(mb.trim().replace(",", ".")) };
  };
  return { b, send, attach, evalIn, mouse, cost };
}

if (process.argv[2] === "pages") {
  const all = [["none", null], ...exts];
  const res = Object.fromEntries(all.map(([n]) => [n, { load: [], script: [], heap: [], lag: [], link: [], open: [], mb: [] }]));
  let n = 0;
  for (let round = 0; round < Number(arg("--rounds", "4")); round++) {
    for (const [name, ext] of round % 2 ? [...all].reverse() : all) {
      const r = res[name];
      const c = await start(ext);
      await sleep(12000); // the first start reads its lists
      const { targetId } = await c.send("Target.createTarget", { url: "about:blank" });
      const s = await c.attach(targetId);
      await c.send("Page.enable", {}, s);
      await c.send("Performance.enable", {}, s);
      for (let i = 0; i < Number(arg("--loads", "12")) + 3; i++) {
        const id = ++n;
        await c.send("Page.navigate", { url: site("news", "/page" + id) }, s);
        await sleep(900);
        const load = await c.evalIn(s, "(()=>{const t=performance.getEntriesByType('navigation')[0];return t.loadEventEnd-t.startTime})()");
        const m = Object.fromEntries((await c.send("Performance.getMetrics", {}, s)).metrics.map((x) => [x.name, x.value]));
        await c.mouse(s, 350);
        await c.mouse(s, 350);
        const lag = await c.evalIn(s, "lag");
        await c.evalIn(s, `go(${JSON.stringify(site("shop", "/w" + id))})`);
        let t = performance.now();
        await c.mouse(s, 350);
        await sleep(350);
        const open = at["/w" + id] - t;
        for (const x of (await c.send("Target.getTargets")).targetInfos) if (x.type === "page" && x.url.includes("/w" + id)) await c.send("Target.closeTarget", { targetId: x.targetId });
        await sleep(150);
        t = performance.now();
        await c.mouse(s, 100);
        await sleep(350);
        const link = at["/next?/page" + id] - t;
        if (i < 3) continue; // warm-up
        r.load.push(load); r.script.push(m.ScriptDuration * 1000); r.heap.push(m.JSHeapUsedSize / 1e6); r.lag.push(...lag);
        if (open > 0) r.open.push(open);
        if (link > 0) r.link.push(link);
      }
      r.mb.push((await c.cost()).mb);
      await c.b.closeClean();
    }
  }
  console.log("middle value (lowest-highest)");
  for (const [name] of all) {
    const r = res[name];
    console.log(`${name.padEnd(8)} load ms ${show(r.load)} | script ms ${show(r.script)} | page heap MB ${show(r.heap)} | click handler ms ${show(r.lag)} | click to window ms ${show(r.open)} n=${r.open.length} | click to link ms ${show(r.link)} n=${r.link.length} | browser MB ${show(r.mb)} | loads ${r.load.length}`);
  }
} else if (process.argv[2] === "rest") {
  const all = [["none", null], ...exts];
  const res = Object.fromEntries(all.map(([n]) => [n, { mb: [], cpu: [] }]));
  for (let round = 0; round < Number(arg("--rounds", "3")); round++) {
    for (const [name, ext] of round % 2 ? [...all].reverse() : all) {
      const c = await start(ext);
      await c.send("Target.createTarget", { url: site("news", "/page1") });
      await sleep(90000);
      const a = await c.cost();
      await sleep(15000);
      const z = await c.cost();
      res[name].mb.push(z.mb);
      res[name].cpu.push((100 * (z.cpu - a.cpu)) / 15);
      await c.b.closeClean();
    }
  }
  for (const [name] of all) console.log(`${name.padEnd(8)} browser MB ${show(res[name].mb)} | processor % of one core ${show(res[name].cpu)}`);
} else {
  for (const [name, ext] of exts) {
    const c = await start(ext, { headless: false }, ["--window-position=-3000,-3000", "--window-size=900,700", "--disable-features=CalculateNativeWinOcclusion", "--force-prefers-no-reduced-motion"]);
    await sleep(45000); // lists read, worker asleep
    const workerUp = async () => (await c.send("Target.getTargets")).targetInfos.some((t) => t.type === "service_worker" && t.url.endsWith("/src/general-background.js"));
    const { targetId } = await c.send("Target.createTarget", { url: site("news", "/page1") });
    const s = await c.attach(targetId);
    await sleep(35000);
    const span = async (label, secs) => {
      const a = await c.cost();
      const t = performance.now();
      await sleep(secs * 1000);
      const z = await c.cost();
      const real = (performance.now() - t) / 1000;
      console.log(`${name}: ${label.padEnd(24)} processor ${(100 * (z.cpu - a.cpu) / real).toFixed(2)} % of one core, memory ${z.mb.toFixed(0)} MB, worker ${await workerUp() ? "runs" : "sleeps"}`);
    };
    for (let i = 0; i < 3; i++) await span("at rest", 20);
    await c.evalIn(s, `trick(${JSON.stringify(site("ads", "/ad"))})`);
    await c.mouse(s, 100);
    const t0 = Date.now();
    await sleep(3000);
    console.log("  windows open: " + (await c.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page").length + ", page " + await c.evalIn(s, "document.visibilityState+' '+matchMedia('(prefers-reduced-motion: reduce)').matches"));
    for (let i = 0; i < 3; i++) await span("while it breathes", 20);
    if (process.argv.includes("--full")) await sleep(5 * 60000 + 1000 - (Date.now() - t0));
    else {
      const w = (await c.send("Target.getTargets")).targetInfos.find((t) => t.type === "service_worker" && t.url.endsWith("/src/general-background.js"));
      const sw = await c.attach(w.targetId);
      await c.evalIn(sw, "chrome.tabs.query({active:true}).then((t)=>new Promise((r)=>{takeTabSignal(t[0].id).then(r)})).then(()=>1)");
      await c.send("Target.detachFromTarget", { sessionId: sw });
    }
    const t1 = Date.now();
    while (await workerUp() && Date.now() - t1 < 120000) await sleep(1000);
    console.log(`${name}: the worker sleeps ${((Date.now() - t1) / 1000).toFixed(0)} s after the ${process.argv.includes("--full") ? "5 minutes" : "menu was opened"}: ${!(await workerUp())}`);
    for (let i = 0; i < 3; i++) await span("afterwards", 20);
    await c.b.closeClean();
  }
}
server.close();
process.exit(0);
