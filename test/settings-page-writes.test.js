// WP-23 (review 2026-11-16), settings page: two changes that overlap a slow
// storage write must both be kept (item 3), and each list row button names
// its domain (item 8). Runs the real settings.js (fixtures/settings-page.js).
import { openSettings, settle, wait } from "./fixtures/settings-page.js";

function assert(c, l) { if (!c) throw new Error(l); }

Deno.test("WP-23.3: two quick switch changes during a slow write are both kept", async () => {
  const p = await openSettings({ settings: { v: 1, enabled: true, features: {} } }, { setMs: 30 });
  const a = p.box("guardClipboard"), b = p.box("cosmetic");
  assert(a.checked === true && b.checked === true, "both on at the start");
  a.checked = false;
  const pa = a.fire("change");
  await wait(10); // the second click, 10 ms later
  b.checked = false;
  const pb = b.fire("change");
  await Promise.all([pa, pb]);
  await wait(150);
  await settle();
  const f = p.storage.settings.features;
  assert(f.guardClipboard === false, "first change lost: guardClipboard = " + f.guardClipboard);
  assert(f.cosmetic === false, "second change lost: cosmetic = " + f.cosmetic);
  assert(a.checked === false && b.checked === false, "the boxes show what is stored");
});

Deno.test("WP-23.3: two quick Remove clicks both remove", async () => {
  const p = await openSettings({ settings: { v: 1, enabled: true, features: {} }, threatAllowDomains: ["a.com", "b.com", "c.com"] }, { setMs: 30 });
  const [ra, rb] = p.rows().map((r) => r.button);
  const one = ra.fire("click");
  await wait(10);
  const two = rb.fire("click");
  await Promise.all([one, two]);
  await wait(150);
  await settle();
  assert(JSON.stringify(p.storage.threatAllowDomains) === '["c.com"]', "allow list: " + JSON.stringify(p.storage.threatAllowDomains));
});

Deno.test("WP-23.8: each list button names its domain, also when the row changes", async () => {
  const p = await openSettings({
    settings: { v: 1, enabled: true, features: {} },
    threatAllowDomains: ["a.com", "b.com"],
    siteOverrides: { "x.com": { enabled: false }, "y.com": { features: { cosmetic: false, guardClipboard: false, guardPopups: false } }, "z.com": { features: { guardPopups: true } } },
  });
  const names = () => p.rows().map((r) => r.button.attrs["aria-label"]);
  assert(JSON.stringify(names()) === '["Remove a.com","Remove b.com","Block again x.com","Undo fix y.com","Reset z.com"]', "names: " + JSON.stringify(names()));
  await p.press(p.rows()[3].button);
  assert(names()[3] === "Undo y.com", "after Undo fix: " + JSON.stringify(names()));
});
