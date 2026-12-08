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
import { firefoxManifest, firefoxVersion, plan, rulesetList, workerImports } from "../scripts/build-firefox.mjs";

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
  const want = ["fx/engine.js", "fx/platform.js", "fx/responses.js"].concat(imports, ["src/general-background.js"]);
  assert(JSON.stringify(M.background.scripts) === JSON.stringify(want), "order: " + JSON.stringify(M.background.scripts));
  let threw = false;
  try { workerImports('importScripts("a.js", name);'); } catch { threw = true; }
  assert(threw, "an importScripts argument that is not a string literal stops the build");
});

Deno.test("firefox build: request permissions replace declarativeNetRequest, and no permission is there for a later feature", () => {
  assert(!M.permissions.includes("declarativeNetRequest"), "no declarativeNetRequest");
  // webRequestFilterResponse: firefox/src/responses.js (Manifest V3 needs it for filterResponseData).
  assert(JSON.stringify(M.permissions.slice().sort()) === JSON.stringify(["alarms", "storage", "webRequest", "webRequestBlocking", "webRequestFilterResponse"]), "permissions: " + M.permissions);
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

Deno.test("firefox build: content scripts, popup, settings page and icons are the Chrome ones", () => {
  for (const k of ["content_scripts", "action", "icons", "options_ui"]) assert(JSON.stringify(M[k]) === JSON.stringify(chromeManifest[k]), k + " differs from the Chrome manifest");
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
  const out = new Deno.Command("python3", { args: ["-I", "scripts/lib/package_files.py", "--root", "."], cwd: new URL("../", import.meta.url) }).outputSync();
  const chromeFiles = new TextDecoder().decode(out.stdout).split(/\r?\n/).filter(Boolean);
  assert(chromeFiles.length > 50, "package list: " + chromeFiles.length);
  for (const f of chromeFiles) {
    const entry = p.files.find((x) => x.to === f);
    assert(entry, "missing in the Firefox build: " + f);
    if (f !== "manifest.json") assert(entry.from === f, f + " is a copy of the same file");
  }
  for (const f of ["fx/access.html", "fx/access.js", "fx/engine.js", "fx/platform.js", "fx/responses.js", "fx/rules/youtube-responses.json", "fx/rulesets.json", "manifest.json"]) assert(to.includes(f), "missing: " + f);
  assert(to.length === chromeFiles.length + 7, "no other file: " + to.filter((f) => !chromeFiles.includes(f)));
  assert(JSON.parse(p.files.find((f) => f.to === "manifest.json").text).background.scripts.length === M.background.scripts.length, "the written manifest is the Firefox manifest");
});

Deno.test("firefox build: the Firefox files ask for no remote code and name no rule-table API of the browser", () => {
  for (const [name, src] of [["engine.js", engineSource], ["platform.js", platformSource], ["access.js", accessSource], ["responses.js", responsesSource]]) {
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
  assert(refs.length === 3, "stylesheet, icon, script: " + refs);
  for (const r of refs) assert(to.has(r), "the panel names a file that the build has not: " + r);
  assert(/id="allow"/.test(accessPage) && /getElementById\("allow"\)/.test(accessSource), "the button the script waits for");
  assert(/permissions\.request\(ALL_SITES\)/.test(accessSource) && /origins: \["<all_urls>"\]/.test(accessSource), "asks for all websites");
  assert(/ACCESS_PANEL = "fx\/access\.html"/.test(platformSource), "the platform layer shows this file");
});
