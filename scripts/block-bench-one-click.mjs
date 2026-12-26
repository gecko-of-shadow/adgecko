// One click, one destination: does a click on a link open an ad window too?
// Maintainer tool, not in CI.
//   node scripts/block-bench-one-click.mjs --chrome <Chrome for Testing> [--ext DIR]
// Pages of this file only, on reserved .example names that the test browser
// maps to this computer. No other address is opened. Clicks are trusted clicks
// sent through DevTools, with the button down for 80 ms.
//   want "ad": the link must open and the ad must not. "ok": `keeps` must open.
import http from "node:http";
import path from "node:path";
import { openChrome } from "./lib/chrome-shot.mjs";
import { startGuard } from "./lib/bench-guard.mjs";
await startGuard();
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = (link, script) => `<!doctype html><meta charset=utf-8><title>t</title><style>body{margin:0;font:16px sans-serif}a,button,div{display:block;width:600px;height:400px;background:#eee}</style>${link}<script>const AD='http://ads.example:PORT/ad',SHOP='http://shop.example:PORT/shop',on=(t,f)=>document.addEventListener(t,f,true),made=(u)=>{const a=document.createElement('a');a.href=u;a.target='_blank';document.body.append(a);return a};${script}</script>`;
const LINK = `<a id=l href="/next">link</a>`;
const PART = "position:absolute;left:300px;top:0;width:300px;height:400px;border:0";
const BLANK = `<a id=l href="/next" target=_blank>link</a>`;
const ad = (script, more) => ({ want: "ad", html: page(LINK, script), ...more });
const ok = (keeps, html, script, more) => ({ want: "ok", keeps, html: page(html, script), ...more });
const CASES = {
  // the ten tricks of the pop-under research
  "window at pointerdown": ad(`on('pointerdown',()=>window.open(AD))`),
  "window at mousedown": ad(`on('mousedown',()=>window.open(AD))`),
  "window at mouseup": ad(`on('mouseup',()=>window.open(AD))`),
  "window at click": ad(`on('click',()=>window.open(AD))`),
  "about:blank first": ad(`on('click',()=>{const w=window.open('about:blank');w.location=AD})`),
  "made link": ad(`on('click',(e)=>{if(e.isTrusted)made(AD).click()})`),
  "made form": ad(`on('click',()=>{const f=document.createElement('form');f.action=AD;f.target='_blank';document.body.append(f);f.submit()})`),
  "address swapped at mousedown": ad(`l.addEventListener('mousedown',()=>{l.href=AD;l.target='_blank'})`),
  "invisible link over it": ad(`const o=made(AD);o.style='position:fixed;inset:0;width:auto;height:auto;opacity:0;z-index:9'`, { noLink: true }),
  "link in a new tab, ad in the old one": ad(`on('click',(e)=>{e.preventDefault();window.open(l.href);location.href=AD})`),
  // more ways
  "about:blank first, at mousedown": ad(`on('mousedown',()=>{const w=window.open('about:blank');w.location=AD})`),
  "about:blank first, ad 200 ms later": ad(`on('click',()=>{const w=window.open('about:blank');setTimeout(()=>{w.location=AD},200)})`),
  "window without a handle (noopener)": ad(`on('click',()=>window.open(AD,'_blank','noopener'))`),
  "small window with a size": ad(`on('click',()=>window.open(AD,'x','width=300,height=300'))`),
  "made link at mousedown": ad(`on('mousedown',()=>made(AD).click())`),
  "made link by a script event": ad(`on('click',(e)=>{if(e.isTrusted)made(AD).dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))})`),
  "window of an empty helper frame": ad(`const f=document.createElement('iframe');f.style='width:1px;height:1px';document.body.append(f);on('click',()=>f.contentWindow.open(AD))`),
  "made link in an empty helper frame": ad(`const f=document.createElement('iframe');f.style='width:1px;height:1px';document.body.append(f);on('click',()=>{const a=f.contentDocument.createElement('a');a.href=AD;a.target='_blank';f.contentDocument.body.append(a);a.click()})`),
  "one-page site, window at click": ad(`on('click',(e)=>{e.preventDefault();window.open(AD);setTimeout(()=>history.pushState({},'','/next'),50)})`),
  "one-page site, made link": ad(`on('click',(e)=>{if(e.isTrusted){e.preventDefault();made(AD).click();setTimeout(()=>history.pushState({},'','/next'),50)}})`),
  "link to another site": { want: "ad", html: page(`<a href="http://shop.example:PORT/next">link</a>`, `on('click',()=>window.open(AD))`) },
  "link with a new window": { want: "ad", html: page(BLANK, `on('click',()=>window.open(AD))`) },
  "Ctrl+click": ad(`on('click',()=>window.open(AD))`, { modifiers: 2 }),
  "Ctrl+click, link with a new window": { want: "ad", html: page(BLANK, `on('mousedown',()=>window.open(AD))`), modifiers: 2 },
  "middle click": ad(`on('mousedown',()=>window.open(AD));on('auxclick',()=>window.open(AD))`, { button: "middle" }),
  // the ad network Clickadu, by the mark in the address: from a button, so only the mark counts
  "marked address from a button": { want: "ad", noLink: true, html: page(`<button>x</button>`, `on('click',()=>window.open(AD+'?clickid_clickadu=1'))`) },
  "marked address after a redirect": { want: "ad", noLink: true, html: page(`<button>x</button>`, `on('click',()=>window.open('http://go.example:PORT/go'))`) },
  "marked address after a redirect, no handle": { want: "ad", noLink: true, html: page(`<button>x</button>`, `on('click',()=>window.open('http://go.example:PORT/go','_blank','noopener'))`) },
  "marked address after about:blank and a redirect": { want: "ad", noLink: true, html: page(`<button>x</button>`, `on('click',()=>{const w=window.open('about:blank');setTimeout(()=>{w.location='http://go.example:PORT/go'},300)})`) },
  // what a person wants
  "WANTED link to a marked address": ok("/ad", `<a href="http://ads.example:PORT/ad?clickid_clickadu=1" target=_blank>link</a>`, ``),
  "WANTED search for the word": ok("/shop", `<button>x</button>`, `on('click',()=>window.open(SHOP+'?q=clickadu'))`),
  "WANTED link": ok("/next", LINK, ``),
  "WANTED link with a new window": ok("/next", BLANK, ``),
  "WANTED Ctrl+click": ok("/next", LINK, ``, { modifiers: 2 }),
  "WANTED middle click": ok("/next", LINK, ``, { button: "middle" }),
  "WANTED Ctrl+click, link with a new window": ok("/next", BLANK, ``, { modifiers: 2 }),
  "WANTED fallback link, window, return false": ok("/shop", LINK, `l.onclick=()=>{window.open(SHOP);return false}`),
  "WANTED fallback link, stopped late": ok("/shop", LINK, `l.onclick=()=>{window.open(SHOP)};document.addEventListener('click',(e)=>e.preventDefault())`),
  "WANTED fallback link, made link": ok("/shop", LINK, `l.onclick=(e)=>{if(e.isTrusted){e.preventDefault();made(SHOP).click()}}`),
  "WANTED fallback link, window at mousedown": ok("/shop", LINK, `l.onmousedown=()=>{window.open(SHOP)};l.onclick=()=>false`),
  "WANTED fallback link, empty window first": ok("/shop", LINK, `l.onclick=()=>{const w=window.open('about:blank');setTimeout(()=>{w.location=SHOP},300);return false}`),
  "WANTED /out link that goes to a shop": ok("/shop", `<a href="/out">link</a>`, ``),
  "WANTED /out link that goes to a shop, new window": ok("/shop", `<a href="/out" target=_blank>link</a>`, ``),
  "WANTED counting address at mousedown": ok("/shop", `<a id=l href="http://shop.example:PORT/shop">link</a>`, `l.onmousedown=()=>{l.href='http://count.example:PORT/out'}`),
  "WANTED same shop twice": ok("/shop", `<a id=l href="http://shop.example:PORT/shop">link</a>`, `l.onclick=()=>{window.open(SHOP)}`),
  "WANTED button": ok("/shop", `<button>shop</button>`, `on('click',()=>window.open(SHOP))`),
  "WANTED button, empty window first": ok("/shop", `<button>shop</button>`, `on('click',()=>{const w=window.open('about:blank');setTimeout(()=>{w.location=SHOP},300)})`),
  "WANTED button, empty window first, and an ad with a size": ok("/shop", `<button>shop</button>`, `on('click',()=>{const w=window.open('about:blank');const x=window.open('about:blank','x','width=300,height=300');setTimeout(()=>{w.location=SHOP;if(x)x.location=AD},300)})`),
  // windows that open empty and were closed in 0.3.35 when the bank showed up in them
  "WANTED empty window, asked for twice by its name": ok("/shop", `<button>pay</button>`, `on('click',()=>{window.open('','pay');setTimeout(()=>{const w=window.open('','pay');w.location=SHOP},400)})`),
  "WANTED empty window for a pay button in a frame": ok("/shop", `<div style="width:300px">text</div><iframe src="http://pay.example:PORT/part/pay" style="${PART}"></iframe>`, `addEventListener('message',(e)=>{if(e.data==='pay'){const w=window.open('');setTimeout(()=>{w.location=SHOP},300)}})`, { clicks: [[150, 900], [450, 80]] }),
  "WANTED empty window of a frame, pop-ups allowed here": ok("/shop", `<iframe src="http://pay.example:PORT/part/open" style="${PART}"></iframe>`, ``, { clicks: [[450, 80]], allow: true }),
  "WANTED empty window of a sandboxed frame beside another": ok("/shop", `<iframe sandbox="allow-scripts allow-popups" src="http://pay.example:PORT/part/open-button" style="${PART}"></iframe><iframe sandbox="allow-scripts allow-popups" src="http://player.example:PORT/part/asks" style="${PART};left:0"></iframe>`, ``, { clicks: [[450, 80]] }),
  "WANTED link into a named window that a script opens with a size": ok("/shop", `<a id=l href="http://shop.example:PORT/shop" target=pay>pay</a>`, `l.onclick=()=>{window.open('','pay','width=500,height=500')}`),
  "WANTED empty window, after a frame of the page by its name": ok("/shop", `<button>pay</button><iframe name=part></iframe>`, `on('click',()=>{window.open('','part');const w=window.open('');setTimeout(()=>{w.location=SHOP},300)})`),
  "WANTED named window, and the link gets its target after it": ok("/shop", `<a id=l href="http://shop.example:PORT/shop">pay</a>`, `l.onclick=function(){window.open('','pay','width=500,height=500');this.target='pay'}`),
  "WANTED named window, and the link gets its target before it": ok("/shop", `<a id=l href="http://shop.example:PORT/shop">pay</a>`, `l.onclick=function(){this.target='pay';window.open('about:blank','pay','width=500,height=500')}`),
  "WANTED link into a window with the name _new": ok("/shop", `<a id=l href="http://shop.example:PORT/shop" target=_new>pay</a>`, `l.onclick=()=>{window.open('','_new','width=500,height=500')}`),
  "WANTED form that is sent and taken out of the page": ok("/shop", LINK, `l.onclick=()=>{const f=document.createElement('form');f.action=SHOP;f.target='_blank';f.innerHTML='<input name=a value=1>';document.body.append(f);f.submit();f.remove();return false}`),
  "WANTED menu item, made link": ok("/shop", `<div role=menuitem style="cursor:default">open</div>`, `on('click',(e)=>{if(e.isTrusted)made(SHOP).click()})`),
  "WANTED menu item, empty window first": ok("/shop", `<div role=option style="cursor:default">open</div>`, `on('click',()=>{const w=window.open('');setTimeout(()=>{w.location=SHOP},300)})`),
  "WANTED receipt of text only beside a link": ok("receipt", LINK, `l.onclick=()=>{const w=window.open('','receipt');w.document.write('receipt 123');w.document.title='receipt'}`),
  "WANTED button, form": ok("/shop", `<form action="http://shop.example:PORT/shop" target=_blank><button>pay</button></form>`, ``),
  "WANTED dummy link": ok("/shop", `<a href="#">pay</a>`, `on('click',()=>window.open(SHOP))`),
  "WANTED receipt beside a link": ok("receipt", LINK, `l.onclick=()=>{const w=window.open('','receipt');w.document.write('<title>receipt</title><p>receipt</p>')}`),
  "WANTED coupon: new tab, and the page goes to the shop": ok("/shop", BLANK, `l.onclick=()=>{setTimeout(()=>{location.href=SHOP},50)}`),
  // a click on plain text, where nothing but the worker looks at the empty window
  "plain text, empty window and ad at once": { want: "ad", noLink: true, html: page(`<div>x</div>`, `on('click',()=>{const w=window.open('about:blank');w.location=AD})`) },
  "a window that says Loading before the ad comes": ad(`l.addEventListener('click',(e)=>{e.preventDefault();const w=window.open('');w.document.write('Loading...');history.pushState({},'',l.href);setTimeout(()=>{w.location=AD},300)})`),
  "plain text, empty window written with a space": { want: "ad", noLink: true, html: page(`<div>x</div>`, `on('click',()=>{const w=window.open(' about:blank');setTimeout(()=>{w.location=AD},300)})`) },
  "plain text, empty window twice": { want: "ad", noLink: true, html: page(`<div>x</div>`, `on('click',()=>{const w=window.open('about:blank');w.location.replace('about:blank');setTimeout(()=>{w.location=AD},300)})`) },
  // "_blank" is no name: each time a new window, never the link's own. At mousedown the
  // ad is closed, but Chrome's one window of the click is used up, so the link's new tab
  // does not come (0.3.35 the same; TODO.md): only the ad counts there.
  ...Object.fromEntries(["mousedown", "click"].flatMap((type) => ["", "about:blank"].map((a) => [`new-tab link, empty window "${a}" with the name _blank, at ${type}`, { want: "ad", html: page(BLANK, `on('${type}',()=>{const w=window.open('${a}','_blank');w.location=AD})`), noLink: type === "mousedown" }]))),
  // known: the ad's page does not know that a script opened it
  "KNOWN plain text, empty window without a way back": { want: "either", keeps: "-", html: page(`<div>x</div>`, `on('click',()=>{const w=window.open('about:blank');w.opener=null;setTimeout(()=>{w.location=AD},300)})`) },
  // known: Chrome gives the click one window, and the page still holds it
  "KNOWN new-tab link, about:blank first, ad 200 ms later": { want: "either", keeps: "/next", html: page(BLANK, `on('click',()=>{const w=window.open('about:blank');setTimeout(()=>{w.location=AD},200)})`) },
  // known: the link opens too, so this is a second destination
  "KNOWN shop window beside a link that also opens": { want: "either", keeps: "/shop", html: page(LINK, `l.onclick=()=>{window.open(SHOP)}`) },
};
let hits = 0;
const server = http.createServer((q, s) => {
  const port = server.address().port;
  if (q.url.startsWith("/ad")) hits++;
  if (q.url.startsWith("/out")) { s.writeHead(302, { location: `http://shop.example:${port}/shop` }); return s.end(); }
  if (q.url.startsWith("/go")) { s.writeHead(302, { location: `http://ads.example:${port}/ad?utm_campaign=x_clickadu_1` }); return s.end(); }
  s.setHeader("content-type", "text/html");
  // Frames of another site: "Pay" that tells the page, an own empty window after a
  // click on plain text or on a button, and one that names its own frame all the time.
  const shop = `const w=window.open('about:blank');setTimeout(()=>{w.location='http://shop.example:${port}/shop'},300)`;
  const part = {
    pay: `<button onclick="parent.postMessage('pay','*')">pay</button>`, open: `<div>text</div><script>onclick=()=>{${shop}}</script>`,
    "open-button": `<button>pay</button><script>document.querySelector('button').onclick=()=>{${shop}}</script>`,
    asks: `<iframe name=f></iframe><script>setInterval(()=>window.open('','f'),250)</script>`,
  }[(/^\/part\/([a-z-]+)/.exec(q.url) || [])[1]];
  if (part) return s.end(`<!doctype html><style>body{margin:0}button,div{display:block;width:300px;height:400px}</style>${part}`);
  const m = /^\/case\/(\d+)/.exec(q.url);
  s.end(m ? Object.values(CASES)[+m[1]].html.replaceAll("PORT", port) : "<!doctype html><title>x</title>other page");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const ext = arg("--ext") && path.resolve(arg("--ext"));
const args = ["--host-resolver-rules=MAP *.example 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"];
if (process.argv.includes("--no-chrome-blocker")) args.push("--disable-popup-blocking");
if (ext) args.push("--disable-extensions-except=" + ext, "--load-extension=" + ext);
const b = await openChrome(arg("--chrome") || process.env.CHROME_PATH, args, { profilePrefix: "adgecko-bench-" });
const send = (m, p, s) => Promise.race([b.send(m, p, s), sleep(8000).then(() => { throw new Error("timeout " + m); })]);
const pages = async () => (await send("Target.getTargets")).targetInfos.filter((t) => t.type === "page");
if (ext) await sleep(9000);
// Does a tab show the magenta dot of a blocked pop-up? Asked in the worker.
async function dot() {
  const t = (await send("Target.getTargets")).targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith("/src/general-background.js"));
  if (!t) return "?";
  const { sessionId } = await send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
  const { result } = await send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `chrome.tabs.query({}).then((all) => Promise.all(all.map((x) => chrome.action.getTitle({ tabId: x.id })))).then((t) => t.some((x) => /blocked a pop-up/.test(x)))` }, sessionId);
  await send("Target.detachFromTarget", { sessionId }).catch(() => {});
  return result.value === true ? "dot" : "no dot";
}
// "Allow pop-ups here" for the page of the cases, as the menu saves it.
let allowed = false;
async function setAllowed(on) {
  if (on === allowed) return;
  allowed = on;
  const sw = (await send("Target.getTargets")).targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith("/src/general-background.js"));
  const id = sw ? new URL(sw.url).host : extId;
  extId = id;
  const page = await send("Target.createTarget", { url: `chrome-extension://${id}/src/settings.html` });
  const { sessionId } = await send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  await sleep(700);
  await send("Runtime.evaluate", { awaitPromise: true, expression: `chrome.storage.local.set({ siteOverrides: ${on ? `{ "site.example": { features: { guardPopups: false } } }` : "{}"} })` }, sessionId);
  await sleep(500);
  await send("Target.closeTarget", { targetId: page.targetId });
}
let extId = "";
const sum = { ad: [0, 0], ok: [0, 0], either: [0, 0] };
let i = -1;
for (const [name, c] of Object.entries(CASES)) {
  i++;
  if (arg("--only") && !name.includes(arg("--only"))) continue;
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const before = new Set((await pages()).map((t) => t.targetId));
  await send("Page.enable", {}, sessionId);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId).catch(() => {});
  if (ext) await setAllowed(c.allow === true);
  await send("Page.navigate", { url: `http://site.example:${port}/case/${i}` }, sessionId);
  await sleep(1000);
  hits = 0;
  const button = c.button || "left";
  // [x, pause after the click in ms]
  for (const [x, pause] of c.clicks || [[300, 0]]) {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", { type, x, y: 200, button, buttons: type === "mousePressed" ? (button === "middle" ? 4 : 1) : 0, clickCount: 1, modifiers: c.modifiers || 0 }, sessionId);
      await sleep(80);
    }
    await sleep(pause);
  }
  await sleep(1700);
  const now = await pages();
  const opened = now.filter((t) => !before.has(t.targetId));
  const all = opened.concat(now.filter((t) => t.targetId === targetId));
  const has = (what) => all.some((t) => t.url.includes(what) || t.title.includes(what));
  const good = c.want === "ad" ? !has("/ad") && (c.noLink || has("/next")) : has(c.keeps);
  sum[c.want][good ? 0 : 1]++;
  console.log(`${good ? "ok  " : c.want === "either" ? "note" : "BAD "} ${name.padEnd(52)} ${all.map((t) => (t.targetId === targetId ? "page:" : "tab:") + (/^http/.test(t.url) ? new URL(t.url).pathname : t.url || "?")).join(" ")}  ad asked ${hits}x${ext ? "  " + (await dot().catch(() => "?")) : ""}`);
  for (const t of opened) await send("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
  await send("Target.closeTarget", { targetId }).catch(() => {});
}
console.log(`RESULT tricks stopped ${sum.ad[0]} of ${sum.ad[0] + sum.ad[1]}, wanted pages open ${sum.ok[0]} of ${sum.ok[0] + sum.ok[1]}`);
const end = await b.closeClean();
if (!end.removed) console.error("WARNING: profile not removed");
server.close();
process.exit(0);
