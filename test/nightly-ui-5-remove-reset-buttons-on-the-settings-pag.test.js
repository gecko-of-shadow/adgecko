// Remove / Reset buttons must survive re-renders so keyboard focus is not thrown to the page start.
import { openSettings } from "./fixtures/settings-page.js";

function assert(c, l) { if (!c) throw new Error(l); }

Deno.test("an unrelated storage write keeps the Remove / Reset buttons, so keyboard focus stays", async () => {
  const p = await openSettings({
    settings: { v: 1, enabled: true, features: {} },
    threatAllowDomains: ["a.example", "b.example"],
    siteOverrides: { "news.example": { enabled: false }, "shop.example": { enabled: false } },
  });
  const before = p.rows().map((r) => r.button);
  assert(before.length === 4, "list built: " + before.length);
  before[2].focus();
  await p.write({ generalListStatus: "Lists updated." });
  await p.write({ feedState: { text: "Threat feed: up to date." } });
  const after = p.rows().map((r) => r.button);
  assert(after.length === 4 && after.every((b, i) => b === before[i]),
    "a list-status write rebuilt the list; the focused button was thrown away");
  assert(p.document.activeElement === before[2], "the focus moved");
});

Deno.test("a change on one site keeps the focus on its button and every other button in place", async () => {
  const p = await openSettings({
    settings: { v: 1, enabled: true, features: {} },
    siteOverrides: { "news.example": { enabled: false }, "shop.example": { enabled: false } },
  });
  const [news, shop] = p.rows().map((r) => r.button);
  news.focus();
  await p.press(news);
  assert(!("news.example" in (p.storage.siteOverrides || {})), "entry removed");
  const after = p.rows().map((r) => r.button);
  // Since 2026-12-23 the row stays and offers Undo.
  assert(after.length === 2 && after[0] === news && after[1] === shop, "the list was rebuilt and the focus went to the page start");
  assert(p.document.activeElement === news && news.textContent === "Undo", "the focus stays: " + news.textContent);
});
