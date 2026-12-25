// The Firefox build (scripts/build-firefox.mjs, firefox/manifest.overlay.json):
// the Firefox manifest is the Chrome manifest with the overlay applied, the
// background page loads the worker's files in the worker's order, and the
// build holds every file that the manifest names.
import chromeManifest from "../manifest.json" with { type: "json" };
import overlay from "../firefox/manifest.overlay.json" with { type: "json" };
import workerSource from "../src/general-background.js" with { type: "text" };
import engineSource from "../firefox/src/engine.js" with { type: "text" };
import platformSource from "../firefox/src/platform.js" with { type: "text" };
import accessSource from "../firefox/src/access.js" with { type: "text" };
import responsesSource from "../firefox/src/responses.js" with { type: "text" };
import accessPage from "../firefox/src/access.html" with { type: "text" };
import scriptsSource from "../firefox/src/scripts.js" with { type: "text" };
import noscriptSource from "../firefox/src/noscript.js" with { type: "text" };
import popupsSource from "../firefox/src/popups.js" with { type: "text" };
import gesturesSource from "../firefox/src/gestures.js" with { type: "text" };
import "../src/settings/features.js";
import panelSource from "../firefox/src/scripts-panel.js" with { type: "text" };
import settingsSource from "../firefox/src/scripts-settings.js" with { type: "text" };
import panelPage from "../firefox/src/scripts.html" with { type: "text" };
import settingsPage from "../firefox/src/scripts-settings.html" with { type: "text" };
import { firefoxManifest, firefoxVersion, PART_BYTES, plan, rulesetList, splitRules, workerImports } from "../scripts/build-firefox.mjs";
import { pythonCommand } from "./fixtures/python-bin.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const M = firefoxManifest(chromeManifest, overlay, workerSource);

Deno.test("firefox build: Manifest V3 with a background page, no service worker, the Chrome version", () => {
  assert(M.manifest_version === 3, "manifest version");
  assert(M.background && Array.isArray(M.background.scripts) && !("service_worker" in M.background), "background.scripts only");
  assert(M.version === chromeManifest.version, "version " + M.version + " vs Chrome " + chromeManifest.version);
  assert(M.name === chromeManifest.name && M.description === chromeManifest.description, "name and description");
  assert(!("minimum_chrome_version" in M) && !("declarative_net_request" in M), "Chrome-only keys are gone");
});

Deno.test("firefox build: the background page loads the Firefox files first, then the worker's importScripts files in order, then the worker", () => {
  const imports = workerImports(workerSource);
  assert(imports.length >= 16 && imports[0] === "src/settings/features.js", "imports: " + imports.slice(0, 2));
  const want = ["fx/engine.js", "fx/platform.js", "fx/responses.js", "fx/scripts.js", "fx/popups.js"].concat(imports, ["src/general-background.js"]);
  assert(JSON.stringify(M.background.scripts) === JSON.stringify(want), "order: " + JSON.stringify(M.background.scripts));
  let threw = false;
  try { workerImports('importScripts("a.js", name);'); } catch { threw = true; }
  assert(threw, "an importScripts argument that is not a string literal stops the build");
});

Deno.test("firefox build: request permissions replace declarativeNetRequest, and no permission is there for a later feature", () => {
  assert(!M.permissions.includes("declarativeNetRequest"), "no declarativeNetRequest");
  // webRequestFilterResponse: firefox/src/responses.js (Manifest V3 needs it for filterResponseData).
  // The pop-up blocker (firefox/src/popups.js) needs none: tabs.onCreated, tabs.get, tabs.query,
  // tabs.remove and windows.getAll work without the "tabs" permission.
  assert(JSON.stringify(M.permissions.slice().sort()) === JSON.stringify(["alarms", "storage", "webRequest", "webRequestBlocking", "webRequestFilterResponse"]), "permissions: " + M.permissions);
  assert(!/\bwebNavigation\b|\bapi\.tabs\.(create|update|executeScript|captureVisibleTab)/.test(popupsSource), "the pop-up blocker uses no call that needs a new permission");
  assert(M.host_permissions.includes("<all_urls>"), "all URLs for the request listener");
  for (const h of chromeManifest.host_permissions) assert(M.host_permissions.includes(h), "list host kept: " + h);
  // Mozilla allows userScripts to user script managers only.
  const withUserScripts = Object.assign({}, chromeManifest, { permissions: chromeManifest.permissions.concat("userScripts") });
  assert(!firefoxManifest(withUserScripts, overlay, workerSource).permissions.includes("userScripts"), "userScripts never reaches the Firefox manifest");
});

Deno.test("firefox build: the Gecko settings Mozilla demands for a new add-on", () => {
  const g = M.browser_specific_settings.gecko;
  assert(/^@[a-z0-9.-]+$/.test(g.id), "add-on id: " + g.id);
  // 142: the built-in data consent on desktop and Android. 148: location.ancestorOrigins,
  // which the shared content scripts read to learn a frame's top site.
  assert(Number(g.strict_min_version.split(".")[0]) >= 148, "minimum version with ancestorOrigins and the built-in data consent: " + g.strict_min_version);
  assert(JSON.stringify(g.data_collection_permissions) === '{"required":["none"]}', "data collection: none");
  assert(!("gecko_android" in M.browser_specific_settings), "Android is not declared yet");
});

Deno.test("firefox build: content scripts, popup, settings page and icons are the Chrome ones; the Firefox build adds two content scripts and the address-bar button", () => {
  for (const k of ["action", "icons", "options_ui"]) assert(JSON.stringify(M[k]) === JSON.stringify(chromeManifest[k]), k + " differs from the Chrome manifest");
  const n = chromeManifest.content_scripts.length;
  const shared = M.content_scripts.slice(0, n);
  const guardAt = shared.findIndex((c) => (c.js || []).includes("src/guards/popups.js"));
  const flagsAt = shared.findIndex((c) => c.matches.includes("https://*/*") && (c.js || []).includes("src/settings/flags.js"));
  assert(guardAt >= 0 && flagsAt === guardAt + 1, "ordinary-site guards must be listening before flags.js offers its port");
  // Restore Chrome's order and compare every field, including exclusions.
  [shared[guardAt], shared[flagsAt]] = [shared[flagsAt], shared[guardAt]];
  assert(JSON.stringify(shared) === JSON.stringify(chromeManifest.content_scripts), "only the two ordinary-site groups may swap");
  const extra = M.content_scripts.slice(n);
  assert(extra.length === 2 && JSON.stringify(extra[0].js) === '["fx/noscript.js"]' && extra[0].all_frames === true && extra[0].run_at === "document_end", "fx/noscript.js: " + JSON.stringify(extra));
  assert(JSON.stringify(extra[0].matches) === '["http://*/*","https://*/*"]', "websites only");
  // The click reporter of the pop-up blocker: before the page's scripts, in
  // every frame (also an empty one), in its own world, never on a stream site.
  const g = extra[1];
  assert(JSON.stringify(g.js) === '["fx/gestures.js"]' && g.run_at === "document_start" && g.all_frames === true && g.match_about_blank === true, "fx/gestures.js: " + JSON.stringify(g));
  assert(JSON.stringify(g.matches) === '["http://*/*","https://*/*"]' && !("world" in g), "websites only, the add-on's own world");
  assert(JSON.stringify(g.exclude_matches) === JSON.stringify(globalThis.GeckoFeatures.streamExcludeMatches()), "the stream sites are left out: " + JSON.stringify(g.exclude_matches));
  const guards = chromeManifest.content_scripts.find((c) => (c.js || []).includes("src/guards/popups.js"));
  assert(JSON.stringify(g.exclude_matches) === JSON.stringify(guards.exclude_matches), "the same sites as the page guard leaves out");
  const pa = M.page_action;
  assert(pa && pa.default_popup === "fx/scripts.html" && JSON.stringify(pa.show_matches) === '["http://*/*","https://*/*"]', "address-bar button: " + JSON.stringify(pa));
  assert(!("browser_style" in pa), "no browser_style (not in Manifest V3)");
});

Deno.test("firefox build: the ruleset list for the matcher is the Chrome manifest's static rulesets", () => {
  const list = rulesetList(chromeManifest);
  assert(list.map((r) => r.id).join() === "general,ubo-youtube,threat" && list.every((r) => r.enabled === true && r.path.startsWith("src/rules/")), JSON.stringify(list));
});

Deno.test("firefox build: a Firefox-only fix adds a fourth version number", () => {
  assert(firefoxVersion("0.3.12", 0) === "0.3.12" && firefoxVersion("0.3.12", undefined) === "0.3.12", "no revision");
  assert(firefoxVersion("0.3.12", 2) === "0.3.12.2" && firefoxVersion("0.4", 1) === "0.4.0.1", "revision");
  for (const bad of [-1, 1.5, 70000]) {
    let threw = false;
    try { firefoxVersion("0.3.12", bad); } catch { threw = true; }
    assert(threw, "revision " + bad + " is refused");
  }
});

Deno.test("firefox build: the plan has every Chrome package file at the same path, the Firefox files, and nothing the manifest names is missing", () => {
  const p = plan();
  const to = p.files.map((f) => f.to);
  assert(new Set(to).size === to.length, "no path two times");
  const out = pythonCommand(["-I", "scripts/lib/package_files.py", "--root", "."], { cwd: new URL("../", import.meta.url) }).outputSync();
  const chromeFiles = new TextDecoder().decode(out.stdout).split(/\r?\n/).filter(Boolean);
  assert(chromeFiles.length > 50, "package list: " + chromeFiles.length);
  // A ruleset file over the size limit of addons.mozilla.org is in parts instead.
  const cut = p.rulesets.filter((r) => r.parts).map((r) => r.path);
  for (const f of chromeFiles) {
    const entry = p.files.find((x) => x.to === f);
    if (cut.includes(f)) { assert(!entry, f + " is in parts, not whole"); continue; }
    assert(entry, "missing in the Firefox build: " + f);
    if (f !== "manifest.json") assert(entry.from === f, f + " is a copy of the same file");
  }
  const own = [
    "fx/access.html", "fx/access.js", "fx/engine.js", "fx/platform.js", "fx/responses.js", "fx/scripts.js", "fx/noscript.js", "fx/popups.js", "fx/gestures.js",
    "fx/scripts.html", "fx/scripts-panel.js", "fx/scripts-settings.html", "fx/scripts-settings.js", "fx/scripts.css", "fx/theme.js",
    "fx/icons/scripts-on.svg", "fx/icons/scripts-off.svg", "fx/icons/scripts-blocked.svg",
    "fx/rules/youtube-responses.json", "fx/rules/script-allow.json", "fx/rules/script-owners.json", "fx/rules/script-owners-own.json", "fx/rulesets.json",
  ];
  for (const f of own.concat("manifest.json")) assert(to.includes(f), "missing: " + f);
  const parts = p.rulesets.flatMap((r) => r.parts || []);
  assert(to.length === chromeFiles.length - cut.length + own.length + parts.length, "no other file: " + to.filter((f) => !chromeFiles.includes(f) && !own.includes(f) && !parts.includes(f)));
  assert(JSON.parse(p.files.find((f) => f.to === "manifest.json").text).background.scripts.length === M.background.scripts.length, "the written manifest is the Firefox manifest");
});

Deno.test("firefox build: the Firefox files ask for no remote code and name no rule-table API of the browser", () => {
  for (const [name, src] of [["engine.js", engineSource], ["platform.js", platformSource], ["access.js", accessSource], ["responses.js", responsesSource], ["scripts.js", scriptsSource], ["noscript.js", noscriptSource], ["scripts-panel.js", panelSource], ["scripts-settings.js", settingsSource], ["popups.js", popupsSource], ["gestures.js", gesturesSource]]) {
    assert(!/\beval\s*\(|new Function\b|importScripts\s*\(\s*["']http/.test(src), name + ": no eval, no new Function, no remote script");
    assert(!/https?:\/\/(?!\*)[a-z0-9.-]+\.[a-z]{2,}/i.test(src.replace(/\/\/.*$/gm, "")), name + ": no web address in code");
  }
  assert(!/\b(api|chrome|browser)\.declarativeNetRequest\.(update|get)/.test(platformSource), "the platform layer never calls the browser's declarativeNetRequest");
  assert(!/\bchrome\.|\bbrowser\./.test(engineSource.replace(/\/\/.*$/gm, "")), "the matcher has no browser API");
});

Deno.test("firefox build: the permission panel is a page of the package with no inline script, and its files are in the build", () => {
  assert(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(accessPage) && !/\son[a-z]+\s*=/i.test(accessPage), "no inline script and no inline handler (the page rules of an add-on refuse them)");
  const p = plan();
  const to = new Set(p.files.map((f) => f.to));
  const refs = Array.from(accessPage.matchAll(/(?:src|href)="([^"]+)"/g)).map((m) => new URL(m[1], "https://x.invalid/fx/access.html").pathname.slice(1));
  assert(refs.length === 4 && !refs.some((r) => /\.(?:png|svg)$/.test(r)), "two sheets, the picked look, script; the gecko is drawn in the page: " + refs);
  for (const r of refs) assert(to.has(r), "the panel names a file that the build has not: " + r);
  assert(/id="allow"/.test(accessPage) && /getElementById\("allow"\)/.test(accessSource), "the button the script waits for");
  assert(/permissions\.request\(ALL_SITES\)/.test(accessSource) && /origins: \["<all_urls>"\]/.test(accessSource), "asks for all websites");
  assert(/ACCESS_PANEL = "fx\/access\.html"/.test(platformSource), "the platform layer shows this file");
});

Deno.test("firefox build: the script control pages have no inline script, build no HTML from text, and name only files of the build", () => {
  const p = plan();
  const to = new Set(p.files.map((f) => f.to));
  for (const [name, page, url] of [["scripts.html", panelPage, "fx/scripts.html"], ["scripts-settings.html", settingsPage, "fx/scripts-settings.html"]]) {
    assert(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(page) && !/\son[a-z]+\s*=/i.test(page), name + ": no inline script or handler");
    const refs = Array.from(page.matchAll(/(?:src|href)="([^"]+)"/g)).map((m) => new URL(m[1], "https://x.invalid/" + url).pathname.slice(1));
    assert(refs.length >= 4, name + " refs: " + refs);
    for (const r of refs) assert(to.has(r), name + " names a file the build has not: " + r);
  }
  for (const [name, src] of [["scripts-panel.js", panelSource], ["scripts-settings.js", settingsSource], ["noscript.js", noscriptSource]]) {
    assert(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/.test(src), name + ": no HTML from text");
  }
  assert(/DOMParser\(\)\.parseFromString/.test(noscriptSource) && /importNode/.test(noscriptSource), "noscript.js parses <noscript> as an inert document");
  assert(/PANEL = "fx\/scripts\.html"/.test(scriptsSource) && M.page_action.default_popup === "fx/scripts.html", "the panel file is the address-bar panel");
  // Owner decision of 2026-12-08: Adgecko sends no Global Privacy Control; the settings page names Firefox's own switch.
  assert(settingsPage.includes("Tell websites not to sell or share my data") && !/globalPrivacyControl|Sec-GPC/i.test(scriptsSource + platformSource), "GPC: Firefox's switch is named, Adgecko sends nothing");
});

Deno.test("firefox build: a ruleset file over the size limit of addons.mozilla.org goes into parts that give the same rules", () => {
  const rules = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, priority: 1, action: { type: "block" }, condition: { requestDomains: ["h" + i + ".example"] } }));
  const parts = splitRules(rules, 400);
  assert(parts.length > 3, "parts: " + parts.length);
  for (const t of parts) assert(t.length <= 400 || JSON.parse(t).length === 1, "each part under the size");
  assert(JSON.stringify(parts.flatMap((t) => JSON.parse(t))) === JSON.stringify(rules), "the parts give the rules in order");
  assert(JSON.stringify(splitRules([], 400)) === '["[]"]', "an empty file is one empty part");
  const p = plan();
  for (const f of p.files) {
    const size = f.text !== undefined ? new TextEncoder().encode(f.text).length : Deno.statSync(new URL("../" + f.from, import.meta.url)).size;
    if (/\.(js|json|html|css)$/.test(f.to)) assert(size <= 4 * 1024 * 1024, f.to + " is " + size + " bytes: over the 4 MB of addons.mozilla.org");
  }
  for (const r of p.rulesets) {
    if (Deno.statSync(new URL("../" + r.path, import.meta.url)).size > PART_BYTES) assert(Array.isArray(r.parts) && r.parts.length > 1, r.id + " must be in parts");
  }
});
