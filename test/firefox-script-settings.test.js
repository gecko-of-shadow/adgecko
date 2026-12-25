// The settings page of the script control (firefox/src/scripts-settings.html) with
// its real script: the default mode in plain words, the rules of each site, and the
// import of a NoScript backup. The rules behind it: test/firefox-scripts.test.js.
import { openFxPage } from "./fixtures/fx-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
const json = JSON.stringify;
const CONFIG = {
  mode: "balanced",
  sites: { "news.example": { mode: "strict", allow: ["widgets.example", "clipview.example"], block: ["track.example"] }, "forum.example": { allow: ["images.example"] } },
  allowEverywhere: ["player.example"], blockEverywhere: ["bad.example"],
};
const open = (answers = {}, config = CONFIG) => {
  const cfg = structuredClone(config);
  return openFxPage("scripts-settings.html", "scripts-settings.js", {
    answer(m) {
      if (m.type === "scripts-config") return { config: cfg, status: {} };
      const c = m.change;
      if (answers[c.op]) return answers[c.op];
      if (c.op === "forget-site") delete cfg.sites[c.site];
      if (c.op === "forget") { cfg.allowEverywhere = cfg.allowEverywhere.filter((h) => h !== c.host); cfg.blockEverywhere = cfg.blockEverywhere.filter((h) => h !== c.host); }
      if (c.op === "default-mode") cfg.mode = c.mode;
      return { ok: true, config: cfg };
    },
  });
};

Deno.test("script settings: the default for every site says in one line what each mode does", async () => {
  const p = await open();
  assert(p.radio("balanced").checked && !p.radio("off").checked, "the default");
  const text = p.page.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  // The same words as in the panel (firefox/src/scripts-panel.js).
  for (const words of ["All scripts run, except ads and known bad sites.", "A site's own scripts run. Others need your OK.", "No script runs until you allow it."]) assert(text.includes(words), "missing: " + words);
  assert(/<summary[^>]*>What runs without asking<\/summary>/.test(p.page), "the exceptions are folded");
  await p.pick("strict");
  assert(json(p.sent.at(-1).change) === json({ op: "default-mode", mode: "strict" }) && p.el.status.textContent === "", "saved without a word");
});

Deno.test("script settings: each site with its own rules, in words, and Remove", async () => {
  const p = await open();
  const rows = p.rows("sites");
  assert(json(rows.map((r) => [r.name, r.what])) === json([
    ["forum.example", "Allowed: images.example"],
    ["news.example", "Strict. Allowed: widgets.example, clipview.example. Blocked: track.example"],
  ]), json(rows.map((r) => [r.name, r.what])));
  assert(rows[0].buttons[0].attrs["aria-label"] === "Remove: forum.example", "a screen reader hears which one");
  await p.press(rows[0].buttons[0]);
  assert(json(p.sent.at(-1).change) === json({ op: "forget-site", site: "forum.example" }) && p.rows("sites").length === 1, "removed");
  assert(p.document.activeElement === p.rows("sites")[0].buttons[0], "the keyboard goes on to the next row");
  await p.press(p.rows("sites")[0].buttons[0]);
  assert(p.shown("sites-empty") && p.document.activeElement === p.el["sites-title"], "and to the heading after the last one");
});

Deno.test("script settings: what is allowed or blocked on every site", async () => {
  const p = await open();
  assert(json(p.rows("everywhere").map((r) => [r.name, r.what])) === json([["player.example", "Allowed"], ["bad.example", "Blocked"]]), json(p.rows("everywhere").map((r) => [r.name, r.what])));
  await p.press(p.rows("everywhere")[1].buttons[0]);
  assert(json(p.sent.at(-1).change) === json({ op: "forget", host: "bad.example", scope: "everywhere", exact: true }), "that one entry only");
  const none = await open({}, { mode: "off", sites: {}, allowEverywhere: [], blockEverywhere: [] });
  assert(none.shown("sites-empty") && none.shown("everywhere-empty"), "empty lists say so");
});

Deno.test("script settings: the button for all tab choices says that it did something", async () => {
  const p = await open();
  await p.press(p.el["forget-tabs"]);
  assert(json(p.sent.at(-1).change) === json({ op: "forget-tab-rules" }) && p.el["tabs-said"].textContent === "Done. A tab follows once it is loaded again.", p.el["tabs-said"].textContent);
  const bad = await open({ "forget-tab-rules": { ok: false, error: "no storage" } });
  await bad.press(bad.el["forget-tabs"]);
  assert(!bad.el["tabs-said"].textContent && /Not saved/.test(bad.el.status.textContent), "nothing is claimed when it failed");
});

Deno.test("script settings: a change that was not saved is said", async () => {
  const p = await open({ "forget-site": { ok: false, error: "the disk is full" } });
  const row = p.rows("sites")[0];
  await p.press(row.buttons[0]);
  assert(p.el.status.textContent === "Not saved: the disk is full" && p.rows("sites").length === 2, p.el.status.textContent);
});

Deno.test("script settings: a NoScript import names what it did and can be undone", async () => {
  const result = { format: "noscript", addedAllow: ["one.example", "two.example"], addedBlock: ["bad2.example"], skipped: 1, skippedSamples: [{ entry: "about:blank", why: "not a website" }] };
  const p = await open({ "import-noscript": { ok: true, config: { ...CONFIG, importResult: result } }, "undo-import": { ok: true, config: CONFIG } });
  await p.press(p.el.import);
  assert(p.el["import-result"].textContent === "Choose a file or paste the text first.", "nothing to import");
  p.el.paste.value = "{}";
  await p.press(p.el.import);
  assert(p.el["import-result"].textContent === "From the NoScript backup: 2 sites now allowed everywhere, 1 site blocked everywhere. 1 entry skipped.", p.el["import-result"].textContent);
  assert(json(p.rows("import-list").map((r) => [r.name, r.what])) === json([["Allowed everywhere", "one.example, two.example"], ["Blocked everywhere", "bad2.example"], ["Skipped", "about:blank (not a website)"]]), "the list");
  assert(p.shown("import-details") && p.shown("import-undo"), "Undo is there");
  await p.press(p.el["import-undo"]);
  assert(json(p.sent.at(-1).change) === json({ op: "undo-import", allow: ["one.example", "two.example"], block: ["bad2.example"] }) && !p.shown("import-details"), "undone");
});
