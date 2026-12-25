// The user's choices in the Firefox script control (firefox/src/scripts.js):
// what "Remove" takes away, which choice wins when two disagree, and what the
// address-bar button and the panel say on a strict page. The cases come from
// an outside review of 0.3.27. UNVERIFIED in a real Firefox.
import { loadFirefoxBackground, ORIGIN, settle } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const blocked = (r) => !!(r && r.cancel === true);
const PAGE = "https://news.example/article";
const script = (url, extra) => Object.assign({ url, type: "script", originUrl: PAGE, documentUrl: PAGE }, extra);
const PANEL = { id: "@adgecko.test", url: ORIGIN + "/fx/scripts.html" };
const SETTINGS = { id: "@adgecko.test", url: ORIGIN + "/fx/scripts-settings.html" };

async function load(fxScripts, extra = {}) {
  const local = Object.assign({ settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} }, extra.local || {});
  if (fxScripts) local.fxScripts = fxScripts;
  const w = loadFirefoxBackground(Object.assign({}, extra, { local }));
  await w.platform.ready;
  await w.scripts.ready;
  await settle();
  return w;
}
const change = (w, c, sender = PANEL) => w.send({ source: "adgecko-fx", type: "scripts-change", change: c, tabId: 1, url: PAGE }, sender);

Deno.test("firefox script choices: Remove on one host in the settings page keeps the other hosts of the same site, in both lists", async () => {
  const w = await load({ v: 1, mode: "balanced", allowEverywhere: ["static.shop.example", "cdn.shop.example", "shop.example.org"], blockEverywhere: ["ads.shop.example"] });
  const res = await change(w, { op: "forget", host: "static.shop.example", scope: "everywhere" }, SETTINGS);
  assert(res.ok, JSON.stringify(res));
  assert(res.config.allowEverywhere.join() === "cdn.shop.example,shop.example.org", "allow: " + res.config.allowEverywhere.join());
  assert(res.config.blockEverywhere.join() === "ads.shop.example", "block: " + res.config.blockEverywhere.join());
});

// Until 2026-12-23 the panel showed what happened when the page was loaded, so a row
// stayed under "Blocked" after Allow, with the same button (seen in Firefox 162).
Deno.test("firefox script choices: the panel's list follows a choice at once, and says that the page is older", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  await w.request({ url: PAGE, type: "main_frame" });
  for (const url of ["https://cdn.widgets.example/w.js", "https://www.google.com/recaptcha/api.js", "https://news.example/app.js"]) await w.request(script(url));
  const see = (v, host) => { const i = v.items.find((x) => x.host === host); return (i.block ? "blocked " : "runs ") + i.reason; };
  const view = async () => w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: PAGE }, PANEL);
  const first = await view();
  assert(see(first, "cdn.widgets.example") === "blocked blocked" && see(first, "www.google.com") === "runs service" && !first.stale, JSON.stringify(first.items));
  assert(!JSON.stringify(first.items).includes("w.js"), "the panel gets hosts, not addresses");
  const allowed = (await change(w, { op: "allow", site: "news.example", host: "widgets.example" })).view;
  assert(see(allowed, "cdn.widgets.example") === "runs rule" && allowed.stale === true, "allowed: " + JSON.stringify(allowed.items));
  assert((await view()).stale === true, "also when the panel is opened again before the reload");
  const back = (await change(w, { op: "forget", site: "news.example", host: "widgets.example" })).view;
  assert(see(back, "cdn.widgets.example") === "blocked blocked" && back.stale === false, "Undo: " + JSON.stringify(back.items));
  // A known service is known by its address too: without it, it would fall out of the list here.
  const strict = (await change(w, { op: "site-mode", site: "news.example", mode: "strict" })).view;
  assert(see(strict, "www.google.com") === "runs service" && see(strict, "news.example") === "blocked strict-own" && strict.stale === true, "strict: " + JSON.stringify(strict.items));
  const off = (await change(w, { op: "site-mode", site: "news.example", mode: "off" })).view;
  assert(see(off, "cdn.widgets.example") === "runs off", "off: " + JSON.stringify(off.items));
  // The button in the address bar still tells what the open page got.
  assert(/1 blocked/.test(w.pageButton.title[1] || ""), "the button: " + w.pageButton.title[1]);
});

Deno.test("firefox script choices: Undo of an allow for this tab leaves the other tabs and the other sites of the tab", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  await w.request({ url: PAGE, type: "main_frame" });
  const W = "https://cdn.widgets.example/w.js", O = "https://cdn.other-widgets.example/o.js";
  for (const [host, tabId] of [["widgets.example", 1], ["other-widgets.example", 1], ["widgets.example", 2]]) await change(w, { op: "allow", scope: "tab", site: "news.example", host, tabId });
  assert(!blocked(await w.request(script(W))) && !blocked(await w.request(script(W, { tabId: 2 }))), "allowed in both tabs");
  const res = await change(w, { op: "forget", scope: "tab", tabId: 1, site: "news.example", host: "widgets.example" });
  assert(res.ok, JSON.stringify(res));
  assert(blocked(await w.request(script(W))), "blocked again in this tab");
  assert(!blocked(await w.request(script(O))) && !blocked(await w.request(script(W, { tabId: 2 }))), "the others stay");
  assert(JSON.stringify(w.session.fxScriptsTemp || w.session).includes("other-widgets.example"), "kept for a restart of the background page: " + JSON.stringify(w.session));
});

Deno.test("firefox script choices: Undo in the panel (it names the site) still takes away an imported host of that site", async () => {
  const w = await load({ v: 1, mode: "balanced", allowEverywhere: ["ajax.widgets.example", "other.example"], blockEverywhere: ["bad.widgets.example"] });
  const res = await change(w, { op: "forget", site: "news.example", host: "widgets.example", scope: "everywhere" });
  assert(res.ok && res.config.allowEverywhere.join() === "other.example" && res.config.blockEverywhere.length === 0, JSON.stringify(res.config));
});

Deno.test("firefox script choices: Allow and For this tab work on a host that is blocked everywhere; the block stays for other sites", async () => {
  const w = await load({ v: 1, mode: "balanced", blockEverywhere: ["widgets.example"] });
  await w.request({ url: PAGE, type: "main_frame" });
  const W = "https://cdn.widgets.example/w.js";
  assert(blocked(await w.request(script(W))), "blocked everywhere first");
  const v = await w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: PAGE }, PANEL);
  assert(v.items.find((i) => i.host === "cdn.widgets.example").reason === "your-block", "the panel shows it as your block");
  // "For this tab"
  assert((await change(w, { op: "allow", scope: "tab", site: "news.example", host: "widgets.example", tabId: 1 })).ok, "tab allow saved");
  assert(!blocked(await w.request(script(W))), "For this tab: the script runs in this tab");
  assert(blocked(await w.request(script(W, { tabId: 7 }))), "another tab: still blocked");
  await change(w, { op: "forget-tab-rules" });
  assert(blocked(await w.request(script(W))), "blocked again without the tab rule");
  // "Allow" (this site)
  assert((await change(w, { op: "allow", site: "news.example", host: "widgets.example" })).ok, "site allow saved");
  assert(!blocked(await w.request(script(W))), "Allow: the script runs on this site");
  const OTHER = "https://blog.example/post";
  assert(blocked(await w.request(script(W, { originUrl: OTHER, documentUrl: OTHER, tabId: 3 }))), "another site: the block everywhere stays");
  assert(w.local.fxScripts.blockEverywhere.join() === "widgets.example", "the everywhere list is unchanged");
  // A block on this site still wins over an allow everywhere.
  const w2 = await load({ v: 1, mode: "balanced", allowEverywhere: ["widgets.example"], sites: { "news.example": { block: ["widgets.example"] } } });
  assert(blocked(await w2.request(script(W))), "this site's block wins over allowed everywhere");
});

Deno.test("firefox script choices: Allow everywhere on a site clears an imported block of one of its hosts (and Block everywhere an imported allow)", async () => {
  const w = await load({ v: 1, mode: "balanced", blockEverywhere: ["bad.widgets.example", "widgets.example.org"] });
  const W = "https://bad.widgets.example/w.js";
  assert(blocked(await w.request(script(W))), "blocked by the imported entry");
  const res = await change(w, { op: "allow", scope: "everywhere", host: "widgets.example" });
  assert(res.ok && res.config.blockEverywhere.join() === "widgets.example.org", "block list: " + res.config.blockEverywhere.join());
  assert(!blocked(await w.request(script(W))), "allowed everywhere now");
  const back = await change(w, { op: "block", scope: "everywhere", host: "widgets.example" });
  assert(back.ok && back.config.allowEverywhere.length === 0 && back.config.blockEverywhere.includes("widgets.example"), JSON.stringify(back.config));
  assert(blocked(await w.request(script(W))), "blocked everywhere again");
  // The same for the lists of one site.
  const w2 = await load({ v: 1, mode: "balanced", sites: { "news.example": { block: ["bad.widgets.example"] } } });
  assert((await change(w2, { op: "allow", site: "news.example", host: "widgets.example" })).ok, "saved");
  assert(!blocked(await w2.request(script(W))), "the site's older block of one host is gone");
});

Deno.test("firefox script choices: a strict page with inline scripts only shows the blocked icon and an item in the panel", async () => {
  const w = await load({ v: 1, mode: "strict" });
  await w.request({ url: PAGE, type: "main_frame" });
  assert(/scripts-on\.svg$/.test(w.pageButton.icon[1] || ""), "a controlled page shows the active icon at its start: " + w.pageButton.icon[1]);
  const r = await w.respond({ url: PAGE, type: "main_frame" }, "");
  assert((r.answer.responseHeaders || []).some((h) => /^content-security-policy$/i.test(h.name)), "the policy header is there");
  assert(/scripts-blocked\.svg$/.test(w.pageButton.icon[1] || ""), "the icon says blocked: " + w.pageButton.icon[1]);
  assert(/1 blocked/.test(w.pageButton.title[1] || ""), "the title counts it: " + w.pageButton.title[1]);
  const v = await w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: PAGE }, PANEL);
  const item = v.items.find((i) => i.type === "inline");
  assert(item && item.block && item.host === "news.example" && item.reason === "strict-own", "the panel lists the page's own scripts: " + JSON.stringify(v.items));
  // Allow from that row: no header after it.
  await change(w, { op: "allow", site: "news.example", host: item.site });
  await w.request({ url: PAGE, type: "main_frame" });
  const r2 = await w.respond({ url: PAGE, type: "main_frame" }, "");
  assert(!(r2.answer.responseHeaders || []).some((h) => /^content-security-policy$/i.test(h.name)), "no header after the allow");
  assert(/scripts-on\.svg$/.test(w.pageButton.icon[1] || ""), "and the icon is back to active");
});

Deno.test("firefox script choices: only a page of this add-on can change or read the choices (a sender without an address is refused)", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  const c = { op: "default-mode", mode: "off" };
  for (const sender of [{ id: "@adgecko.test" }, { id: "@adgecko.test", tab: { id: 1, url: PAGE } }, { id: "@adgecko.test", url: "moz-extension://ffffffff-0000-4000-8000-000000000000/x.html" }, { id: "@adgecko.test", tab: { id: 1, url: PAGE }, url: PAGE }]) {
    const res = await change(w, c, sender);
    assert(res === undefined, "refused: " + JSON.stringify(sender) + " -> " + JSON.stringify(res));
    assert((await w.send({ source: "adgecko-fx", type: "scripts-config" }, sender)) === undefined, "no config either");
  }
  assert(w.scripts.status().mode === "balanced", "the mode is unchanged");
  assert((await change(w, c, PANEL)).ok, "the panel can");
});
