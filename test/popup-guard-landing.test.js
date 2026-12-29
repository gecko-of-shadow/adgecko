// A window that opens empty and gets its address later: which website showed up in it
// is another site's secret (whether the visitor is signed in there, for example). The
// worker decides and the window closes itself; the page that opened it is told
// nothing. These tests assume the worst: the page has the guard's private port.
// The real worker, the real src/settings/flags.js and the real guard run together.
import "../src/settings/features.js";
import flagsSource from "../src/settings/flags.js" with { type: "text" };
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };
import { EXT, loadWorker } from "./fixtures/fake-chrome-worker.js";
import { unwrapMain } from "./fixtures/main-source.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
function same(a, b, l) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${l}: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
const F = globalThis.GeckoFeatures;
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const SECRET = "tenant-42.login.other.example";
const quiet = (name, fn) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

const from = (id, more = {}) => Object.assign({ id: EXT, tab: { id }, frameId: 0, documentId: "doc-" + id, url: "https://news.example/", origin: "https://news.example" }, more);
const tell = (w, type, more, sender) => w.send(Object.assign({ source: "adgecko-general", type }, more), sender);
async function worker(store = {}) {
  const w = loadWorker({ store: Object.assign({ settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} }, store), setTimeout: (fn, ms) => setTimeout(fn, ms) });
  for (let i = 0; i < 200 && w.button.look(0) === "none"; i++) await wait(5);
  return w;
}
// A script's empty window in a new tab says so, then a website shows up in it.
const empty = (w, id, opener = 7) => tell(w, "openedPage", {}, from(id, { tab: { id, openerTabId: opener }, url: "about:blank" }));
const land = (w, id, url, opener = 7) => tell(w, "openedPage", {}, from(id, { tab: { id, openerTabId: opener }, url }));
const ask = (w, more = {}, sender = from(7)) => tell(w, "openedBlank", Object.assign({ page: "news.example", top: "news.example", click: true, still: true }, more), sender);
const card = async (w, id = 7) => ((await tell(w, "tabSignal", { tabId: id, host: "news.example" })).signal || {}).windows || [];

quiet("worker: another website in a window that opened empty closes it, whichever word comes first; the page that asked hears nothing", async () => {
  for (const order of ["asked first", "landed first"]) {
    const w = await worker();
    await empty(w, 20);
    let answer = "nothing yet";
    const said = [];
    if (order === "asked first") said.push(ask(w));
    const page = land(w, 20, "https://" + SECRET + "/a?b=1").then((r) => { answer = r; });
    if (order === "landed first") {
      await wait();
      same(answer, "nothing yet", "nobody asked");
      said.push(ask(w));
    }
    await page;
    same([answer, await said[0]], [{ close: true }, undefined], order);
    await wait();
    same((await card(w)).map((x) => [x.host, x.url, x.landed, x.click]), [[SECRET, "https://" + SECRET + "/a?b=1", true, true]], "the menu has the whole address from the worker");
  }
});

quiet("worker: the page's own site, a sign-in or payment window and an always allowed domain stay", async () => {
  const w = await worker({ windowAllow: { "news.example": ["shop.example"], "other.example": ["ads.example"] } });
  let id = 30;
  const word = async (host, more) => {
    await empty(w, ++id);
    ask(w, more);
    return (await land(w, id, "https://" + host + "/")).close;
  };
  for (const host of ["www.news.example", "accounts.google.com", "www.paypal.com", "m.shop.example"]) same(await word(host), false, host);
  for (const host of ["ads.example", "news.example.evil.example", "xpaypal.com", "someone.github.io"]) same(await word(host), true, host);
  same(await word("player.example", { page: "player.example" }), false, "a frame's own site");
  same(await word("x.example", { page: "" }), true, "a frame without a name");
  same((await card(w)).length, 3, "told in the menu, the closed ones only");
});

quiet("worker: a page can have no tab judged that its script did not open empty", async () => {
  const w = await worker();
  // The visitor's own new tab (Ctrl): it was never an empty window of a script.
  for (let i = 0; i < 5; i++) ask(w);
  same(await land(w, 40, "https://bank.example/"), undefined, "the visitor's new tab");
  // An empty window of another tab.
  await empty(w, 41, 8);
  ask(w);
  let other = "open";
  land(w, 41, "https://bank.example/", 8).then((r) => { other = r; });
  await wait(80);
  same(other, "open", "the window of another tab");
  // The first website only; what the visitor opens in that tab later is not judged.
  await empty(w, 42);
  ask(w);
  same(await land(w, 42, "https://www.news.example/"), { close: false }, "the first one stays");
  ask(w);
  same(await land(w, 42, "https://bank.example/"), undefined, "a later one is nobody's business");
  same(await card(w), [], "nothing told");
});

quiet("worker: a question is not lost when its window has not reported yet, or reports twice", async () => {
  let w = await worker();
  ask(w);
  await wait(50);
  await empty(w, 20);
  same(await land(w, 20, "https://ads.example/"), { close: true }, "the question came first");
  w = await worker();
  await empty(w, 21);
  ask(w);
  await wait(200);
  await empty(w, 21);
  same(await land(w, 21, "https://ads.example/"), { close: true }, "empty twice (location.replace)");
  // A window that stays, and gets another address later on: as if new.
  w = await worker();
  await empty(w, 22);
  ask(w);
  same(await land(w, 22, "https://www.news.example/"), { close: false }, "its own site");
  await empty(w, 22);
  ask(w);
  await wait(200);
  same(await land(w, 22, "https://ads.example/"), { close: true }, "then an ad");
});

quiet("worker: of two empty windows the one is judged that the guard means", async () => {
  // A button opens a window for the bank, and a script a second one. The question about
  // the second comes before its own word.
  let w = await worker();
  await empty(w, 20);
  ask(w, { ago: 0 });
  await wait(20);
  await empty(w, 21);
  const bank = Promise.race([land(w, 20, "https://bank.example/"), wait(600).then(() => "not judged")]);
  same(await land(w, 21, "https://ads.example/"), { close: true }, "the second");
  same(await bank, "not judged", "the first");
  // The guard asks late about an earlier one.
  w = await worker();
  await empty(w, 30);
  await wait(500);
  await empty(w, 31);
  ask(w, { ago: 500 });
  await wait(250);
  const later = Promise.race([land(w, 31, "https://bank.example/"), wait(300).then(() => "not judged")]);
  same(await land(w, 30, "https://ads.example/"), { close: true }, "the earlier one");
  same(await later, "not judged", "the later one");
});

quiet("worker: a question never falls on a window that opened well before; an old empty window can be judged anew", async () => {
  let w = await worker();
  await empty(w, 20); // "Pay": the guard does not ask about it
  await wait(1300);
  ask(w, { ago: 0 }); // about a window that never reports
  await wait(400);
  same(await Promise.race([land(w, 20, "https://bank.example/"), wait(300).then(() => "not judged")]), "not judged", "the bank");
  // A named window that stayed empty, and is used again after a while.
  w = await worker();
  await empty(w, 21);
  ask(w);
  await wait(200);
  const real = Date.now;
  Date.now = () => real() + 11000;
  try {
    await empty(w, 21);
    ask(w);
    same(await land(w, 21, "https://ads.example/"), { close: true }, "used again");
  } finally {
    Date.now = real;
  }
});

quiet("worker: a frame of another site has no window of the page closed", async () => {
  const w = await worker();
  const frame = from(7, { frameId: 5, url: "https://ads.example/frame", origin: "https://ads.example" });
  ask(w, { page: "ads.example" }, frame);
  await empty(w, 20);
  ask(w, { page: "ads.example" }, frame);
  await wait(250);
  same(await Promise.race([land(w, 20, "https://bank.example/"), wait(300).then(() => "not judged")]), "not judged", "the page's window");
  // Its own window, though: an empty window has the origin of the page that opened it.
  await tell(w, "openedPage", {}, from(21, { tab: { id: 21, openerTabId: 7 }, url: "about:blank", origin: "https://ads.example" }));
  ask(w, { page: "ads.example" }, frame);
  same(await land(w, 21, "https://bank.example/"), { close: true }, "the frame's own window");
});

// ---- wanted windows that open empty (last review of 0.3.35) ----

quiet("wanted: a window that the page asks for twice by its name, and a frame of the page, are not judged", async () => {
  for (const pause of [0, 600]) {
    const p = await site(await worker());
    p.click(true); // "Pay"
    const pay = p.win.open("", "pay");
    await wait(pause);
    same(p.win.open("", "pay") === pay, true, "the same window");
    same(await p.stays(pay), true, "asked for again after " + pause + " ms");
    p.close();
  }
  // The name of a frame of the page gives the frame, not a new window.
  const p = await site(await worker());
  p.click(true);
  const pay = p.win.open("about:blank");
  p.names.set("part", { closed: false, top: p.win, document: {} });
  p.win.open("", "part");
  same(await p.stays(pay), true, "a frame of the page");
  p.close();
  // The other way round: no window opened with that name, so the bank's is the first one.
  const r = await site(await worker());
  r.names.set("part", { closed: false, top: r.win, document: {} });
  r.click(true);
  r.win.open("", "part");
  same(await r.stays(r.win.open("about:blank")), true, "the bank after a frame of the page");
  r.close();
  // A second window of its own is an ad, as before.
  const q = await site(await worker());
  q.click(true);
  const first = q.win.open("", "pay");
  const second = q.win.open("", "other");
  same([await q.stays(second, "https://ads.example/"), await q.stays(first)], [false, true], "the second window of one click");
  q.close();
});

quiet("an empty window is one also when its address has a space or a line end around it", async () => {
  for (const address of [" about:blank", "about:blank\n"]) {
    const p = await site(await worker());
    p.click();
    const x = p.win.open(address);
    await tell(p.w, "openedPage", {}, from(x.tab, { tab: { id: x.tab, openerTabId: 7 }, url: "about:blank" }));
    same(await p.stays(x, "https://ads.example/"), false, JSON.stringify(address));
    p.close();
  }
});

quiet("wanted: the page's window after a click in a frame, soon after a click on plain text", async () => {
  const p = await site(await worker());
  p.click();
  await wait(700);
  p.doc.activeElement = { localName: "iframe" }; // the visitor clicks "Pay" in there
  same(await p.stays(p.win.open("about:blank")), true, "the bank");
  p.close();
  // The page puts the focus there itself, in the click: nobody clicked in the frame.
  const q = await site(await worker());
  q.click();
  q.doc.activeElement = { localName: "iframe" };
  same(await q.stays(q.win.open("about:blank"), "https://ads.example/"), false, "an ad of the click itself");
  same(q.win.open("https://ads.example/x"), null, "an address is refused, as before");
  q.close();
});

quiet("wanted: a frame of another site, where the visitor allows the page's pop-ups", async () => {
  for (const [label, override, want] of [["Allow pop-ups here", { features: { guardPopups: false } }, true], ["Allow this site", { enabled: false }, true], ["no switch", null, false]]) {
    const w = await worker(override ? { siteOverrides: { "shop.example": override } } : {});
    const p = await site(w, { host: "pay.example", top: "shop.example" });
    p.click();
    same(await p.stays(p.win.open("about:blank")), want, label);
    p.close();
  }
  // The frame's own host is allowed somewhere else: nothing changes for the page.
  const w = await worker({ siteOverrides: { "other.example": { features: { guardPopups: false } } } });
  const p = await site(w, { host: "pay.example", top: "shop.example" });
  p.click();
  same(await p.stays(p.win.open("about:blank")), false, "another site's switch");
  p.close();
});

quiet("wanted: a sandboxed frame has no window of another one closed", async () => {
  const w = await worker();
  const sandboxed = { origin: "null" };
  await tell(w, "openedPage", {}, from(20, { tab: { id: 20, openerTabId: 7 }, url: "about:blank", ...sandboxed }));
  ask(w, { page: "" }, from(7, { frameId: 5, url: "https://ads.example/frame", ...sandboxed }));
  same(await Promise.race([land(w, 20, "https://bank.example/"), wait(700).then(() => "not judged")]), "not judged", "both are \"null\"");
});

// ---- a window without a handle, and the page goes to its link after all ----

const opens = (w, more = {}, sender = from(7)) => tell(w, "linkOpened", Object.assign({ page: "news.example", top: "news.example", still: true, ago: 900 }, more), sender);
// A tab with our script in it, that began `began` ms after the page opened its window.
async function tabThat(w, id, { opener = 7, url = "https://ads.example/x?y=1", began = 100, pages = 1, used = false, opened = false } = {}) {
  const t = { closed: false, told: 0, changed: null };
  const win = Object.assign(new EventTarget(), { opener: opened ? {} : null, matchMedia: () => ({ matches: false }), close() { t.closed = true; } });
  win.top = win;
  const u = new URL(url);
  const location = { href: url, hostname: u.hostname, origin: u.origin, protocol: u.protocol, ancestorOrigins: [] };
  const doc = Object.assign(new EventTarget(), { visibilityState: "hidden", baseURI: url, querySelector: () => null, scripts: [], activeElement: null });
  t.navigator = { userActivation: { isActive: false, hasBeenActive: used } };
  const chrome = {
    runtime: { lastError: undefined, getManifest: () => manifest, getURL: (p) => "chrome-extension://" + EXT + "/" + p, onMessage: { addListener() {} },
      sendMessage: (m, cb) => { if (m.type === "latePage") t.told++; w.send(m, from(id, { url, origin: u.origin, tab: { id, openerTabId: opener } })).then((r) => cb && cb(r)); } },
    storage: { local: { get: (keys, cb) => w.chrome.storage.local.get(keys, cb) }, onChanged: { addListener(fn) { t.changed = fn; } } },
  };
  new Function("chrome", "window", "location", "document", "navigator", "history", "MutationObserver", "performance", flagsSource)(
    chrome, win, location, doc, t.navigator, { length: pages }, class { observe() {} disconnect() {} }, { timeOrigin: Date.now() - 900 + began, now: () => 0 });
  await wait(20);
  t.hear = async () => { const v = await new Promise((r) => w.chrome.storage.local.get(["lateWindow"], r)); t.changed({ lateWindow: { newValue: v.lateWindow } }, "local"); };
  return t;
}

quiet("late window: the one new tab of that page closes itself, and the card tells", async () => {
  for (const order of ["it is there already", "it loads later"]) {
    const w = await worker();
    const before = order === "it is there already" ? await tabThat(w, 20) : null;
    const other = await tabThat(w, 21, { opener: 8 });
    if (before) same(before.told, 0, "an ordinary new tab says nothing");
    same(await opens(w), undefined, "the page hears nothing");
    await wait(20);
    const ad = before || await tabThat(w, 20);
    if (before) await before.hear();
    await other.hear();
    await wait(600);
    same([ad.closed, other.closed], [true, false], order);
    same((await card(w)).map((x) => [x.host, x.url, x.click]), [["ads.example", "https://ads.example/x?y=1", true]], "told");
    same(await new Promise((r) => w.chrome.storage.local.get(["lateWindow"], r)), {}, "nothing is left in the storage");
  }
});

quiet("late window: never a tab that the visitor used, an older or a later one, a wanted one, nor one of two", async () => {
  const cases = {
    "used": [{ used: true }],
    "it showed another page before": [{ pages: 2 }],
    "opened long before": [{ began: -60000 }],
    "opened long after": [{ began: 3500 }],
    "its opener holds it": [{ opened: true }],
    "one of two": [{}, { url: "https://article.example/" }],
    "one of two, the other was used": [{ used: true }, {}],
    "its own site": [{ url: "https://www.news.example/a" }],
    "a sign-in": [{ url: "https://accounts.google.com/a" }],
    "an allowed domain": [{ url: "https://shop.example/a" }],
  };
  await Promise.all(Object.entries(cases).map(async ([label, list]) => {
    const w = await worker({ windowAllow: { "news.example": ["shop.example"] } });
    opens(w);
    await wait(20);
    const tabs = [];
    for (const [i, t] of list.entries()) tabs.push(await tabThat(w, 20 + i, t));
    await wait(700);
    same([tabs.map((t) => t.closed), await card(w)], [list.map(() => false), []], label);
  }));
  for (const label of ["pop-ups allowed", "opened on the card", "the visitor opened a tab there", "used while it was asked"]) {
    const w = await worker(label === "pop-ups allowed" ? { siteOverrides: { "news.example": { features: { guardPopups: false } } } } : {});
    if (label === "opened on the card") await w.send({ source: "adgecko-general", type: "visitorOpens", host: "ads.example", tabId: 7 });
    opens(w);
    await wait(20);
    const t = await tabThat(w, 20);
    if (label === "the visitor opened a tab there") tell(w, "linkOpened", { end: true }, from(7));
    if (label === "used while it was asked") t.navigator.userActivation.hasBeenActive = true;
    await wait(600);
    same(t.closed, false, label);
  }
});

// ---- the page has the port ----

// One page with flags.js, the guard, and a script that caught the port on its way.
// host, top: a frame of `host` on the page of `top`. A script's empty window is a new
// tab that tells the worker, as in Chrome.
async function site(w, { tabId = 7, host = "news.example", top = host, tabs = 100 } = {}) {
  const origin = "https://" + host;
  const names = new Map();
  const win = new EventTarget();
  const heard = [];
  const add = win.addEventListener.bind(win);
  win.addEventListener = (type, f, o) => { heard.push([type, f]); add(type, f, o); };
  const opened = [];
  Object.assign(win, {
    top: top === host ? win : {}, origin, matchMedia: () => ({ matches: false }),
    open(url, name) {
      if (name && names.has(name)) return names.get(name);
      const x = { closed: false, close() { x.closed = true; }, document: {}, tab: tabs + opened.length };
      x.top = x;
      if (name) names.set(name, x);
      opened.push(String(url ?? ""));
      if (!url || url === "about:blank") tell(w, "openedPage", {}, from(x.tab, { tab: { id: x.tab, openerTabId: tabId }, url: "about:blank", origin }));
      return x;
    },
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible", baseURI: origin + "/", querySelector: () => null, scripts: [], activeElement: null });
  const location = { href: origin + "/", hostname: host, origin, protocol: "https:", ancestorOrigins: top === host ? [] : ["https://" + top] };
  const navigator = { userActivation: { isActive: true, hasBeenActive: true } };
  const seen = []; // whatever the page can read on the port
  let port = null;
  add("gk-p1", (e) => { port = e.ports[0]; port.addEventListener("message", (m) => seen.push(m.data)); }, true);
  const chrome = {
    runtime: { lastError: undefined, getManifest: () => manifest, getURL: (p) => "chrome-extension://" + EXT + "/" + p, onMessage: { addListener() {} }, sendMessage: (m, cb) => { w.send(m, from(tabId, { url: origin + "/", origin, frameId: top === host ? 0 : 3 })).then((r) => cb && cb(r)); } },
    storage: { local: { get: (keys, cb) => w.chrome.storage.local.get(keys, cb) }, onChanged: { addListener() {} } },
  };
  new Function("window", "document", "navigator", "location", popupsSource)(win, doc, navigator, location);
  new Function("chrome", "window", "location", "document", "navigator", "history", "MutationObserver", flagsSource)(chrome, win, location, doc, navigator, { length: 1 }, class { observe() {} disconnect() {} });
  await wait(60);
  return {
    w, win, doc, names, opened, seen, port, close: () => port.close(),
    // The website that shows up in a window: does it stay?
    stays: async (x, url = "https://bank.example/3ds") => {
      const r = await Promise.race([tell(w, "openedPage", {}, from(x.tab, { tab: { id: x.tab, openerTabId: tabId }, url })), wait(900)]);
      return !(r && r.close);
    },
    click: (button) => { for (const type of ["pointerdown", "click"]) for (const [t, f] of heard) if (t === type) f({ isTrusted: true, type, target: { closest: (sel) => (button && /button/.test(sel) ? {} : null), getAttribute: () => null } }); },
    own: (more) => { const e = { isTrusted: true, type: "pointerdown", button: 0, target: { closest: () => null, getAttribute: () => null }, ...more }; for (const [t, f] of heard) if (t === e.type) f(e); },
    say: async (m) => { port.postMessage(m); await wait(); },
  };
}

quiet("with the port: the page learns no website, whatever it asks", async () => {
  const w = await worker();
  const p = await site(w);
  // The ordinary way first.
  p.click();
  same(await p.stays(p.win.open("about:blank"), "https://" + SECRET + "/"), false, "the guard works");
  // Then the page itself, with every message that the extension knows.
  for (let i = 0; i < 4; i++) {
    await empty(w, 50 + i);
    await p.say({ blank: true, leaving: true, click: true, host: true, page: SECRET, top: SECRET });
    land(w, 50 + i, "https://" + SECRET + "/");
    land(w, 60 + i, "https://" + SECRET + "/");
  }
  for (const m of [{ landed: true }, { opened: SECRET }, { opened: SECRET, id: 1 }, { opened: "ads.example", id: SECRET }, { script: true }, { g: "popup", w: { url: "https://a.example/", landed: true } }, { f: true }, { windows: true }, "f", null]) await p.say(m);
  await wait(100);
  assert(p.seen.length > 0, "the page does listen");
  assert(!JSON.stringify(p.seen).includes("other.example"), "it read: " + JSON.stringify(p.seen));
  assert(p.seen.every((m) => Object.keys(m).every((k) => ["f", "look", "close"].includes(k))), "only the switches and a number: " + JSON.stringify(p.seen));
  p.close();
});

quiet("with the port: no \"Always allow\", no window that would not open, no tab closed", async () => {
  const w = await worker();
  const p = await site(w);
  const forged = { f: { guardPopups: false, windows: ["ads.example"] }, close: 1 };
  p.port.dispatchEvent(new MessageEvent("message", { data: forged }));
  p.port.postMessage(forged);
  await p.say({ windowAllow: { "news.example": ["ads.example"] } });
  await p.say({ g: "popup", w: { url: "https://ads.example/", click: true }, always: true });
  p.click();
  same([p.win.open("https://ads.example/x"), p.opened], [null, []], "the guard is on, and the list is empty");
  same([w.store.windowAllow, w.store.siteOverrides], [undefined, {}], "nothing is stored");
  // Tabs that the page holds no window of.
  await p.say({ blank: true });
  same(await land(w, 70, "https://bank.example/"), undefined, "not judged");
  p.close();
});

quiet("with the port: a late window is asked for once for each click of the visitor at most, and not when they opened a tab themselves", async () => {
  const asks = async (w) => "lateWindow" in await new Promise((r) => w.chrome.storage.local.get(["lateWindow"], r));
  const end = (w) => tell(w, "linkOpened", { end: true }, from(7));
  const w = await worker();
  const p = await site(w);
  const back = async (ago = 900) => { await p.say({ back: true, ago }); await wait(20); const r = await asks(w); end(w); await wait(20); return r; };
  same(await back(), false, "no click");
  p.click();
  same(await back(), true, "a click");
  same(await back(), false, "no second one");
  for (const ago of [-1, 5001, "900", null]) { p.click(); same(await back(ago), false, "ago " + ago); }
  p.click();
  same(await back(), true, "a click again");
  for (const [label, more] of Object.entries({ "middle button": { button: 1 }, "Ctrl": { ctrlKey: true }, "context menu": { type: "contextmenu" }, "a button": { target: { closest: (sel) => (/button/.test(sel) ? {} : null), getAttribute: () => null } }, "a link into a new tab": { target: { closest: () => ({ getAttribute: () => "_blank" }), getAttribute: () => null } } })) {
    const q = await site(await worker());
    q.click();
    q.own(more);
    await q.say({ back: true, ago: 900 });
    await wait(20);
    same(await asks(q.w), false, label + " before it");
    const o = await site(await worker());
    o.click();
    await o.say({ back: true, ago: 900 });
    await wait(20);
    same(await asks(o.w), true, "asked");
    o.own(more);
    await wait(30);
    same(await asks(o.w), false, label + " after it");
    q.close(); o.close();
  }
  assert(!JSON.stringify(p.seen).includes("late"), "the page learns nothing");
  // The link has loaded in the meantime: a new page in the same tab, and the visitor opens a tab there.
  const w2 = await worker();
  opens(w2);
  await wait(20);
  const next = await site(w2, { host: "shop.example" });
  next.own({ button: 1 });
  await wait(30);
  same(await asks(w2), false, "a tab of the visitor from the next page");
  next.close();
  p.close();
});

quiet("with the port: one answer about a listed host for each click of the visitor, and only the number of the window", async () => {
  const w = await worker({ listState: { landingRules: [41] } });
  w.dnr.dynamic.push({ id: 41, priority: 1, action: { type: "block" }, condition: { requestDomains: ["listed.example"], resourceTypes: ["main_frame"] } });
  const p = await site(w);
  const closes = () => p.seen.filter((m) => "close" in m).map((m) => m.close);
  for (let i = 0; i < 5; i++) await p.say({ opened: "listed.example", id: 10 + i });
  same(closes(), [], "no click, no answer");
  p.click();
  for (let i = 0; i < 5; i++) await p.say({ opened: "listed.example", id: 20 + i });
  same(closes(), [20], "one");
  p.close();
});

Deno.test("the worker's list of sign-in, payment and share sites is the guard's", () => {
  const api = {};
  new Function(`${unwrapMain(popupsSource)}\nreturn installPopupGuard;`)()(api);
  same(F.WINDOW_SITES, api.ALLOWED_DESTINATIONS, "the two lists");
});

Deno.test("no file sends the page the host of a window", () => {
  assert(!/\blanded\b/.test(popupsSource), "the guard knows no landed page");
  const sends = flagsSource.match(/port\.postMessage\([^;]*;/g) || [];
  same(sends.map((x) => x.replace(/\s+/g, " ")), ["port.postMessage(look ? { f: out, look } : { f: out });", "port.postMessage({ close: id });"], "all that goes to the page");
});
