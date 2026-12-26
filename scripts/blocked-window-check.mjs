// The notice about a window that was blocked on a click, in a real browser: the
// breathing toolbar icon, the card in the menu, "Open it", "Always allow", Settings.
// Maintainer tool, not in CI.
//   node scripts/blocked-window-check.mjs --chrome <Chrome for Testing> --ext DIR [--shots DIR]
// Pages of this file only, on reserved .example names that the test browser maps to
// this computer. The menu is the real one, opened with chrome.action.openPopup().
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome } from "./lib/chrome-shot.mjs";
import { startGuard } from "./lib/bench-guard.mjs";
await startGuard();
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LONG = "account-verification.secure-login.a-very-long-name-that-goes-on-and-on-and-does-not-want-to-end.example";
const asked = [];
const server = http.createServer((q, s) => {
  asked.push(q.headers.host.split(":")[0] + q.url);
  s.setHeader("content-type", "text/html");
  if (q.url === "/frame") return s.end(`<!doctype html><button style="width:280px;height:180px" onclick="parent.postMessage('pay','*')">Pay</button>`);
  // A page that spies through the prototypes of its own world, a link of a one-page
  // site, a frame, and a page that handles Enter itself.
  if (q.url.startsWith("/lab")) return s.end(`<!doctype html><meta charset=utf-8><title>lab</title><script>window.heard=[];{const D=Date;Object.defineProperty(window,'Date',{configurable:true,get(){const e=window.event;if(e&&e.target instanceof MessagePort)heard.push(JSON.stringify(e.data));return D}})}window.seen=[];for(const k of ['f','landed','close','windows','host','url'])Object.defineProperty(Object.prototype,k,{configurable:true,get(){try{seen.push(JSON.stringify(this))}catch{}},set(v){try{seen.push(JSON.stringify([k,v]))}catch{}Object.defineProperty(this,k,{value:v,writable:true,enumerable:true,configurable:true})}})</script>
<div id=t style="position:absolute;left:0;top:0;width:300px;height:180px">text</div><a id=l href="/routed" style="position:absolute;left:0;top:200px;width:300px;height:180px">link</a><iframe src="${at("bank.example", "/frame")}" style="position:absolute;left:350px;top:0;width:300px;height:200px"></iframe>
<script>l.addEventListener('click',(e)=>{e.preventDefault();history.pushState({},'',l.href)});addEventListener('message',(e)=>{if(e.data==='pay')window.open(${JSON.stringify(at("secure.example"))})});let trap=null;window.ports=0;t.addEventListener('click',()=>{const w=window.open('about:blank');if(!trap&&location.hash==='#trap'){trap=w;for(const k of ['closed','close'])try{const v=w[k];Object.defineProperty(w,k,{configurable:true,get(){const p=Error.prepareStackTrace;Error.prepareStackTrace=(e,s)=>s;for(const s of new Error().stack)if(s.getThis() instanceof MessagePort)ports++;Error.prepareStackTrace=p;return v}})}catch{}return}setTimeout(()=>{w.location=${JSON.stringify(at("secret.example"))}},50)});l.addEventListener('keydown',(e)=>{if(e.key==='Enter'){window.open(${JSON.stringify(at("article.example"))});e.preventDefault()}})</script>`);
  setTimeout(() => s.end(`<!doctype html><meta charset=utf-8><title>page</title><body><a id=l href="/next0" style="display:block;width:600px;height:400px">a link of a one-page site</a><script>let next=0;document.addEventListener('click',(e)=>{e.preventDefault();const u=(window.list||[])[next++];if(u&&u.to){const w=window.open('about:blank');w.opener=null;setTimeout(()=>{w.location=u.to},100)}else if(u)window.open(u);const go=()=>{history.pushState({},'',l.href);l.href='/next'+Math.random()};if(u&&u.to)go();else setTimeout(go,50)})</script>`), q.url === "/slow" ? 4000 : 0);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const at = (host, rest = "/x") => `http://${host}:${port}${rest}`;
const ext = path.resolve(arg("--ext"));
const shots = arg("--shots") && path.resolve(arg("--shots"));
if (shots) fs.mkdirSync(shots, { recursive: true });
const b = await openChrome(arg("--chrome") || process.env.CHROME_PATH, [
  "--host-resolver-rules=MAP *.example 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  "--disable-extensions-except=" + ext, "--load-extension=" + ext,
], { profilePrefix: "adgecko-bench-" });
const send = (m, p, s) => Promise.race([b.send(m, p, s), sleep(15000).then(() => { throw new Error("timeout " + m); })]);
const targets = async () => (await send("Target.getTargets")).targetInfos;
const attach = async (targetId) => (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
async function evalIn(session, expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, session);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
  return r.result.value;
}
let good = 0, bad = 0;
const check = (ok, label, more = "") => { ok ? good++ : bad++; console.log((ok ? "ok   " : "BAD  ") + label + (more && !ok ? "  " + JSON.stringify(more) : "")); };
async function until(fn, ms = 6000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = await fn().catch(() => null); if (v) return v; } return null; }

try {
  await sleep(9000); // the first start of the extension
  const worker = async () => attach((await targets()).find((t) => t.type === "service_worker" && t.url.endsWith("/src/general-background.js")).targetId);
  const sw = await worker();
  const id = await evalIn(sw, "chrome.runtime.id");
  await evalIn(sw, `(() => { self.icons = []; const real = chrome.action.setIcon.bind(chrome.action); chrome.action.setIcon = (o, cb) => { if (o.tabId) self.icons.push({ t: Date.now(), tab: o.tabId, px: o.imageData ? Object.entries(o.imageData).map(([n, d]) => [n, Array.from(d.data)]) : null }); if (self.icons.length > 60) self.icons.shift(); self.painted = (self.painted || 0) + (o.tabId ? 1 : 0); return real(o, cb); }; })()`);
  await evalIn(sw, `chrome.storage.local.set({ popupWelcomed: true })`);
  const store = (key) => evalIn(sw, `chrome.storage.local.get(${JSON.stringify(key)}).then((v) => v[${JSON.stringify(key)}] || null)`);
  const kept = () => evalIn(sw, `chrome.storage.session.get("tabSignals").then((v) => JSON.stringify(v.tabSignals || {}))`);
  const painted = () => evalIn(sw, "self.painted || 0");

  async function openPage(host, list, media) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const session = await attach(targetId);
    await send("Page.enable", {}, session);
    await send("Emulation.setEmulatedMedia", { features: media || [{ name: "prefers-reduced-motion", value: "no-preference" }] }, session);
    await send("Page.navigate", { url: at(host, "/") }, session);
    await sleep(900);
    await evalIn(session, `window.list = ${JSON.stringify(list)}; next = 0`);
    return { targetId, session };
  }
  async function click(p, times = 1, gap = 1100) {
    for (let i = 0; i < times; i++) {
      for (const type of ["mousePressed", "mouseReleased"]) {
        await send("Input.dispatchMouseEvent", { type, x: 200, y: 200, button: "left", clickCount: 1 }, p.session);
        await sleep(60);
      }
      await sleep(gap);
    }
  }
  async function closePopup() {
    for (const t of await targets()) if (t.url.endsWith("/src/popup.html")) await send("Target.closeTarget", { targetId: t.targetId }).catch(() => {});
    await sleep(250);
  }
  async function menu(p, name, media) {
    await closePopup();
    await send("Target.activateTarget", { targetId: p.targetId });
    await sleep(250);
    evalIn(sw, "chrome.action.openPopup().then(() => 1, (e) => String(e))").catch(() => {});
    const t = await until(async () => (await targets()).find((x) => x.url.endsWith("/src/popup.html")));
    if (!t) throw new Error("no menu");
    const s = await attach(t.targetId);
    if (media) await send("Emulation.setEmulatedMedia", { features: media }, s);
    await until(() => evalIn(s, `document.getElementById("site-host").textContent && !document.getElementById("allow-site").disabled`));
    await sleep(700);
    const state = await evalIn(s, `(() => { const q = (i) => document.getElementById(i); const c = q("popup-card"); return {
      shown: !c.hidden, title: q("popup-title").textContent, rest: q("popup-rest").textContent, all: q("allow-popups").textContent,
      rows: [...q("popup-list").children].map((li) => ({ host: li.children[0].textContent, site: li.querySelector("strong").textContent, what: li.children[1].textContent, buttons: [...li.querySelectorAll("button")].filter((b) => !b.hidden).map((b) => b.textContent + (b.disabled ? " (off)" : "")) })),
      first: document.querySelector("header").nextElementSibling === c, wide: document.documentElement.scrollWidth <= innerWidth, w: innerWidth, h: document.documentElement.scrollHeight, view: innerHeight,
      allSeen: c.hidden || c.getBoundingClientRect().bottom <= innerHeight }; })()`);
    if (shots && name) {
      // As the browser shows it: 600 points high at most, then it scrolls.
      const take = async (file) => fs.writeFileSync(path.join(shots, file + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" }, s)).data, "base64"));
      await take(name);
      if (state.h > state.view + 1) {
        await evalIn(s, "scrollTo(0, 1e6)");
        await sleep(200);
        await take(name + "-end");
      }
      console.log("     " + name + ": " + [state.w, state.view, state.h].join(" x ") + (state.allSeen ? "" : ", the card goes on below"));
    }
    return { s, ...state };
  }
  const press = (s, row, label) => evalIn(s, `(() => { const b = [...document.getElementById("popup-list").children[${row}].querySelectorAll("button")].find((x) => !x.hidden && x.textContent === ${JSON.stringify(label)}); setTimeout(() => b.click(), 0); return true; })()`);
  const opened = async (host) => (await targets()).filter((t) => t.type === "page" && t.url.includes("//" + host + ":"));
  const closeAll = async (host) => { for (const t of await opened(host)) await send("Target.closeTarget", { targetId: t.targetId }); };

  // 1. One blocked window with a long name.
  let p = await openPage("news.example", [at(LONG)]);
  await click(p);
  // The page stopped its link: the window can open for a moment before it is closed.
  await sleep(800);
  check(!(await opened(LONG)).length, "the window is blocked");
  await sleep(4600);
  const n = await painted();
  await sleep(2000);
  const rate = (await painted()) - n;
  check(rate >= 3 && rate <= 5, "the icon breathes, 2 pictures a second", rate);
  if (shots) {
    const frames = await evalIn(sw, "JSON.stringify(self.icons.filter((x) => x.px).slice(-8).map((x) => x.px))");
    fs.writeFileSync(path.join(shots, "icon-frames.json"), frames);
  }
  let m = await menu(p, "menu-1-long-purple");
  check(m.shown && m.first, "the card is right below the header");
  check(m.title === "Blocked on your click" && m.rows.length === 1 && m.rows[0].host === LONG, "it names the website", m);
  check(m.rows[0].what === "Not on any list. May lead elsewhere." && m.rows[0].buttons.join() === "Open it,Always allow", "what it is, and two choices", m.rows);
  check(m.wide, "nothing is cut off at the side");
  const after = await painted();
  await sleep(1600);
  check((await painted()) - after <= 1, "the breathing stops when the menu is opened");
  // The keyboard: Tab goes through the card first; Enter presses.
  const order = [];
  await evalIn(m.s, "document.activeElement.blur()");
  for (let i = 0; i < 6; i++) {
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }, m.s);
    order.push(await evalIn(m.s, `(document.activeElement.getAttribute("aria-label") || document.activeElement.textContent).trim()`));
  }
  check(/^Open /.test(order[1]) && /^Always allow /.test(order[2]), "keyboard: settings, Open it, Always allow", order);

  // 2. Always allow: this site and this domain only.
  const site = LONG.split(".").slice(-2).join(".");
  await press(m.s, 0, "Always allow");
  await sleep(400);
  check(JSON.stringify(await store("windowAllow")) === JSON.stringify({ "news.example": [site] }), "Always allow is saved for this site and domain", await store("windowAllow"));
  m = await menu(p, "menu-1-allowed-purple");
  await closePopup();
  await evalIn(p.session, "next = 0");
  await click(p);
  await sleep(900);
  check((await opened(LONG)).length === 1, "the same click opens it now");
  await closeAll(LONG);
  const q = await openPage("other.example", [at(LONG)]);
  await click(q);
  await sleep(500);
  check(!(await opened(LONG)).length, "not from another site");
  await send("Target.closeTarget", { targetId: q.targetId });
  await send("Target.activateTarget", { targetId: p.targetId });
  await evalIn(p.session, `window.list = [${JSON.stringify(at("stranger.example"))}]; next = 0`);
  await click(p);
  await sleep(500);
  check(!(await opened("stranger.example")).length, "not another domain");
  // A window that opens empty, and that the page cuts loose, gets its address later.
  // The page goes to its link at once: the timers of a page behind another one are slow,
  // and a link that seems stopped may have that window as its stand-in.
  for (const [host, rest, want] of [[LONG, "/x", 1], [LONG, "/slow", 1], ["stranger.example", "/x", 0]]) {
    await evalIn(p.session, `window.list = [{ to: ${JSON.stringify(at(host, rest))} }]; next = 0`);
    await click(p);
    await sleep(6500);
    const n = (await opened(host)).length;
    check(n === want, "an empty window first, " + (want ? "the allowed domain stays" + (rest === "/slow" ? ", also when it is slow" : "") : "another domain is closed"), n);
    await closeAll(host);
    await send("Target.activateTarget", { targetId: p.targetId });
  }

  // 3. Settings: block again.
  const st = await send("Target.createTarget", { url: `chrome-extension://${id}/src/settings.html` });
  const ss = await attach(st.targetId);
  await send("Page.enable", {}, ss);
  await sleep(1500);
  const settingsShot = async (name, width, media) => {
    if (!shots) return;
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }, ss);
    if (media) await send("Emulation.setEmulatedMedia", { features: media }, ss);
    await sleep(300);
    const h = await evalIn(ss, "document.documentElement.scrollHeight");
    check(await evalIn(ss, "document.documentElement.scrollWidth <= innerWidth"), "Settings fits at " + width + " px");
    fs.writeFileSync(path.join(shots, name + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width, height: Math.min(h, 2400), scale: 1 }, captureBeyondViewport: true }, ss)).data, "base64"));
  };
  await settingsShot("settings-purple", 900);
  await settingsShot("settings-narrow", 320);
  await settingsShot("settings-forced", 900, [{ name: "forced-colors", value: "active" }]);
  check(await evalIn(ss, `(() => { const b = [...document.querySelectorAll("#site-list button")].find((x) => x.textContent === "Block again"); if (!b) return false; b.click(); return true; })()`), "Settings lists the allowed window");
  await sleep(500);
  check(!Object.keys((await store("windowAllow")) || {}).length, "Settings: Block again", await store("windowAllow"));
  await send("Target.closeTarget", { targetId: st.targetId });
  await send("Target.activateTarget", { targetId: p.targetId });
  await evalIn(p.session, `window.list = [${JSON.stringify(at(LONG))}]; next = 0`);
  await click(p);
  await sleep(500);
  check(!(await opened(LONG)).length, "blocked again at once");

  // 4. Open it.
  await evalIn(p.session, `window.list = [${JSON.stringify(at("shop.example", "/open?x=1"))}]; next = 0`);
  await click(p);
  m = await menu(p);
  await press(m.s, 0, "Open it");
  await sleep(1200);
  const [tab] = await opened("shop.example");
  check(!!tab && tab.url.endsWith("/open?x=1"), "Open it opens the whole address", tab);
  if (tab) check(await evalIn(await attach(tab.targetId), "window.opener === null && document.referrer === ''"), "the new page has no way back, and no referrer");
  await closeAll("shop.example");
  await send("Target.closeTarget", { targetId: p.targetId });
  await until(async () => (await kept()) === "{}");
  check((await kept()) === "{}", "the addresses are gone when the tab is closed", await kept());

  // 5. Three and many, with what Adgecko knows. The malware rule is made up here.
  await evalIn(sw, `(async () => { const all = await chrome.declarativeNetRequest.getDynamicRules(); const free = 609990; await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [free], addRules: [{ id: free, priority: 5, action: { type: "block" }, condition: { requestDomains: ["made-up-malware.example"], resourceTypes: ["main_frame", "script"] } }] }); return all.length; })()`);
  const three = [at("cdn.made-up-malware.example"), at("ads.example", "/go?utm_campaign=x_clickadu_1"), at(LONG)];
  p = await openPage("news.example", three);
  await click(p, 3);
  m = await menu(p, "menu-3-purple");
  check(m.rows.length === 3 && !m.rest, "three windows", m.rows);
  check(/^Known bad site/.test(m.rows[2].what) && !m.rows[2].buttons.length, "a malware site has no button", m.rows[2]);
  check(/^Ad network: Clickadu/.test(m.rows[1].what), "a known ad network", m.rows[1]);
  await evalIn(sw, `chrome.storage.local.set({ uiTheme: "contrast" })`);
  await menu(p, "menu-3-contrast");
  await evalIn(sw, `chrome.storage.local.set({ uiTheme: "auto" })`);
  await menu(p, "menu-3-forced", [{ name: "forced-colors", value: "active" }]);
  await evalIn(p.session, `window.list = ${JSON.stringify(Array.from({ length: 9 }, (_, i) => at("ad" + i + ".example")))}; next = 0`);
  await click(p, 9);
  m = await menu(p, "menu-many-purple");
  check(m.rows.length === 3 && /^And 9 more$/.test(m.rest), "many windows: three and a count", [m.rows.length, m.rest]);
  // The page is left: the card and the addresses go.
  await closePopup();
  await send("Page.navigate", { url: at("next.example", "/") }, p.session);
  await until(async () => (await kept()) === "{}");
  check((await kept()) === "{}", "the addresses are gone on the next page", await kept());
  m = await menu(p);
  check(!m.shown, "and so is the card");
  await send("Target.closeTarget", { targetId: p.targetId });

  // 6. A forged report: the page calls window.open with odd addresses, and floods.
  p = await openPage("forge.example", []);
  await click(p);
  await evalIn(p.session, `for (let i = 0; i < 400; i++) { try { window.open("http://f" + i + ".example/" + "y".repeat(2000)); } catch {} }`);
  await sleep(800);
  check((await kept()).length < 60000, "a flood stays small", (await kept()).length);
  m = await menu(p);
  check(m.rows.length <= 3, "and the card stays small", m.rows.length);
  await send("Target.closeTarget", { targetId: p.targetId });

  // 6b. What the page can see, and windows that it opens for the visitor.
  p = await openPage("lab.example", []);
  await send("Page.navigate", { url: at("lab.example", "/lab") }, p.session);
  await sleep(1200);
  const tap = async (y, x = 100) => { for (const type of ["mousePressed", "mouseReleased"]) { await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, p.session); await sleep(60); } };
  await tap(90);
  await sleep(2500);
  check(!(await opened("secret.example")).length && asked.some((x) => x.startsWith("secret.example")), "a window that opened empty is closed when its page shows up");
  const spied = (await evalIn(p.session, "seen")).filter((x) => x && x.includes("secret.example") && !x.includes('"url"'));
  check(!spied.length, "and the page does not learn from Adgecko which host it was", spied);
  const heard = await evalIn(p.session, "heard");
  check(!heard.length, "nor by a getter on window.Date that reads window.event while a message comes", heard);
  // The page asks V8 who called the getter on its first empty window.
  await send("Page.navigate", { url: at("lab.example", "/lab2#trap") }, p.session);
  await sleep(1200);
  await tap(90);
  await sleep(600);
  await send("Target.activateTarget", { targetId: p.targetId });
  await tap(90);
  await sleep(2500);
  check((await evalIn(p.session, "trap ? ports : -1")) === 0, "nor does it get the guard's private port off the call stack", await evalIn(p.session, "trap ? ports : -1"));
  for (const t of await targets()) if (t.type === "page" && t.url === "about:blank" && t.targetId !== p.targetId) await send("Target.closeTarget", { targetId: t.targetId });
  await send("Target.activateTarget", { targetId: p.targetId });
  await tap(290);
  await sleep(1200);
  await tap(90, 450);
  await sleep(1200);
  check((await opened("secure.example")).length === 1, "a payment window after a click in a frame, a moment after a link of the page");
  await closeAll("secure.example");
  await send("Target.activateTarget", { targetId: p.targetId });
  await evalIn(p.session, "l.href = '/routed2'; l.focus()");
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined }, p.session);
  await sleep(1500);
  check((await opened("article.example")).length === 1, "Enter on a link that the page handles itself");
  await closeAll("article.example");
  await send("Target.closeTarget", { targetId: p.targetId });

  // 7. Less movement; and a hidden tab.
  p = await openPage("still.example", [at("ads1.example")], [{ name: "prefers-reduced-motion", value: "reduce" }]);
  await click(p);
  await sleep(700);
  let from = await painted();
  await sleep(1600);
  check((await painted()) === from, "reduced movement: a still dot", (await painted()) - from);
  await send("Target.closeTarget", { targetId: p.targetId });
  p = await openPage("hidden.example", [at("ads1.example")]);
  await click(p);
  await sleep(1500);
  from = await painted();
  await sleep(1100);
  const moving = (await painted()) - from;
  const o = await send("Target.createTarget", { url: "about:blank" });
  await send("Target.activateTarget", { targetId: o.targetId });
  await sleep(1200);
  from = await painted();
  await sleep(1600);
  check(moving >= 1 && (await painted()) === from, "a hidden tab does not breathe", [moving, (await painted()) - from]);
  await send("Target.activateTarget", { targetId: p.targetId });
  await sleep(1800);
  check((await painted()) > from, "it goes on when the tab is shown again");
  check(asked.every((x) => !/malware|clickadu/.test(x)), "no blocked address was asked", asked.filter((x) => /malware|clickadu/.test(x)));
} catch (e) {
  bad++;
  console.log("BAD  stopped: " + (e && e.stack));
}
console.log(`RESULT ${good} good, ${bad} bad`);
const end = await b.closeClean();
if (!end.removed) console.error("WARNING: profile not removed");
server.close();
process.exit(bad ? 1 : 0);
