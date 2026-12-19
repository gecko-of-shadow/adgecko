// The pop-up blocker of the Firefox build's background page
// (firefox/src/popups.js) in the model of a Firefox background page
// (fixtures/fake-firefox.js). The questions: is the empty tab of a blocked
// pop-up closed, is a pop-up from a click on plain page content closed
// whatever opened it, is a pop-up to an ad site closed, and does every tab
// stay that a person opened on purpose. UNVERIFIED in a real Firefox here;
// scripts/firefox-smoke.mjs --popups asks the same in a real one.
import "../src/settings/features.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/psl.js";
import "../src/threat/protected-hosts.js";
import "../src/general/filter-options.js";
import guardSource from "../src/guards/popups.js" with { type: "text" };
import popupsSource from "../firefox/src/popups.js" with { type: "text" };
import { loadFirefoxBackground, ORIGIN, settle, until } from "./fixtures/fake-firefox.js";
import { unwrapMain } from "./fixtures/main-source.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const blocked = (r) => !!(r && r.cancel === true);
const PAGE = "https://news.example/story";
const SETTINGS = { v: 2, enabled: true, features: {} };
// What the filter lists say in these tests:
//   landing.example   a page block (an "ad landing page" entry)
//   adnet.example     every request to it is blocked, also its own (an ad host)
//   affiliate.example blocked as a third party only (a redirector with a site of its own)
//   shop.example      one tracker path is blocked; the site is a real shop
const RULES = [
  { id: 900001, priority: 1, action: { type: "block" }, condition: { requestDomains: ["landing.example"], resourceTypes: ["main_frame"] } },
  { id: 900002, priority: 1, action: { type: "block" }, condition: { requestDomains: ["adnet.example"] } },
  { id: 900003, priority: 1, action: { type: "block" }, condition: { requestDomains: ["affiliate.example"], domainType: "thirdParty" } },
  { id: 900004, priority: 1, action: { type: "block" }, condition: { urlFilter: "||shop.example/pixel/" } },
  { id: 900005, priority: 1, action: { type: "block" }, condition: { requestDomains: ["redirectingat.com"] } },
];

// A background page with the test rules and one open tab (id 1) at PAGE.
async function world(extra = {}) {
  const local = Object.assign({ settings: structuredClone(SETTINGS), siteOverrides: {} }, extra.local || {});
  const w = loadFirefoxBackground(Object.assign({ worker: false, rulesetList: [] }, extra, { local }));
  await w.platform.ready;
  await w.popups.ready;
  await w.platform.facade.updateDynamicRules({ addRules: RULES });
  w.openTab({ id: 1, url: extra.pageUrl || PAGE }, true);
  return w;
}
let nextTab = 2;
// The page in tab 1 opens a new tab at `url`. Returns { id, answer }: the
// tab's id and the answer to its first request.
async function popup(w, url, o = {}) {
  const id = nextTab++;
  w.openTab(Object.assign({ id, windowId: o.windowId || 1 }, o.noOpener ? {} : { openerTabId: o.opener || 1 }));
  const details = { url, type: "main_frame", tabId: id, frameId: 0, requestId: "r" + id };
  if (o.originUrl !== null) details.originUrl = o.originUrl || PAGE;
  const answer = await w.request(details);
  await w.idle();
  return { id, answer };
}
// What firefox/src/gestures.js sends for a click in tab 1.
function gesture(w, kind, links, o = {}) {
  return w.send({ source: "adgecko-fx", type: "gesture", kind, links: links || [] }, {
    id: w.api.runtime.id, frameId: o.frameId || 0, url: o.url || PAGE, tab: { id: o.tabId || 1, url: o.tabUrl || PAGE },
  });
}
const closed = (w, p) => w.closedTabs.includes(p.id);

Deno.test("firefox popups: the empty tab of a pop-up that the lists block is closed; a page somebody typed is only blocked", async () => {
  const w = await world();
  const p = await popup(w, "https://landing.example/win");
  assert(blocked(p.answer), "the lists block the page");
  assert(closed(w, p), "the empty tab is closed");
  assert(w.popups.status().closed.listed === 1, "counted: " + JSON.stringify(w.popups.status()));
  const st = await w.send({ source: "adgecko-fx", type: "status" });
  assert(st && st.popups && st.popups.ready === true && st.popups.closed.listed === 1 && st.popups.error === null, "the add-on's status has the counters: " + JSON.stringify(st && st.popups));
  // The same address, typed into a new tab: no page asked for it.
  const typed = await popup(w, "https://landing.example/win", { originUrl: null, noOpener: true });
  assert(blocked(typed.answer) && !closed(w, typed), "a typed address: blocked, the tab stays");
  // And in a tab that is not new: an ordinary link to it.
  const r = await w.request({ url: "https://landing.example/win", type: "main_frame", tabId: 1, frameId: 0, originUrl: PAGE, requestId: "old" });
  await w.idle();
  assert(blocked(r) && !w.closedTabs.includes(1), "the page's own tab is never closed");
});

Deno.test("firefox popups: a pop-up that is redirected to a blocked page is closed; a later page of the same tab is not judged", async () => {
  const w = await world();
  const p = await popup(w, "https://hop.example/go");
  assert(!blocked(p.answer) && !closed(w, p), "the first address is an ordinary one");
  // The server redirects: the same request, the next address.
  const hop = await w.request({ url: "https://landing.example/win", type: "main_frame", tabId: p.id, frameId: 0, originUrl: PAGE, requestId: "r" + p.id });
  await w.idle();
  assert(blocked(hop) && closed(w, p), "the redirect of a still empty tab: closed");
  // Another new tab loads a page; that page then goes to a blocked address.
  const q = await popup(w, "https://blog.example/post");
  const next = await w.request({ url: "https://landing.example/win", type: "main_frame", tabId: q.id, frameId: 0, originUrl: "https://blog.example/post", requestId: "second" });
  await w.idle();
  assert(blocked(next) && !closed(w, q), "a tab that shows a page keeps it");
});

Deno.test("firefox popups: a click on plain page content that opens another site is closed, whatever opened the tab", async () => {
  const w = await world();
  await gesture(w, "plain");
  const p = await popup(w, "https://casino.example/welcome");
  assert(blocked(p.answer) && closed(w, p), "another site from a click on plain content: stopped and closed");
  assert(w.popups.status().closed.popunder === 1, "counted: " + JSON.stringify(w.popups.status()));
  await gesture(w, "plain");
  const own = await popup(w, "https://shop.news.example/cart");
  assert(!blocked(own.answer) && !closed(w, own), "the site's own page opens");
  await gesture(w, "plain");
  const login = await popup(w, "https://accounts.google.com/o/oauth2/auth");
  assert(!blocked(login.answer) && !closed(w, login), "a sign-in window opens");
});

Deno.test("firefox popups: a click on a link, a button, a middle click or a key press opens its tab", async () => {
  const w = await world();
  await gesture(w, "link", ["casino.example"]);
  const link = await popup(w, "https://casino.example/welcome");
  assert(!blocked(link.answer) && !closed(w, link), "a link to that site, clicked: opens");
  await gesture(w, "control");
  const button = await popup(w, "https://partner.example/offer");
  assert(!blocked(button.answer) && !closed(w, button), "a button that opens an ordinary site: opens");
  await gesture(w, "other");
  const middle = await popup(w, "https://casino.example/welcome");
  assert(!blocked(middle.answer) && !closed(w, middle), "not a plain left click: opens");
  // No click known at all (the page has pop-ups allowed in Firefox).
  const w2 = await world();
  const none = await popup(w2, "https://casino.example/welcome");
  assert(!blocked(none.answer) && !closed(w2, none), "no click known: not judged as a click on plain content");
});

Deno.test("firefox popups: an old click does not count", async () => {
  const w = await world();
  w.popups.timing.gestureMs = 60;
  await gesture(w, "plain");
  await settle(120);
  const p = await popup(w, "https://casino.example/welcome");
  assert(!blocked(p.answer) && !closed(w, p), "a click older than the limit is forgotten");
});

Deno.test("firefox popups: a pop-up to an ad site is closed after a click on a button or on the site's own link", async () => {
  const w = await world();
  await gesture(w, "control");
  const a = await popup(w, "https://serve.adnet.example/click?z=1");
  assert(blocked(a.answer) && closed(w, a), "button click, ad site: stopped and closed");
  await gesture(w, "link", ["news.example"]);
  const b = await popup(w, "https://adnet.example/");
  assert(blocked(b.answer) && closed(w, b), "the site's own link navigates, a script opens the ad site: closed");
  await gesture(w, "link", []);
  const c = await popup(w, "https://adnet.example/");
  assert(blocked(c.answer) && closed(w, c), "a link with no address of its own (javascript:): closed");
  assert(w.popups.status().closed.adsite === 3, "counted: " + JSON.stringify(w.popups.status()));
});

Deno.test("firefox popups: what a person opens on purpose stays open, also when the lists know the host", async () => {
  const w = await world();
  // A link to the ad host itself, clicked.
  await gesture(w, "link", ["serve.adnet.example"]);
  const link = await popup(w, "https://serve.adnet.example/click?z=1");
  assert(!blocked(link.answer) && !closed(w, link), "a clicked link to that host");
  // A link to another site that a script rewrote at the click (a link tracker).
  await gesture(w, "link", ["store.example"]);
  const rewritten = await popup(w, "https://adnet.example/out?to=store.example");
  assert(!blocked(rewritten.answer) && !closed(w, rewritten), "an outbound link that goes through another host");
  // A redirector that is blocked as a third party only: a deal button.
  await gesture(w, "control");
  const deal = await popup(w, "https://www.affiliate.example/click-1-2");
  assert(!blocked(deal.answer) && !closed(w, deal), "an affiliate redirector with a site of its own");
  await gesture(w, "control");
  const shop = await popup(w, "https://shop.example/pixel/landing");
  assert(!blocked(shop.answer) && !closed(w, shop), "a real site with one blocked path");
  // The affiliate redirector that the lists block whole, but the navigation table exempts.
  await gesture(w, "control");
  const skim = await popup(w, "https://go.redirectingat.com/?id=1");
  assert(!blocked(skim.answer) && !closed(w, skim), "a navigation-exempt host");
  // No click known: a restored or re-opened tab is not a pop-up.
  const w2 = await world();
  const restored = await popup(w2, "https://adnet.example/");
  assert(!blocked(restored.answer) && !closed(w2, restored), "no click known: the ad site rule does not apply");
});

Deno.test("firefox popups: off with the master switch, on an allowed site, with pop-ups allowed on the site, and on a stream site", async () => {
  const cases = [
    ["master switch off", { settings: { v: 2, enabled: false, features: {} } }, PAGE],
    ["Allow this site", { siteOverrides: { "news.example": { enabled: false } } }, PAGE],
    ["pop-ups allowed on this site", { siteOverrides: { "news.example": { features: { guardPopups: false } } } }, PAGE],
    ["pop-up guard off everywhere", { settings: { v: 2, enabled: true, features: { guardPopups: false } } }, PAGE],
    ["a stream site", {}, "https://www.twitch.tv/somechannel"],
  ];
  for (const [name, local, pageUrl] of cases) {
    const w = await world({ local, pageUrl });
    await gesture(w, "plain", [], { url: pageUrl, tabUrl: pageUrl });
    const p = await popup(w, "https://casino.example/welcome", { originUrl: pageUrl });
    assert(!blocked(p.answer) && !closed(w, p), name + ": the click rule is off");
    await gesture(w, "control", [], { url: pageUrl, tabUrl: pageUrl });
    const a = await popup(w, "https://adnet.example/", { originUrl: pageUrl });
    assert(!blocked(a.answer) && !closed(w, a), name + ": the ad site rule is off");
    const l = await popup(w, "https://landing.example/win", { originUrl: pageUrl });
    assert(blocked(l.answer) && !closed(w, l), name + ": a blocked page stays as Firefox shows it");
  }
  // The switch of the page in the address bar counts for its frames too.
  const w = await world({ local: { siteOverrides: { "news.example": { features: { guardPopups: false } } } } });
  await gesture(w, "plain", [], { url: "https://frame.example/ad", frameId: 7 });
  const p = await popup(w, "https://casino.example/welcome", { originUrl: "https://frame.example/ad" });
  assert(!blocked(p.answer) && !closed(w, p), "a frame of the page with pop-ups allowed");
  // Network blocking off on the site: the lists do not speak there.
  const w3 = await world({ local: { siteOverrides: { "news.example": { features: { network: false } } } } });
  await gesture(w3, "control");
  const a3 = await popup(w3, "https://adnet.example/");
  assert(!blocked(a3.answer) && !closed(w3, a3), "lists off on this site: the ad site rule is off");
});

Deno.test("firefox popups: where the blocker is off, a new tab is not held back for a click report", async () => {
  const cases = [
    ["master switch off", { settings: { v: 2, enabled: false, features: {} } }, PAGE],
    ["pop-ups allowed on this site", { siteOverrides: { "news.example": { features: { guardPopups: false } } } }, PAGE],
    ["a stream site", {}, "https://www.twitch.tv/somechannel"],
  ];
  for (const [name, local, pageUrl] of cases) {
    const w = await world({ local, pageUrl });
    // Waits that this test would notice.
    w.popups.timing.settleMs = 4000;
    w.popups.timing.waitMs = 4000;
    const t0 = performance.now();
    const p = await popup(w, "https://partner.example/offer", { originUrl: pageUrl });
    const ms = Math.round(performance.now() - t0);
    assert(!blocked(p.answer) && !closed(w, p), name + ": the tab opens");
    assert(ms < 2000, name + ": the answer came at once, not after the wait for a click report (" + ms + " ms)");
  }
  // And where no click can change the answer: the site's own page, a sign-in window.
  const w = await world();
  w.popups.timing.settleMs = 4000;
  w.popups.timing.waitMs = 4000;
  for (const url of ["https://shop.news.example/cart", "https://accounts.google.com/o/oauth2/auth"]) {
    const t0 = performance.now();
    const p = await popup(w, url);
    const ms = Math.round(performance.now() - t0);
    assert(!blocked(p.answer) && !closed(w, p) && ms < 2000, url + ": opens at once (" + ms + " ms)");
  }
});

Deno.test("firefox popups: the settings count from the moment they change", async () => {
  const w = await world();
  await w.api.storage.local.set({ siteOverrides: { "news.example": { features: { guardPopups: false } } } });
  await w.idle();
  await gesture(w, "plain");
  const p = await popup(w, "https://casino.example/welcome");
  assert(!blocked(p.answer) && !closed(w, p), "allowed after the change");
  await w.api.storage.local.set({ siteOverrides: {} });
  await w.idle();
  await gesture(w, "plain");
  const q = await popup(w, "https://casino.example/welcome");
  assert(blocked(q.answer) && closed(w, q), "blocked again");
});

Deno.test("firefox popups: a pop-up window is found by the page that opened it, and the last window is never closed", async () => {
  const w = await world();
  // window.open with a size: a new window, and Firefox names no opener tab.
  await gesture(w, "plain");
  const win = await popup(w, "https://casino.example/welcome", { noOpener: true, windowId: 2 });
  assert(blocked(win.answer) && closed(w, win), "the pop-up window is closed");
  // The only tab of the only window: stopped, but Firefox stays open.
  const solo = loadFirefoxBackground({ worker: false, rulesetList: [], local: { settings: structuredClone(SETTINGS), siteOverrides: {} } });
  await solo.platform.ready;
  await solo.popups.ready;
  await solo.platform.facade.updateDynamicRules({ addRules: RULES });
  solo.openTab({ id: 50, windowId: 9 });
  const r = await solo.request({ url: "https://landing.example/win", type: "main_frame", tabId: 50, frameId: 0, originUrl: PAGE, requestId: "solo" });
  await solo.idle();
  assert(blocked(r) && solo.closedTabs.length === 0, "the last tab of the last window stays");
});

Deno.test("firefox popups: a click in the new tab makes it the person's own; a closed tab is forgotten", async () => {
  const w = await world();
  const id = 300;
  w.openTab({ id, openerTabId: 1 });
  await gesture(w, "control", [], { tabId: id, tabUrl: "about:blank", url: "about:blank" });
  const r = await w.request({ url: "https://landing.example/win", type: "main_frame", tabId: id, frameId: 0, originUrl: PAGE, requestId: "own" });
  await w.idle();
  assert(blocked(r) && !w.closedTabs.includes(id), "after a click inside it, the tab is not a fresh pop-up");
  w.openTab({ id: 301, openerTabId: 1 });
  w.removeTab(301);
  assert(w.popups.status().pending === 0, "nothing kept for closed tabs: " + JSON.stringify(w.popups.status()));
});

Deno.test("firefox popups: only a content script of this add-on reports clicks, and only what the blocker reads", async () => {
  const w = await world();
  // Another add-on, a page of this add-on, a message with no tab: ignored.
  await w.send({ source: "adgecko-fx", type: "gesture", kind: "plain", links: [] }, { id: "other@addon", url: PAGE, tab: { id: 1, url: PAGE } });
  await w.send({ source: "adgecko-fx", type: "gesture", kind: "plain", links: [] }, { id: w.api.runtime.id, url: ORIGIN + "/src/popup.html" });
  await w.send({ source: "adgecko-fx", type: "gesture", kind: "everything", links: [] }, { id: w.api.runtime.id, url: PAGE, tab: { id: 1, url: PAGE } });
  const p = await popup(w, "https://casino.example/welcome");
  assert(!blocked(p.answer) && !closed(w, p), "none of them counts as a click");
  // Link hosts: host names only. Anything else in the list is dropped.
  await gesture(w, "link", ["https://adnet.example/path?x=1", 7, "a b", "UPPER.Example."]);
  assert(w.popups.status().gestures === 1, "one tab has a click: " + JSON.stringify(w.popups.status()));
  const q = await popup(w, "https://upper.example/");
  assert(!blocked(q.answer) && !closed(w, q), "a cleaned host name counts");
  await gesture(w, "link", ["https://adnet.example/path?x=1"]);
  const notHost = await popup(w, "https://adnet.example/");
  assert(blocked(notHost.answer) && closed(w, notHost), "an address is not a host name: the link explains nothing");
  // And a few at most: the fifth is not read.
  await gesture(w, "link", ["a.news.example", "b.news.example", "c.news.example", "d.news.example", "adnet.example"]);
  const fifth = await popup(w, "https://adnet.example/");
  assert(blocked(fifth.answer) && closed(w, fifth), "the fifth host is not kept");
});

Deno.test("firefox popups: a click report that comes a moment after the request still counts", async () => {
  const w = await world();
  const id = 400;
  w.openTab({ id, openerTabId: 1 });
  const answer = w.request({ url: "https://casino.example/welcome", type: "main_frame", tabId: id, frameId: 0, originUrl: PAGE, requestId: "late" });
  await gesture(w, "plain");
  assert(blocked(await answer), "the request waited for the report");
  await until(() => w.closedTabs.includes(id), "the tab is closed");
});

Deno.test("firefox popups: a closed pop-up shows the dot on the page that opened it", async () => {
  const local = { settings: structuredClone(SETTINGS), siteOverrides: {} };
  const w = loadFirefoxBackground({ local });
  await w.platform.ready;
  await w.popups.ready;
  await settle();
  w.openTab({ id: 1, url: PAGE }, true);
  await gesture(w, "plain");
  const p = await popup(w, "https://casino.example/welcome");
  assert(blocked(p.answer) && closed(w, p), "closed");
  await until(() => w.button.badge.some((b) => b.tabId === 1 && b.text === " "), "the dot on tab 1");
  await until(() => w.session.tabSignals && w.session.tabSignals[1] && w.session.tabSignals[1].kind === "popup", "the popup can say what happened");
});

Deno.test("firefox popups: the allowed destinations are those of the page guard", () => {
  const guard = {};
  new Function(`${unwrapMain(guardSource)}\nreturn installPopupGuard;`)()(guard);
  const w = loadFirefoxBackground({ worker: false, rulesetList: [] });
  assert(JSON.stringify(w.popups.ALLOWED_DESTINATIONS) === JSON.stringify(guard.ALLOWED_DESTINATIONS), "firefox/src/popups.js has another list than src/guards/popups.js");
  assert(!/https?:\/\/(?!\*)[a-z0-9.-]+\.[a-z]{2,}/i.test(popupsSource.replace(/\/\/.*$/gm, "")), "no web address in code");
});

Deno.test("firefox popups: a pop-up opened from a blob:http(s) document keeps its pending entry and is closed", async () => {
  const blobPage = "blob:https://news.example/550e8400-e29b-41d4-a716-446655440000";
  const w = await world({ pageUrl: blobPage });
  const listed = await popup(w, "https://landing.example/win", { originUrl: blobPage });
  assert(blocked(listed.answer) && closed(w, listed), "listed pop-up from blob:https is closed");
  await gesture(w, "plain", [], { url: blobPage, tabUrl: blobPage });
  const under = await popup(w, "https://casino.example/welcome", { originUrl: blobPage });
  assert(blocked(under.answer) && closed(w, under), "popunder from blob:https is closed");
  // Non-http(s) blob:null origin still drops the pending entry.
  const blank = await popup(w, "https://landing.example/win", { originUrl: "blob:null/abc" });
  assert(blocked(blank.answer) && !closed(w, blank), "blob:null origin is not tracked as a web opener");
});
