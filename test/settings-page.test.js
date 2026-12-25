// The settings page as the owner picked it on 2026-12-23 (direction 2,
// docs/design/proposals/): the big gecko shows whether ads are blocked, all own
// sites stand in one list where every change can be undone, the switches have plain
// words, and what only helps with a problem is folded away. Runs the real
// src/settings.js (fixtures/settings-page.js).
import { openSettings, settingsHtml, settingsSource, settle, wait } from "./fixtures/settings-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
function same(a, b, l) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${l}: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
const F = globalThis.GeckoFeatures;
const sorted = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
const on = (features = {}, enabled = true) => ({ v: 2, enabled, features });
const FIX = { cosmetic: false, guardClipboard: false, guardPopups: false };
const list = (p) => p.rows().map((r) => [r.host, r.what, r.button.textContent]);

// ---- the switches ----

Deno.test("every feature that can be switched has one switch on the page, with plain words", async () => {
  const p = await openSettings();
  const places = ["features-web", "features-video", "features-more"].map((id) => [id, p.el[id].children]);
  const shown = places.flatMap(([, rows]) => rows.map((row) => row.children[1].dataset.feature));
  const want = F.FEATURES.filter((f) => f.available !== false && f.apply !== "always").map((f) => f.id);
  same(shown.slice().sort(), want.slice().sort(), "switches");
  same(new Set(shown).size, shown.length, "none twice");
  for (const [id, rows] of places) for (const row of rows) {
    const words = row.children[0].textContent;
    same(words, F.byId(row.children[1].dataset.feature).label, "the words are the feature's label");
    if (id === "features-video") assert(/^(Twitch|YouTube|Kick): /.test(words), "a video switch names its site: " + words);
    same([row.tag, row.children[1].type, row.children[1].attrs.role], ["label", "checkbox", "switch"], words);
  }
});

// Review of 2026-12-23: three labels promised more than their switch does.
Deno.test("a label says what its switch really does", () => {
  const css = Deno.readTextFileSync(new URL("../src/youtube-ads.css", import.meta.url));
  assert(/ytd-ad-slot-renderer/.test(css), "code fact: the sheet that always runs hides the ads in the YouTube feed");
  const label = (id) => F.byId(id).label;
  assert(!/feed/.test(label("youtubeCosmetic")) && /leftover/.test(label("youtubeCosmetic")), "so that switch is not about the feed: " + label("youtubeCosmetic"));
  assert(/does not start/.test(label("youtubeWatchdog")), "it reloads a video that does not start, not one that stops: " + label("youtubeWatchdog"));
  const table = Deno.readTextFileSync(new URL("../src/guards/fake-replies.js", import.meta.url));
  for (const [host, name] of [["cnn.com", "CNN"], ["discoveryplus.com", "discovery+"], ["hbomax.com", "HBO Max"]]) {
    assert(table.includes('"' + host + '"') && label("fakeReplies").includes(name), "the fake replies act on " + name + " only: " + label("fakeReplies"));
  }
  const text = settingsHtml.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert(text.includes("Blocking of ads in Twitch streams, YouTube videos and the YouTube feed is always on."), "what no switch can turn off");
  // The rule behind Never block opens the site; ads of other companies on it stay blocked (src/threat/compile.js).
  assert(text.includes("The site then always opens, even when a list calls it bad. Most ads on it stay blocked."), "Never block");
});

Deno.test("each box of the page is a heading for a screen reader, and the box for a site says what adding does", () => {
  const heads = [...settingsHtml.matchAll(/<h2\b[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
  same(heads, ["Your sites", "Look", "Filter lists", "Block on all websites", "On video sites"], "headings");
  assert(/<input id="allow-domain"[^>]*aria-describedby="allow-note"/.test(settingsHtml) && /<p id="allow-note" class="note">The site then always opens/.test(settingsHtml), "the note belongs to the box");
});

Deno.test("no jargon: neither on the page nor in the words of the switches", () => {
  const text = settingsHtml.replace(/<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->|<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ") + " " + F.FEATURES.map((f) => f.label).join(" ");
  for (const word of ["vendored", "scriptlet", "hide sheet", "clickfix", "threat", "packed", "malware host", "in-stream", "stream swap", "shell", "script part", "ruleset", "domain", "live,", "http"]) {
    assert(!text.toLowerCase().includes(word), "jargon: " + word);
  }
});

Deno.test("a switch saves only itself, keeps every switch in place, and shows a change from elsewhere", async () => {
  const p = await openSettings({ settings: on({ kick: false }) });
  const before = p.boxes();
  assert(before.length > 8, "switches built: " + before.length);
  same([p.box("kick").checked, p.box("cosmetic").checked], [false, true], "what is stored");
  await p.tick(p.box("cosmetic"), false);
  same([p.storage.settings.features.cosmetic, p.storage.settings.features.kick, p.storage.settings.features.network], [false, false, true], "saved");
  await p.write({ generalListStatus: "Lists updated (5 domains)." });
  await p.write({ settings: on({ cosmetic: true }) });
  assert(p.boxes().length === before.length && p.boxes().every((b, i) => b === before[i]), "rebuilt switches would throw the keyboard focus away");
  same(p.box("cosmetic").checked, true, "the new value");
});

// The popup writes the same keys. Its change can be stored before this page has heard of it.
Deno.test("a change saves on top of what is stored now, not of what the page last saw", async () => {
  const p = await openSettings({ settings: on() });
  p.storage.settings.features.kick = false;
  p.storage.siteOverrides = { "shop.example": { enabled: false } };
  await p.tick(p.box("cosmetic"), false);
  same([p.storage.settings.features.kick, p.storage.settings.features.cosmetic, p.storage.siteOverrides["shop.example"]], [false, false, { enabled: false }], "both kept");
});

Deno.test("two quick changes during a slow write are both kept", async () => {
  const p = await openSettings({ settings: on() }, { setMs: 30 });
  const a = p.box("guardClipboard"), b = p.box("cosmetic");
  a.checked = false;
  const first = a.fire("change");
  await wait(10);
  b.checked = false;
  await Promise.all([first, b.fire("change")]);
  await wait(120);
  same([p.storage.settings.features.guardClipboard, p.storage.settings.features.cosmetic, a.checked, b.checked], [false, false, false, false], "both");
});

// ---- the main switch and the sign ----

Deno.test("the gecko is lit while ads are blocked; off, the page says what still runs and how to stop that too", async () => {
  const p = await openSettings({ settings: on() });
  const sign = () => p.el["brand-icon"].dataset.lit;
  same([p.el.master.checked, sign(), p.el["master-note"].textContent], [true, "on", ""], "on");
  await p.tick(p.el.master, false);
  same([p.storage.settings.enabled, sign()], [false, "off"], "off");
  assert(p.boxes().every((b) => b.disabled), "the other switches wait");
  assert(/built-in ad blocking on Twitch and YouTube/.test(p.el["master-note"].textContent) && p.el["master-note"].textContent.includes("chrome://extensions"), p.el["master-note"].textContent);
  await p.tick(p.el.master, true);
  same([sign(), p.boxes().some((b) => b.disabled), p.el["master-note"].textContent], ["on", false, ""], "on again");
  await p.tick(p.box("network"), false);
  same(sign(), "off", "the ad lists are off: as on the toolbar");
  const fx = await openSettings({ settings: on({}, false) }, { firefox: true });
  assert(fx.el["master-note"].textContent.includes("about:addons") && !/chrome/i.test(fx.el["master-note"].textContent), "Firefox: " + fx.el["master-note"].textContent);
});

// ---- your sites ----

const SITES = {
  settings: on(),
  siteOverrides: {
    "shop.example": { enabled: false },
    "forum.example": { features: { ...FIX } },
    "bank.example": { features: { guardPopups: false } },
    "odd.example": { features: { network: false } },
  },
  threatAllowDomains: ["tools.example", "bank.example"],
};

Deno.test("your sites: one list for everything that differs, with the button that undoes it", async () => {
  const p = await openSettings(SITES);
  same(list(p), [
    ["bank.example", "Never blocked, no bad-site check", "Remove"],
    ["bank.example", "Pop-ups allowed", "Block pop-ups"],
    ["forum.example", "Fixed, fewer filters", "Undo fix"],
    ["odd.example", "Ads and trackers: off", "Reset"],
    ["shop.example", "Allowed", "Block again"],
    ["tools.example", "Never blocked, no bad-site check", "Remove"],
  ], "rows");
  same(p.rows().map((r) => r.button.attrs["aria-label"]).slice(2, 4), ["Undo fix forum.example", "Reset odd.example"], "a button names its site");
  const none = await openSettings({ settings: on() });
  assert(none.rows().length === 0 && /popup/.test(none.el["site-list"].textContent), "empty: " + none.el["site-list"].textContent);
});

Deno.test("your sites: a change says what happened, touches nothing else, and can be taken back", async () => {
  const p = await openSettings(SITES);
  const button = (host, what) => p.rows().find((r) => r.host === host && r.what.startsWith(what)).button;
  const start = structuredClone(p.storage);
  for (const [host, what, done] of [
    ["shop.example", "Allowed", "Blocked again"],
    ["forum.example", "Fixed", "Fix undone"],
    ["bank.example", "Pop-ups", "Pop-ups blocked again"],
    ["odd.example", "Ads", "Reset"],
    ["tools.example", "Never", "Removed"],
  ]) {
    const b = button(host, what);
    b.focus();
    await p.press(b);
    const gone = what === "Never" ? !p.storage.threatAllowDomains.includes(host) : !(host in p.storage.siteOverrides);
    assert(gone, host + " is gone from storage");
    const row = p.rows().find((r) => r.button === b);
    same([row && row.what, b.textContent, b.attrs["aria-label"]], [done, "Undo", "Undo " + host], host);
    assert(p.document.activeElement === b, host + ": the focus stays");
    assert(p.el["sites-said"].textContent.includes(host) && p.el["sites-said"].textContent.includes(done), "spoken: " + p.el["sites-said"].textContent);
    await p.press(b);
    same(sorted(p.storage.siteOverrides), sorted(start.siteOverrides), host + " is back");
    same(p.storage.threatAllowDomains.slice().sort(), start.threatAllowDomains.slice().sort(), host + ": the other list");
    same([p.rows().find((r) => r.button === b).what.startsWith(what), b.textContent === "Undo"], [true, false], host + ": the row is as before");
  }
});

Deno.test("your sites: Block again keeps a fix on the same site; two quick clicks both count", async () => {
  const p = await openSettings({ settings: on(), siteOverrides: { "both.example": { enabled: false, features: { cosmetic: false } } }, threatAllowDomains: ["a.example", "b.example", "c.example"] }, { setMs: 30 });
  const both = p.rows().find((r) => r.host === "both.example").button;
  await both.fire("click");
  await wait(60);
  same([p.storage.siteOverrides, both.textContent], [{ "both.example": { features: { cosmetic: false } } }, "Undo fix"], "the row says what the next click does");
  const [a, b] = p.rows().filter((r) => r.what.startsWith("Never")).map((r) => r.button);
  const first = a.fire("click");
  await wait(10);
  await Promise.all([first, b.fire("click")]);
  await wait(120);
  same(p.storage.threatAllowDomains, ["c.example"], "both removed");
});

Deno.test("your sites: a change from elsewhere keeps the rows and the focus; an Undo that no longer fits goes", async () => {
  const p = await openSettings({ settings: on(), siteOverrides: { "a.example": { enabled: false }, "b.example": { enabled: false }, "c.example": { enabled: false } } });
  const before = p.rows().map((r) => r.button);
  before[1].focus();
  await p.write({ generalListStatus: "Lists updated (5 domains)." });
  assert(p.rows().every((r, i) => r.button === before[i]) && p.document.activeElement === before[1], "a list update rebuilt the rows");
  await p.write({ siteOverrides: { "a.example": { enabled: false }, "c.example": { enabled: false } } });
  assert(p.rows().length === 2 && p.document.activeElement === before[2], "its row went, the focus is on the next one");
  await p.press(before[0]);
  same(list(p)[0], ["a.example", "Blocked again", "Undo"], "undone here");
  await p.write({ siteOverrides: { "a.example": { features: { ...FIX } }, "c.example": { enabled: false } } });
  same(list(p)[0], ["a.example", "Fixed, fewer filters", "Undo fix"], "the popup fixed that site meanwhile");
});

Deno.test("add a site: a pasted address keeps its site name, and every answer stands under the box", async () => {
  const p = await openSettings({ settings: on() });
  const add = async (value) => { p.el["allow-domain"].value = value; await p.el["allow-form"].fire("submit"); await settle(); return p.el["allow-said"].textContent; };
  assert(/never blocks shop\.example\.com now\. Reload the blocked page/.test(await add("https://shop.example.com/cart?x=1")), p.el["allow-said"].textContent);
  same([p.storage.threatAllowDomains, p.el["allow-domain"].value], [["shop.example.com"], ""], "stored as a name, box emptied");
  same(list(p), [["shop.example.com", "Never blocked, no bad-site check", "Remove"]], "in the list");
  assert(/already/.test(await add("shop.example.com")), "twice: " + p.el["allow-said"].textContent);
  assert(/^Type a site name/.test(await add("not a site")), p.el["allow-said"].textContent);
  assert(/^Many sites/.test(await add("github.io")) && /name\.github\.io/.test(p.el["allow-said"].textContent), p.el["allow-said"].textContent);
  same(p.storage.threatAllowDomains, ["shop.example.com"], "nothing else was stored");
  assert(/<form id="allow-form"/.test(settingsHtml) && /<button id="allow-add" type="submit"/.test(settingsHtml), "Enter works too");
});

Deno.test("settings.html#allow puts the cursor in the box once; without it nothing takes the focus", async () => {
  const p = await openSettings({ settings: on() }, { hash: "#allow" });
  assert(p.document.activeElement === p.el["allow-domain"] && p.el["allow-domain"].scrolled > 0, "cursor in the box, box in view");
  p.el["update-lists"].focus();
  await p.write({ generalListStatus: "Lists updated (5 domains)." });
  assert(p.document.activeElement === p.el["update-lists"], "a later update moved the focus");
  same((await openSettings({ settings: on() })).document.activeElement, null, "no hash");
});

// ---- look, lists, troubleshooting ----

Deno.test("look: three choices, the pick is stored and worn at once", async () => {
  const p = await openSettings({ settings: on() });
  const picked = () => ["auto", "purple", "contrast"].filter((t) => p.el["look-" + t].checked).join();
  same([picked(), p.rootAttrs["data-theme"]], ["auto", undefined], "starts automatic");
  for (const pick of ["contrast", "purple", "auto"]) {
    for (const t of ["auto", "purple", "contrast"]) p.el["look-" + t].checked = t === pick;
    await p.el["look-" + pick].fire("change");
    await settle();
    same([p.storage.uiTheme, p.rootAttrs["data-theme"]], [pick, pick === "auto" ? undefined : pick], pick);
  }
  await p.write({ uiTheme: "contrast" });
  same([picked(), p.rootAttrs["data-theme"]], ["contrast", "contrast"], "picked in another window");
});

Deno.test("filter lists: how old they are in a few words, the full text only for troubleshooting", async () => {
  const at = Date.now() - 2 * 3600000;
  const p = await openSettings({ settings: on(), generalListStatus: "Lists updated (154291 domains). Problems: easylist.to: HTTP 503.", generalListUpdatedAt: at });
  same(p.el["lists-status"].textContent, "Updated 2 hours ago, not all lists", "short");
  assert(p.el["lists-detail"].textContent.includes("easylist.to: HTTP 503"), "full: " + p.el["lists-detail"].textContent);
  assert(settingsHtml.indexOf('id="lists-detail"') > settingsHtml.indexOf('<details id="trouble"'), "folded");
  assert(!/<details id="trouble"[^>]*\sopen/.test(settingsHtml), "folded by default");
});

Deno.test("Check now says what it does, what came of it, and never blames the visitor", async () => {
  let ok = true, back = false;
  const answer = (type, storage) => {
    if (type === "updateLists" && ok) Object.assign(storage, { generalListStatus: "Lists updated (5 domains).", generalListUpdatedAt: Date.now() });
    if (type === "revertLists" && back) Object.assign(storage, { generalListStatus: "Back to the built-in lists.", generalListUpdatedAt: null });
    return { ok };
  };
  const p = await openSettings({ settings: on() }, { answer });
  same(p.el["lists-status"].textContent, "Built in", "before the first update");
  const run = p.el["update-lists"].fire("click");
  // Not disabled: a disabled button drops the keyboard focus.
  same([p.el["lists-status"].textContent, p.el["update-lists"].attrs["aria-disabled"], p.el["update-lists"].disabled], ["Checking…", "true", false], "under way");
  await p.press(p.el["update-lists"]);
  same(p.sent, ["updateLists"], "a second press while it checks does nothing");
  await run;
  await settle();
  same([p.el["lists-status"].textContent, p.el["update-lists"].attrs["aria-disabled"]], ["Updated just now", "false"], "done");
  ok = false;
  await p.press(p.el["update-lists"]);
  same(p.el["lists-status"].textContent, "Could not check. Your lists stay in use.", "failed");
  ok = true;
  p.el["revert-lists"].focus();
  assert(!p.el["revert-lists"].hidden, "newer lists are in use: there is a way back");
  back = true;
  await p.press(p.el["revert-lists"]);
  same([p.sent, p.el["revert-status"].textContent], [["updateLists", "updateLists", "revertLists"], "Back to the built-in lists."], "the way back");
  assert(p.el["revert-lists"].hidden && p.document.activeElement === p.el["update-lists"], "nothing to go back from now; the focus moves on");
  assert((await openSettings({ settings: on() })).el["revert-lists"].hidden, "not before the first update either");
  // The way back failed: the downloaded lists are still in use, and it can be tried again.
  const failed = await openSettings({ settings: on(), generalListStatus: "Revert failed: storage is full", generalListUpdatedAt: null });
  same([failed.el["revert-lists"].hidden, failed.el["lists-status"].textContent], [false, "Updated"], "after a failed way back");
});

Deno.test("the switch for list updates between versions shows only when such a feed exists", async () => {
  const row = (p) => p.box("threatFeed").parent.hidden;
  same(row(await openSettings({ settings: on() })), true, "no feed");
  same(row(await openSettings({ settings: on(), feedState: { status: "dormant" } })), true, "not set up");
  const live = await openSettings({ settings: on(), feedState: { status: "active", source: "feed", text: "Threat feed: serial 7, 3 rules." } });
  same(row(live), false, "set up");
  assert(live.el["lists-detail"].textContent.includes("serial 7"), "its state stands with the full list text: " + live.el["lists-detail"].textContent);
});

Deno.test("YouTube start times: the buttons wait until there is something to copy", async () => {
  const off = await openSettings({ settings: on() });
  same([off.el["yt-start-on"].checked, off.el["yt-start-log"].hidden], [false, true], "off, nothing recorded");
  await off.tick(off.el["yt-start-on"], true);
  same([off.storage.ytStartTimes.on, off.el["yt-start-log"].hidden], [true, false], "recording");
});

Deno.test("a failed save says so and keeps what is stored", async () => {
  const p = await openSettings({ settings: on(), siteOverrides: { "shop.example": { enabled: false } } });
  p.fail.set = true;
  await p.tick(p.box("cosmetic"), false);
  same([p.box("cosmetic").checked, p.el.status.textContent], [true, "Could not save. Try again."], "a switch");
  await p.press(p.rows()[0].button);
  same(list(p), [["shop.example", "Allowed", "Block again"]], "a site");
  p.fail.set = false;
  await p.tick(p.box("cosmetic"), false);
  same([p.storage.settings.features.cosmetic, p.el.status.textContent], [false, ""], "the next one works and takes the message away");
});

Deno.test("the page builds no HTML from text", () => {
  assert(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(settingsSource.replace(/^\s*\/\/.*$/gm, "")), "text only");
});
