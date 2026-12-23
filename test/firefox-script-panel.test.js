// The panel of the address-bar button of the Firefox build, in the picked design of
// 2026-12-23 (docs/design/README.md): firefox/src/scripts.html with its real script.
// The rules behind it are tested in test/firefox-scripts.test.js.
import { openFxPage } from "./fixtures/fx-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
const json = JSON.stringify;

const ITEMS = [
  { site: "news.example", host: "news.example", type: "script", doc: "news.example", block: false, reason: "own", n: 4 },
  { site: "widgets.example", host: "cdn.widgets.example", type: "script", doc: "news.example", block: true, reason: "blocked", n: 2 },
  { site: "widgets.example", host: "api.widgets.example", type: "script", doc: "news.example", block: true, reason: "blocked", n: 1 },
  { site: "clipview.example", host: "clipview.example", type: "sub_frame", doc: "news.example", block: true, reason: "blocked", n: 1 },
  { site: "news-static.example", host: "news-static.example", type: "script", doc: "news.example", block: false, reason: "owner", n: 1 },
  { site: "pay.example", host: "js.pay.example", type: "script", doc: "news.example", block: false, reason: "service", group: "payment", n: 1 },
  { site: "ads.example", host: "ads.example", type: "script", doc: "news.example", block: true, reason: "list", n: 9 },
];
const view = (more = {}) => ({ top: "news.example", site: "news.example", defaultMode: "balanced", siteMode: null, mode: "balanced", why: null, items: ITEMS, rules: { allow: [], block: [], tab: [] }, ...more });

// A background page that keeps the changes: an allow or a block of one site.
function open(more = {}, { fail = "" } = {}) {
  const v = view(more);
  return openFxPage("scripts.html", "scripts-panel.js", {
    answer(m) {
      if (m.type === "scripts-view") return v;
      if (fail) return { ok: false, error: fail };
      const c = m.change;
      if (c.op === "site-mode") { v.siteMode = c.mode; v.mode = c.mode || v.defaultMode; }
      if (c.op === "allow") v.items = v.items.map((i) => (i.site === c.host ? { ...i, block: false, reason: c.scope === "tab" ? "tab" : "rule" } : i));
      if (c.op === "forget") v.items = v.items.map((i) => (i.site === c.host ? { ...i, block: true, reason: "blocked" } : i));
      return { ok: true, config: {}, view: v };
    },
  });
}

Deno.test("script panel: the site, its mode in plain words, and what is blocked, each name on a line of its own", async () => {
  const p = await open();
  assert(p.el.host.textContent === "news.example", "the site");
  assert(p.radio("default").checked && p.el["default-label"].textContent === "Default (balanced)", "the mode: " + p.el["default-label"].textContent);
  assert(p.el["mode-note"].textContent === "This site's own scripts run. Others need your OK.", p.el["mode-note"].textContent);
  assert(p.el["blocked-title"].textContent === "Blocked (2)", p.el["blocked-title"].textContent);
  const rows = p.rows("blocked");
  assert(json(rows.map((r) => [r.name, r.what])) === json([["clipview.example", "1 embedded frame"], ["widgets.example", "3 scripts"]]), json(rows.map((r) => [r.name, r.what])));
  for (const r of rows) {
    assert(json(r.buttons.map((b) => b.textContent)) === '["Allow","This tab"]', "buttons: " + r.buttons.map((b) => b.textContent));
    assert(r.buttons.every((b) => b.attrs["aria-label"].startsWith(b.textContent) && b.attrs["aria-label"].includes(r.name)), "a screen reader hears for which site");
    assert(r.buttons.every((b) => /\bsecondary\b/.test(b.className)), "no row has a filled button: that one is for the next step");
  }
  // The single hosts are a detail for the mouse.
  assert(rows[1].li.title === "cdn.widgets.example, api.widgets.example" && !rows[0].li.title, "hosts: " + rows[1].li.title);
  assert(!p.shown("blocked-empty") && !p.shown("reload"), "nothing else yet");
});

Deno.test("script panel: allowed scripts and the filter lists' blocks are folded, with the reason", async () => {
  const p = await open();
  assert(/<details id="allowed-fold"(?![^>]*\bopen\b)/.test(p.page) && /<details id="lists-fold"(?![^>]*\bopen\b)/.test(p.page), "folded");
  assert(p.el["allowed-title"].textContent === "Allowed (2)" && p.el["lists-title"].textContent === "Blocked by the filter lists (1)", "counts");
  const rows = p.rows("allowed");
  assert(json(rows.map((r) => [r.name, r.what, r.buttons.map((b) => b.textContent)])) === json([
    ["news-static.example", "Same owner as this site", ["Block"]], ["pay.example", "Known service: payment", ["Block"]],
  ]), json(rows.map((r) => [r.name, r.what])));
  const lists = p.rows("lists");
  assert(lists.length === 1 && lists[0].name === "ads.example" && !lists[0].buttons.length && !lists[0].what, "a name is enough there, and an allow cannot lift it");
});

Deno.test("script panel: Allow moves the site to the allowed ones, and the next step is the reload", async () => {
  const p = await open();
  const [clip, widgets] = p.rows("blocked");
  await p.press(clip.buttons[0]);
  assert(json(p.sent.at(-1).change) === json({ op: "allow", site: "news.example", host: "clipview.example" }), json(p.sent.at(-1)));
  assert(p.el["blocked-title"].textContent === "Blocked (1)" && p.el["allowed-title"].textContent === "Allowed (3)", "moved");
  assert(p.rows("allowed").some((r) => r.name === "clipview.example" && r.what === "Allowed by you" && r.buttons[0].textContent === "Undo"), "with a way back");
  assert(p.shown("reload") && p.el.said.textContent === "clipview.example is allowed. Reload the page to use it.", "said: " + p.el.said.textContent);
  // The keyboard goes on to the next blocked site, then to the reload.
  assert(p.document.activeElement === p.rows("blocked")[0].buttons[0] && p.rows("blocked")[0].name === widgets.name, "focus on the next row");
  await p.press(p.rows("blocked")[0].buttons[1]);
  assert(p.sent.at(-1).change.scope === "tab" && p.sent.at(-1).change.tabId === 7, "for this tab: " + json(p.sent.at(-1).change));
  const tab = p.rows("allowed").find((r) => r.name === "widgets.example");
  assert(tab.what === "Allowed for this tab" && json(tab.buttons.map((b) => b.textContent)) === '["Undo"]', "with a way back too");
  assert(p.shown("blocked-empty") && p.document.activeElement === p.el.reload, "focus on the reload after the last one");
  await p.press(p.el.reload);
  assert(json(p.reloaded) === "[7]" && p.closed === 1, "the page is loaded again and the panel closes");
});

Deno.test("script panel: Undo of an allow for this tab takes back that one only", async () => {
  const p = await open({ items: [{ ...ITEMS[1], block: false, reason: "tab" }] });
  await p.press(p.rows("allowed")[0].buttons[0]);
  assert(json(p.sent.at(-1).change) === json({ op: "forget", scope: "tab", tabId: 7, site: "news.example", host: "widgets.example" }), json(p.sent.at(-1).change));
});

Deno.test("script panel: Undo of an own allow", async () => {
  const p = await open({ items: [{ ...ITEMS[1], block: false, reason: "rule" }] });
  const row = p.rows("allowed")[0];
  await p.press(row.buttons[0]);
  assert(json(p.sent.at(-1).change) === json({ op: "forget", scope: "site", site: "news.example", host: "widgets.example" }), json(p.sent.at(-1).change));
  assert(p.el.said.textContent === "widgets.example is back to the rule of this site. Reload the page to use it.", p.el.said.textContent);
});

Deno.test("script panel: an own block says so and can be lifted in all three ways", async () => {
  const p = await open({ items: [{ ...ITEMS[1], reason: "your-block" }, { site: "news.example", host: "news.example", type: "inline", doc: "news.example", block: true, reason: "strict-own", n: 1 }] });
  const rows = p.rows("blocked");
  assert(rows[1].what === "2 scripts, blocked by you" && json(rows[1].buttons.map((b) => b.textContent)) === '["Allow","This tab","Undo"]', rows[1].what);
  assert(rows[0].what === "This site's own scripts", "strict: " + rows[0].what);
});

Deno.test("script panel: opened again before the reload, it still offers the reload", async () => {
  assert((await open({ stale: true })).shown("reload"), "the page is older than the choice");
});

Deno.test("script panel: another mode for this site is a change too", async () => {
  const p = await open();
  await p.pick("strict");
  assert(json(p.sent.at(-1).change) === json({ op: "site-mode", site: "news.example", mode: "strict" }), json(p.sent.at(-1).change));
  assert(p.el["mode-note"].textContent === "No script runs until you allow it." && p.shown("reload"), "strict");
  await p.pick("off");
  assert(p.el["mode-note"].textContent === "All scripts run, except ads and known bad sites.", "off: the filter lists still block");
  // "Scripts: Off" read as "no scripts run".
  assert(/<h1>Script control<\/h1>/.test(p.page), "the title says what is off");
  assert(!p.shown("blocked-card") && !p.shown("allowed-fold") && p.shown("lists-fold"), "with nothing to allow, only the filter lists' blocks stay");
  await p.pick("default");
  assert(p.sent.at(-1).change.mode === null && p.shown("blocked-card"), "back to the default");
});

Deno.test("script panel: where it cannot act it says why and shows nothing else", async () => {
  for (const [why, words] of [
    ["page", "Scripts are controlled on websites only."],
    ["starting", "Adgecko is starting. Open this again in a moment."],
    ["stream", "Scripts are not controlled on Twitch, YouTube and Kick."],
    ["master", "Ad blocking is off, so all scripts run."],
    ["allowed", "You allowed this site, so all scripts run."],
  ]) {
    const p = await open({ why, items: [], top: why === "page" ? "" : "news.example" });
    assert(p.el.status.textContent === words, why + ": " + p.el.status.textContent);
    assert(!p.shown("control") && p.shown("settings"), why + ": only the way to the settings");
  }
});

Deno.test("script panel: a change that was not saved is said, and nothing moves", async () => {
  const p = await open({}, { fail: "blogs.example is a shared platform: choose the sites under it one by one" });
  await p.press(p.rows("blocked")[0].buttons[0]);
  assert(p.el.status.textContent === "Not saved: blogs.example is a shared platform: choose the sites under it one by one", p.el.status.textContent);
  assert(p.rows("blocked").length === 2 && !p.shown("reload"), "as before");
  assert(p.document.activeElement === p.rows("blocked")[0].buttons[0], "the button keeps the focus");
});

Deno.test("script panel: the way to the settings of all sites", async () => {
  const p = await open();
  await p.press(p.el.settings);
  assert(p.opened[0] === "moz-extension://x/fx/scripts-settings.html" && p.closed === 1, json(p.opened));
});
