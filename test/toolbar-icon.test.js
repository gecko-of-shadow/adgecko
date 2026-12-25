// The toolbar icon, as the owner picked it on 2026-12-23 ("better method"): the
// gecko is grey on a site where ads are not blocked, also on an allowed one, and a
// block by a page guard shows as a round magenta dot. Before, an allowed site had
// the same icon as any other, and the dot was a badge: a square over half the gecko
// in Chrome, a thin line in Firefox.
//
// Three parts work together: the rule in src/settings/features.js (adsBlocked), the
// page that says when it differs from the switches (src/settings/flags.js), and the
// worker that draws (src/general-background.js).
import "../src/settings/features.js";
import flagsSource from "../src/settings/flags.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };
import { EXT, loadWorker } from "./fixtures/fake-chrome-worker.js";
import { loadFirefoxBackground } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
function same(a, b, l) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${l}: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
const F = globalThis.GeckoFeatures;
const settings = (features = {}, enabled = true) => ({ v: 2, enabled, features });
const allow = (host) => ({ [host]: { enabled: false } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label) {
  for (const end = Date.now() + 5000; Date.now() < end; await wait(5)) if (check()) return;
  throw new Error("waited in vain for: " + label);
}

Deno.test("ads blocked here?: one rule for the popup's gecko and the toolbar icon", () => {
  const cases = [
    ["news.example", settings(), {}, true],
    ["news.example", undefined, undefined, true],
    ["news.example", settings(), allow("news.example"), false],
    ["www.news.example", settings(), allow("news.example"), false],
    ["news.example", settings({ network: false }), {}, false],
    ["news.example", settings({}, false), {}, false],
    ["news.example", settings(), { "news.example": { features: { cosmetic: false, guardPopups: false } } }, true],
    // Built into YouTube and Twitch: an Allow and the lists switch do not reach it.
    ["www.youtube.com", settings(), allow("www.youtube.com"), true],
    ["www.youtube.com", settings({ network: false }), {}, true],
    ["www.twitch.tv", settings(), allow("www.twitch.tv"), true],
    ["www.youtube.com", settings({}, false), {}, false],
    ["kick.com", settings(), {}, true],
    ["kick.com", settings(), allow("kick.com"), false],
    ["kick.com", settings({ kick: false }), {}, false],
    // A stream site where none of our ad scripts is loaded.
    ["studio.youtube.com", settings(), {}, false],
    ["", settings(), {}, false],
  ];
  for (const [host, s, o, want] of cases) same(F.adsBlocked(s, o, host, manifest.content_scripts), want, JSON.stringify([host, s, o]));
});

// Runs src/settings/flags.js in a page and collects what it tells the worker.
function openPage(url, stored = {}, { top = true, prerendering = false } = {}) {
  const store = Object.assign({}, stored);
  // A window that a site opened empty has no host of its own, but the origin of that site.
  const { hostname, origin } = url.startsWith("about:blank ") ? { hostname: "", origin: url.slice(12) } : new URL(url);
  const said = [];
  let changed = null;
  const win = new EventTarget();
  win.top = top ? win : {};
  win.origin = origin;
  // Only the browser can send a trusted event: `comeBack` stands for it.
  const back = [];
  const add = win.addEventListener.bind(win);
  win.addEventListener = (type, fn, o) => { if (type === "pageshow") back.push(fn); add(type, fn, o); };
  const doc = new EventTarget();
  doc.prerendering = prerendering;
  const chrome = {
    runtime: { lastError: undefined, getManifest: () => manifest, getURL: (p) => "chrome-extension://x/" + p, sendMessage(m) { said.push(m); }, onMessage: { addListener() {} } },
    storage: {
      local: { get(keys, cb) { cb(Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]))); } },
      onChanged: { addListener(f) { changed = f; } },
    },
  };
  new Function("chrome", "window", "location", "document", "MutationObserver", "setTimeout", flagsSource)(chrome, win, { hostname, origin }, doc, class { observe() {} disconnect() {} }, () => 0);
  return {
    said: () => said.splice(0).filter((m) => m.type === "pageIcon").map((m) => m.lit),
    change(patch) { Object.assign(store, patch); changed(Object.fromEntries(Object.keys(patch).map((k) => [k, { newValue: patch[k] }])), "local"); },
    show() { doc.prerendering = false; doc.dispatchEvent(new Event("prerenderingchange")); },
    comeBack() { for (const fn of back) fn({ type: "pageshow", persisted: true, isTrusted: true }); },
    forge() { win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); },
  };
}
const page = (name, fn) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

page("page: an ordinary site says nothing, so it never wakes the worker", () => {
  same(openPage("https://news.example/").said(), [], "protected");
  same(openPage("https://www.youtube.com/watch?v=x").said(), [], "YouTube");
  same(openPage("https://www.youtube.com/", { settings: settings(), siteOverrides: allow("www.youtube.com") }).said(), [], "YouTube, allowed: the built-in blocking runs");
  same(openPage("https://news.example/", { settings: settings({}, false) }).said(), [], "Adgecko off: every icon is grey already");
  same(openPage("https://news.example/", { settings: settings({ network: false }) }).said(), [], "lists off: every icon is grey already");
});

page("page: an allowed site says once that ads are not blocked, from its top frame only", () => {
  const stored = { settings: settings(), siteOverrides: allow("news.example") };
  same(openPage("https://news.example/", stored).said(), [false], "the page");
  same(openPage("https://news.example/frame", stored, { top: false }).said(), [], "a frame in it");
  same(openPage("https://kick.com/x", { settings: settings(), siteOverrides: allow("kick.com") }).said(), [false], "Kick has no built-in part");
  same(openPage("https://www.youtube.com/", { settings: settings({ network: false }) }).said(), [true], "lists off: YouTube is still blocked, the other icons are grey");
});

page("page: Allow and Block again change the icon of the open page at once", () => {
  const p = openPage("https://news.example/", { settings: settings(), siteOverrides: {} });
  p.change({ siteOverrides: allow("news.example") });
  same(p.said(), [false], "Allow this site");
  p.change({ siteOverrides: Object.assign(allow("news.example"), allow("other.example")) });
  same(p.said(), [], "a change on another site");
  p.change({ siteOverrides: {} });
  same(p.said(), [true], "Block again");
});

page("page: a page loaded ahead of the click waits until it is shown; a page from the back button says it again", () => {
  const stored = { settings: settings(), siteOverrides: allow("news.example") };
  const p = openPage("https://news.example/", stored, { prerendering: true });
  same(p.said(), [], "still hidden: the tab shows another page");
  p.show();
  same(p.said(), [false], "shown");
  p.comeBack();
  same(p.said(), [false], "the browser dropped the tab's icon in the meantime");
});

const from = (tabId, more = {}) => Object.assign({ id: EXT, tab: { id: tabId }, frameId: 0, documentId: "doc-" + tabId, url: "https://news.example/" }, more);
const say = (w, type, more, sender) => w.send(Object.assign({ source: "adgecko-general", type }, more), sender);
const popupAsks = (w, tabId) => say(w, "tabSignal", { tabId });
const blocked = (w, tabId, kind, more) => say(w, "guardEvent", { kind }, from(tabId, more));
const shows = (w, tabId, look) => until(() => w.button.look(tabId) === look, `tab ${tabId} shows ${look}, not ${w.button.look(tabId)}`);
async function world(opts = {}) {
  const w = loadWorker(Object.assign({ store: { settings: settings(), siteOverrides: {} } }, opts));
  await until(() => w.button.look(0) !== "none", "the icon for all tabs");
  return w;
}

// Found by an independent review: a protected site that opens an empty window turned
// the new tab grey, with "not blocking ads on this site".
Deno.test("page: an empty window that a site opened follows the rule of that site", () => {
  same(openPage("about:blank https://news.example", { settings: settings() }).said(), [], "from a site where ads are blocked: nothing to say");
  same(openPage("about:blank https://news.example", { settings: settings(), siteOverrides: allow("news.example") }).said(), [false], "from an allowed site");
  same(openPage("about:blank null", { settings: settings() }).said(), [], "of nobody: the icon for all tabs stays");
});

Deno.test("worker: a tab that was blocked again, and left, follows the main switch like any other", async () => {
  const w = await world();
  await say(w, "pageIcon", { lit: false }, from(7));
  await shows(w, 7, "off");
  await say(w, "pageIcon", { lit: true }, from(7));
  await shows(w, 7, "working");
  w.button.leave(7);
  await blocked(w, 7, "popup", { documentId: "doc-next" });
  await shows(w, 7, "working+dot");
  w.store.settings = settings({}, false);
  await say(w, "applyGeneralState");
  await shows(w, 7, "off+dot");
});

Deno.test("worker: it keeps what 50 tabs show, not more", async () => {
  const w = await world();
  for (let i = 1; i <= 60; i++) {
    await say(w, "pageIcon", { lit: false }, from(i));
    await wait(1); // the oldest go first, by their time
  }
  await shows(w, 60, "off");
  await wait(30);
  const ids = Object.keys(w.session.tabSignals);
  assert(ids.length === 50 && ids.includes("60") && !ids.includes("1"), "the newest 50 stay: " + ids.length);
});

Deno.test("worker: only the tab of an allowed site turns grey, and its hover text says why", async () => {
  const w = await world();
  await say(w, "pageIcon", { lit: false }, from(7));
  await shows(w, 7, "off");
  assert(/not blocking ads on this site/.test(w.button.title(7)), w.button.title(7));
  same([w.button.look(8), w.button.title(8)], ["working", "Adgecko"], "another tab");
  await say(w, "pageIcon", { lit: true }, from(7));
  await shows(w, 7, "working");
  same(w.button.title(7), "Adgecko – blocking ads on this site", "Block again: words of its own, so an entry of an earlier page never counts for this one");
  // Only the top frame of one of our own pages, and only yes or no.
  for (const sender of [from(9, { frameId: 3 }), from(9, { id: "z".repeat(32) }), { id: EXT }]) await say(w, "pageIcon", { lit: false }, sender);
  await say(w, "pageIcon", { lit: "off" }, from(9));
  await wait(40);
  assert(!w.button.hasOwn(9), "ignored");
});

Deno.test("worker: a page guard's block is a round magenta dot in the icon, not a badge", async () => {
  const w = await world();
  await blocked(w, 7, "popup");
  await shows(w, 7, "working+dot");
  assert(/blocked a pop-up/.test(w.button.title(7)), w.button.title(7));
  assert(!w.button.calls.some(([what]) => what === "badge"), "no badge: " + JSON.stringify(w.button.calls.filter(([what]) => what === "badge")));
  const drawn = w.button.calls.filter(([what, tab]) => what === "icon" && tab === 7).at(-1)[2];
  for (const [size, img] of Object.entries(drawn)) {
    const dot = img.drawn.find((d) => d.circle && d.fill);
    const hole = img.drawn.find((d) => d.circle && !d.fill);
    same([img.width, dot.fill], [Number(size), "#e81cd8"], "magenta, at size " + size);
    const { x, y, r } = dot.circle;
    assert(x - r >= size / 2 && y - r >= 0 && x + r <= Number(size) && y + r <= size / 2, "in the upper right corner: " + JSON.stringify(dot.circle));
    assert(hole.circle.r > r && hole.circle.x === x, "a gap around it, so it stands out on a light and a dark toolbar");
  }
});

// One click, one destination (src/guards/popups.js): the ad window is stopped while
// the clicked link opens the next page of the site.
Deno.test("worker: a block at the moment the page is left shows on the next page of the site too", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms <= 3000 ? setTimeout(fn, ms / 5) : 0) });
  await blocked(w, 7, "popup");
  await say(w, "guardEvent", { kind: "popup", leaving: true }, from(8));
  await shows(w, 7, "working+dot");
  await shows(w, 8, "working+dot");
  w.button.leave(7);
  w.button.leave(8);
  await shows(w, 8, "working+dot");
  assert(w.button.look(7) !== "working+dot", "an ordinary block stays with its page");
  same((await popupAsks(w, 8)).signal.kind, "popup", "the card in the popup");
  await shows(w, 8, "working");
  await wait(1300);
  same(w.button.look(8), "working", "seen: it does not come again");
});

Deno.test("worker: opening the popup takes the dot away and says what happened, again on the next opening, until the page is left", async () => {
  const w = await world();
  await blocked(w, 7, "clipboard");
  await shows(w, 7, "working+dot");
  const first = await popupAsks(w, 7);
  same([first.ok, first.signal.kind], [true, "clipboard"], "the popup");
  await shows(w, 7, "working");
  same((await popupAsks(w, 7)).signal.kind, "clipboard", "opened again on the same page");
  w.button.leave(7);
  same((await popupAsks(w, 7)).signal, null, "another page is open now");
  same(w.session.tabSignals[7], undefined, "and the old event is dropped");
  same((await popupAsks(w, 12)).signal, null, "a tab with nothing to say");
});

Deno.test("worker: an allowed site keeps its grey gecko under the dot and after it", async () => {
  const w = await world();
  await say(w, "pageIcon", { lit: false }, from(7));
  await blocked(w, 7, "clipboard");
  await shows(w, 7, "off+dot");
  await popupAsks(w, 7);
  await shows(w, 7, "off");
  // The visitor blocks the site again: lit, and the popup still knows the event.
  await say(w, "pageIcon", { lit: true }, from(7));
  await shows(w, 7, "working");
  same((await popupAsks(w, 7)).signal.kind, "clipboard", "still the same page");
  // The next page in that tab starts from nothing.
  w.button.leave(7);
  await blocked(w, 7, "popup", { documentId: "doc-next" });
  await shows(w, 7, "working+dot");
});

Deno.test("worker: Chrome stops the worker in between: the event and the grey icon are still known", async () => {
  const one = await world();
  await say(one, "pageIcon", { lit: false }, from(7));
  await shows(one, 7, "off");
  const two = loadWorker({ store: one.store, session: one.session, button: one.button });
  await blocked(two, 7, "clipboard");
  await shows(two, 7, "off+dot");
  const three = loadWorker({ store: one.store, session: one.session, button: one.button });
  same((await popupAsks(three, 7)).signal.kind, "clipboard", "the popup asks the new worker");
});

Deno.test("worker: a switch in settings reaches a tab that has its own icon, too", async () => {
  const w = await world();
  await blocked(w, 7, "popup");
  await shows(w, 7, "working+dot");
  w.store.settings = settings({}, false);
  await say(w, "applyGeneralState");
  await shows(w, 7, "off+dot");
  same(w.button.look(8), "off", "the other tabs");
  assert(/ad blocking is off/.test(w.button.title(8)), w.button.title(8));
});

Deno.test("worker: in the Firefox build a pop-up that the background page closed gives the same dot", async () => {
  const w = loadFirefoxBackground({ local: { settings: settings(), siteOverrides: {} } });
  await w.platform.ready;
  await until(() => w.toolbar.look(1) !== "none", "the icon for all tabs");
  w.popups.relay.signal(1, "popup");
  await until(() => w.toolbar.look(1) === "working+dot", "the dot on tab 1");
  same((await w.send({ source: "adgecko-general", type: "tabSignal", tabId: 1 })).signal.kind, "popup", "the popup can say what happened");
});
