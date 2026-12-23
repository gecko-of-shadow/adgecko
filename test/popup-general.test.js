import popupSource from "../src/popup.js" with { type: "text" };
import popupHtml from "../src/popup.html" with { type: "text" };
import settingsSource from "../src/general-settings.js" with { type: "text" };
import backgroundSource from "../src/general-background.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };
import vendorSource from "../src/vendor/vaft.user.js" with { type: "text" };
import youtubeSource from "../src/youtube.js" with { type: "text" };

function assert(condition, label) {
  if (!condition) throw new Error(label || "assert failed");
}

function assertEquals(actual, expected, label) {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  if (left !== right) throw new Error(`${label || "expected equal"}\n${left}\n${right}`);
}

Deno.test("general popup defaults on and never auto-fetches lists", () => {
  // Redesign (design rules, 2026-11-02): the global switches and "Update lists"
  // live on the settings page (the gear); the popup has none.
  assert(!popupHtml.includes('id="general-enabled"') && !popupHtml.includes("Update lists"), "no master switch / update button in the popup");
  const settingsHtml = Deno.readTextFileSync(new URL("../src/settings.html", import.meta.url));
  assert(settingsHtml.includes('id="master"') && settingsHtml.includes('id="update-lists"'), "they are on the settings page");
  assert(popupSource.includes("generalEnabled: true") || popupSource.includes("generalEnabled: true,"), "storage default ON");
  assert(!popupSource.includes("chrome.alarms"), "no alarms in popup");
  // The worker's single 3 h "gecko-refresh" alarm is allowed (owner decision 2026-11-02).
  // Plus the one-shot "gecko-refresh-retry" alarm after a failed run (review
  // 2026-11-16 WP-16; no periodInMinutes, so it never polls).
  assert(!/chrome\.alarms\.create\((?!REFRESH_ALARM,|GU\.RETRY_ALARM, \{ delayInMinutes: GU\.RETRY_DELAY_MINUTES \})/.test(backgroundSource), "only the refresh alarm and the one-shot retry in background");
  assert(!backgroundSource.includes("setInterval"), "no interval polling for lists");
  assert(backgroundSource.includes("manual"), "update path is manual");
});

// Block H: the stream-site list lives only in src/settings/features.js. The
// worker's settings module asks it (no allow rule for a stream host), and the
// popup asks the worker ("siteInfo") because popup.html loads only popup.js.
Deno.test("allow-this-page skips Twitch YouTube Kick hosts", async () => {
  await import("../src/settings/features.js");
  const GS = new Function("self", `${settingsSource}\nreturn self.GeneralSettings;`)(globalThis);
  for (const host of ["twitch.tv", "www.youtube.com", "kick.com", "cdn.kickusercontent.com"]) assert(GS.isHardExcludedHost(host), "excluded " + host);
  assert(!GS.isHardExcludedHost("news.example.com"), "ordinary host");
  assert(settingsSource.includes("isStreamHost") && !/twitch\\?\.tv/.test(settingsSource), "settings module uses the registry, no own list");
  assert(popupSource.includes('notifyBackground("siteInfo"') && !/twitch\\?\.tv/.test(popupSource), "popup asks the worker, no own list");
  assert(popupHtml.includes("Allow this site"), "allow control labeled");
});

Deno.test("working and off icon variants are packaged and wired", () => {
  // The popup draws its gecko itself since 2026-12-23 (sharp at every zoom).
  assert(!/icons\//.test(popupHtml + popupSource), "no picture file in the popup");
  for (const size of [16, 48, 128]) assertEquals(manifest.action.default_icon[size], `icons/icon${size}-working.png`);
  assert(backgroundSource.includes("icon48-working.png"), "worker sets working icon");
  assert(backgroundSource.includes("icon48-off.png"), "worker sets off icon");
});

Deno.test("playback files stay untouched by general UI APIs", () => {
  for (const [name, source] of [
    ["vendor", vendorSource],
    ["youtube", youtubeSource],
  ]) {
    assert(!source.includes("chrome."), `${name} has no chrome.*`);
    assert(!source.includes("generalEnabled"), `${name} does not read general master`);
    assert(!source.includes("declarativeNetRequest"), `${name} does not use DNR`);
  }
});

// CONCERNS L5: the default list-status text (shown before the worker writes a
// status) was different in three files. The popup has none since 2026-12-23 (its
// words come from the worker, listLines in src/settings/features.js), and this
// test keeps the two others equal. The refresh alarm runs every 3 hours
// (GU.ALARM_PERIOD_MINUTES).
Deno.test("one default list-status text on the settings page and in the shared settings module", () => {
  const pageSource = Deno.readTextFileSync(new URL("../src/settings.js", import.meta.url));
  const texts = [
    /generalListStatus: "([^"]+)"/.exec(settingsSource),
    /stored\.generalListStatus \|\| "([^"]+)"/.exec(pageSource),
  ].map((m) => m && m[1]);
  assertEquals(texts, ["Built-in lists, checked every 3 hours.", "Built-in lists, checked every 3 hours."], "default list status");
  assert(!/generalListStatus/.test(popupSource), "the popup reads no status text of its own");
  const update = Deno.readTextFileSync(new URL("../src/general/update.js", import.meta.url));
  assert(/ALARM_PERIOD_MINUTES = 180\b/.test(update), "the refresh alarm runs every 3 hours");
});

Deno.test("storage key contract matches settings module", () => {
  assert(settingsSource.includes('enabled: "generalEnabled"'), "enabled key");
  assert(settingsSource.includes('allowedOrigins: "generalAllowedOrigins"'), "allow key");
  assert(settingsSource.includes('listUpdateRequestAt: "generalListUpdateRequestAt"'), "manual update flag");
  assert(settingsSource.includes('RULESET_ID = "general"'), "ruleset id general");
  // general/filter-options.js (shared option table) must load before update.js.
  // general/never-block-captcha.js (generated captcha list) before protected-hosts.js and update.js.
  // The threat tier (public-suffix data, protected hosts, compiler) loads before update.js too.
  // general/list-store.js (the list store, 0.3.29) after the parsers.
  // Then the signed-feed client (dormant until configured).
  // Block H: the feature registry loads first.
  assert(backgroundSource.replace(/\s+/g, " ").includes("importScripts(\"settings/features.js\", \"general-settings.js\", \"general/filter-options.js\", \"general/never-block-captcha.js\", \"threat/psl.js\", \"threat/protected-hosts.js\", \"threat/compile.js\", \"general/update.js\", \"general/cosmetic-parse.js\", \"general/list-store.js\", \"feed/config.js\", \"feed/keys.js\", \"feed/canonical.js\", \"feed/schema.js\", \"feed/verify.js\", \"feed/compile.js\", \"feed/client.js\")"), "worker loads shared settings");
});

// Moved in 0.3.6 from test/toggles.test.js (that file tested the removed dead
// module src/general/toggles.js; this test checks only live files).
Deno.test("master toggle is the only popup switch", () => {
  assert(!popupHtml.includes("debug-on"), "debug on is gone");
  assert(!popupHtml.includes("debug-off"), "debug off is gone");
  assert(!popupHtml.includes("Copy debug"), "copy debug is gone");
  assert(!popupSource.includes("sendDebug"), "popup does not message a debug log");
  // Redesign: no switches in the popup at all; the master switch is on the settings page.
  assert(!popupHtml.includes("<input") && !popupHtml.includes("general-enabled"), "no switches in the popup");
  assert(Deno.readTextFileSync(new URL("../src/settings.html", import.meta.url)).includes('id="master"'), "master switch on the settings page");
  assert(!popupSource.includes("kick.js"), "popup does not load Kick playback");
  assert(!popupSource.includes("youtube.js"), "popup does not load YouTube playback");
});
