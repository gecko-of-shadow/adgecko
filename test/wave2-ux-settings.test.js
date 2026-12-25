// Wave 2, group ux: the settings page opened at #allow puts the cursor in the box
// for a site that is never blocked; a pasted address keeps only its domain; the
// list of sites uses plain words with Block again / Undo fix / Reset. Since
// 2026-12-23 both kinds of site stand in one list ("Your sites").
import { openSettings, settingsHtml, settingsSource, settle } from "./fixtures/settings-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
function assertEquals(a, b, l) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((l || "expected equal") + "\n" + x + "\n" + y);
}
const ON = { v: 1, enabled: true, features: {} };
const add = async (p, value) => {
  p.el["allow-domain"].value = value;
  await p.el["allow-form"].fire("submit");
  await settle();
};

Deno.test("settings.html#allow focuses the box and scrolls it into view", async () => {
  const p = await openSettings({ settings: ON }, { hash: "#allow" });
  assert(p.document.activeElement === p.el["allow-domain"], "cursor in the box");
  assert(p.el["allow-domain"].scrolled > 0, "scrolled into view");
});

Deno.test("without #allow nothing takes focus, and a later storage write does not move it", async () => {
  const p = await openSettings({ settings: ON });
  assertEquals(p.document.activeElement, null, "no focus without the hash");
  const q = await openSettings({ settings: ON }, { hash: "#allow" });
  q.el["look-auto"].focus();
  await q.press(q.el["update-lists"]); // triggers load() again
  assert(q.document.activeElement === q.el["look-auto"], "a reload of the lists stole focus");
});

Deno.test("a pasted full address is stored as its domain", async () => {
  const p = await openSettings({ settings: ON });
  await add(p, "https://example.com/path?q=1");
  assertEquals(p.storage.threatAllowDomains, ["example.com"]);
  assert(/placeholder="example\.com or paste the address"/.test(settingsHtml), "placeholder says an address can be pasted");
});

Deno.test("Enter in the box adds the domain: the box and its button are one form, and no key is read by hand", async () => {
  const form = /<form id="allow-form">([\s\S]*?)<\/form>/.exec(settingsHtml);
  assert(form && form[1].includes('id="allow-domain"') && /<button id="allow-add" type="submit"/.test(form[1]), "one form with a submit button");
  assert(!/keydown|isComposing/.test(settingsSource), "the browser handles Enter, also while an input method composes the text");
  const p = await openSettings({ settings: ON });
  await add(p, "example.org");
  assertEquals([p.storage.threatAllowDomains, p.el["allow-domain"].value], [["example.org"], ""], "stored, box emptied");
});

Deno.test("Never block names the domain it saved, and says so when it is already there (no write)", async () => {
  const p = await openSettings({ settings: ON });
  await add(p, "https://shop.example.com/cart");
  assertEquals(p.el["allow-said"].textContent, "Adgecko never blocks shop.example.com now. Reload the blocked page.");
  const before = JSON.stringify(p.storage);
  await add(p, "shop.example.com");
  assertEquals(p.el["allow-said"].textContent, "shop.example.com is already in the list.");
  assertEquals(JSON.stringify(p.storage), before, "a duplicate wrote to storage");
});

Deno.test("your sites: plain words and the right button for each row", async () => {
  const p = await openSettings({
    settings: ON,
    siteOverrides: {
      "allowed.example": { enabled: false },
      "fixed.example": { features: { cosmetic: false, guardClipboard: false, guardPopups: false } },
      "other.example": { features: { network: false } },
      "popups.example": { features: { guardPopups: false } },
    },
  });
  const r = p.rows();
  assertEquals(r.map((x) => x.host + ": " + x.what), [
    "allowed.example: Allowed",
    "fixed.example: Fixed, fewer filters",
    "other.example: Ads and trackers: off",
    "popups.example: Pop-ups allowed",
  ]);
  assertEquals(r.map((x) => x.button.textContent), ["Block again", "Undo fix", "Reset", "Block pop-ups"]);
  // "Allow pop-ups here" from the popup is undone with one click.
  await p.press(r[3].button);
  assert(!("popups.example" in p.storage.siteOverrides), JSON.stringify(p.storage.siteOverrides));
});

Deno.test("Undo fix and Block again in the list remove only that host's change", async () => {
  const p = await openSettings({
    settings: ON,
    siteOverrides: {
      "allowed.example": { enabled: false },
      "fixed.example": { features: { cosmetic: false, guardClipboard: false } },
      "both.example": { enabled: false, features: { cosmetic: false } },
    },
  });
  const byHost = () => Object.fromEntries(p.rows().map((x) => [x.host, x.button]));
  const before = byHost();
  await p.press(before["fixed.example"]);
  assertEquals(p.storage.siteOverrides, { "allowed.example": { enabled: false }, "both.example": { enabled: false, features: { cosmetic: false } } }, "Undo fix");
  await p.press(before["both.example"]); // Block again keeps the Fix switch
  assertEquals(p.storage.siteOverrides, { "allowed.example": { enabled: false }, "both.example": { features: { cosmetic: false } } }, "Block again");
  const after = byHost();
  assert(after["both.example"] === before["both.example"], "same button node (keyboard focus stays)");
  assertEquals(after["both.example"].textContent, "Undo fix", "the row now says what the next click does");
  await p.press(after["allowed.example"]);
  assertEquals(p.storage.siteOverrides, { "both.example": { features: { cosmetic: false } } });
});
