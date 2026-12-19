#!/usr/bin/env node
// Builds the Firefox add-on from the same files as the Chrome extension.
//
//   node scripts/build-firefox.mjs [--out DIR] [--zip FILE]
//
// Default output: dist/firefox/ (not in git). With --zip, also a zip of that
// folder (the file for addons.mozilla.org, and for "Load Temporary Add-on").
//
// The build COPIES files. It changes no code file, so the package is its own
// source; .github/workflows/firefox-sign.yml still sends the tag's source to
// Mozilla, for the generators of the vendored files. What it writes itself:
//   manifest.json      the Chrome manifest with firefox/manifest.overlay.json
//                      applied (firefoxManifest below)
//   fx/rulesets.json   the static rulesets of the Chrome manifest, for the
//                      matcher (rulesetList below)
//   fx/rules/parts/    a ruleset file larger than PART_BYTES, cut into parts
//                      (splitRules below). addons.mozilla.org refuses a file
//                      that its linter cannot parse (more than 4 MB, a hard
//                      limit). The Chrome file is then not in the build;
//                      firefox/src/platform.js reads the parts, also for the
//                      worker's fetch of the Chrome path.
// What it copies:
//   every file of the Chrome package (scripts/lib/package_files.py, the same
//   list as scripts/pack-zip.sh), at the same path (but a cut ruleset file),
//   the .js, .html and .css files of firefox/src/ to fx/, its .svg icons to
//   fx/icons/, and the .json files of firefox/rules/ to fx/rules/.
//
// The background page loads: the Firefox files first, then the files of the
// shared worker's importScripts() call in their order, then the worker.
// Needs Node 22 or later (or Deno), Python 3 (python3, or python / py on
// Windows), and zip for --zip.
// Tests: test/firefox-build.test.js.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKER = "src/general-background.js";
// addons.mozilla.org: 4 MB per parsed file (its staff, 2021 and 2024; the
// linter prints 5 MB). 3 MB parts leave room for list growth.
export const PART_BYTES = 3 * 1024 * 1024;

// A rule array as JSON parts of at most maxBytes each (one rule per part at
// least). Each part is a JSON array of whole rules, in the original order.
export function splitRules(rules, maxBytes = PART_BYTES) {
  if (!Array.isArray(rules)) throw new Error("a ruleset file is not a JSON array");
  const parts = [];
  let cur = [];
  let size = 2;
  for (const r of rules) {
    const t = JSON.stringify(r);
    if (cur.length && size + t.length + 1 > maxBytes) {
      parts.push("[" + cur.join(",") + "]");
      cur = [];
      size = 2;
    }
    cur.push(t);
    size += t.length + 1;
  }
  if (cur.length || !parts.length) parts.push("[" + cur.join(",") + "]");
  return parts;
}

// Python 3 under the name this system has for it. On Windows "python3" is
// often only a pointer to the app store, so it is tried last there.
function python(args) {
  const names = process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
  let last;
  for (const exe of names) {
    try {
      return execFileSync(exe, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) { last = e; }
  }
  throw new Error("Python 3 did not run the package list (" + names.join(", ") + "): " + (last && last.message ? last.message : last));
}

// The importScripts("a.js", "b.js") targets of the worker, as package paths.
// String literals only, as the package tool demands.
export function workerImports(workerText, workerPath = WORKER) {
  const out = [];
  const dir = path.posix.dirname(workerPath);
  const calls = workerText.matchAll(/\bimportScripts\s*\(([^)]*)\)/g);
  for (const call of calls) {
    const args = call[1].split(",").map((a) => a.trim()).filter(Boolean);
    for (const a of args) {
      const m = /^(["'])([^"'\\]+)\1$/.exec(a);
      if (!m) throw new Error("importScripts argument is not a string literal: " + a);
      out.push(path.posix.normalize(path.posix.join(dir, m[2])));
    }
  }
  return out;
}

export function firefoxVersion(chromeVersion, revision) {
  if (!/^\d+(\.\d+){1,2}$/.test(String(chromeVersion))) throw new Error("Chrome version is not a.b or a.b.c: " + chromeVersion);
  if (revision === undefined || revision === 0) return chromeVersion;
  if (!Number.isInteger(revision) || revision < 0 || revision > 65535) throw new Error("overlay revision must be an integer from 0 to 65535");
  const parts = String(chromeVersion).split(".");
  while (parts.length < 3) parts.push("0");
  return parts.concat(String(revision)).join(".");
}

export function rulesetList(chromeManifest) {
  const res = (chromeManifest.declarative_net_request && chromeManifest.declarative_net_request.rule_resources) || [];
  return res.map((r) => ({ id: r.id, path: r.path, enabled: r.enabled !== false }));
}

// The Firefox manifest: the Chrome manifest with the overlay applied.
export function firefoxManifest(chromeManifest, overlay, workerText) {
  const m = JSON.parse(JSON.stringify(chromeManifest));
  if (m.manifest_version !== 3) throw new Error("the Chrome manifest is not Manifest V3");
  const worker = m.background && m.background.service_worker;
  if (typeof worker !== "string") throw new Error("the Chrome manifest has no background.service_worker");
  for (const k of overlay.remove || []) delete m[k];
  const drop = new Set(overlay.permissions_remove || []);
  m.permissions = (m.permissions || []).filter((p) => !drop.has(p));
  for (const p of overlay.permissions_add || []) if (!m.permissions.includes(p)) m.permissions.push(p);
  m.host_permissions = (m.host_permissions || []).slice();
  for (const h of overlay.host_permissions_add || []) if (!m.host_permissions.includes(h)) m.host_permissions.push(h);
  m.version = firefoxVersion(m.version, overlay.revision);
  // Firefox has no extension service worker: a background page that unloads
  // when idle, with the files in the order the worker asks for them.
  m.background = { scripts: (overlay.background_first || []).concat(workerImports(workerText, worker), [worker]) };
  // Firefox can run the zero-delay timer in flags.js between two
  // document_start groups. Register the ordinary-site guards first so
  // they receive the initial port before the request window closes.
  const scripts = m.content_scripts || [];
  const guards = scripts.findIndex((c) => (c.js || []).includes("src/guards/popups.js"));
  const flags = scripts.findIndex((c) => c.matches.includes("http://*/*") && (c.js || []).includes("src/settings/flags.js"));
  if (flags >= 0 && guards > flags) {
    const [group] = scripts.splice(guards, 1);
    scripts.splice(flags, 0, group);
  }
  // Content scripts of the Firefox build only, after the shared ones.
  if (Array.isArray(overlay.content_scripts_add) && overlay.content_scripts_add.length) {
    m.content_scripts = (m.content_scripts || []).concat(JSON.parse(JSON.stringify(overlay.content_scripts_add)));
  }
  for (const [k, v] of Object.entries(overlay.set || {})) m[k] = v;
  const gecko = m.browser_specific_settings && m.browser_specific_settings.gecko;
  if (!gecko || !gecko.id || !gecko.strict_min_version || !gecko.data_collection_permissions) {
    throw new Error("the overlay must set gecko.id, gecko.strict_min_version and gecko.data_collection_permissions");
  }
  return m;
}

// Every file of the build: [{ to, from }] for a copy, [{ to, text }] for a
// file that the build writes.
export function plan(root = ROOT) {
  const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
  const chromeManifest = JSON.parse(read("manifest.json"));
  const overlay = JSON.parse(read("firefox/manifest.overlay.json"));
  const manifest = firefoxManifest(chromeManifest, overlay, read(chromeManifest.background.service_worker));
  const listed = python(["-I", path.join(root, "scripts/lib/package_files.py"), "--root", root])
    .split(/\r?\n/).map((l) => l.trim().replace(/\\/g, "/")).filter(Boolean);
  const rulesets = rulesetList(chromeManifest);
  const files = [];
  // Ruleset files too large for addons.mozilla.org: parts instead.
  const cut = new Set();
  for (const r of rulesets) {
    const p = path.join(root, r.path);
    if (!fs.existsSync(p) || fs.statSync(p).size <= PART_BYTES) continue;
    const parts = splitRules(JSON.parse(read(r.path)));
    r.parts = parts.map((text, i) => {
      const to = "fx/rules/parts/" + r.id + "." + (i + 1) + ".json";
      files.push({ to, text: text + "\n" });
      return to;
    });
    cut.add(r.path);
  }
  for (const p of listed) if (p !== "manifest.json" && !cut.has(p)) files.push({ to: p, from: p });
  const fxDir = path.join(root, "firefox/src");
  for (const name of fs.readdirSync(fxDir).sort()) {
    if (name.endsWith(".js") || name.endsWith(".html") || name.endsWith(".css")) files.push({ to: "fx/" + name, from: "firefox/src/" + name });
  }
  const iconDir = path.join(fxDir, "icons");
  if (fs.existsSync(iconDir)) {
    for (const name of fs.readdirSync(iconDir).sort()) if (name.endsWith(".svg")) files.push({ to: "fx/icons/" + name, from: "firefox/src/icons/" + name });
  }
  const rulesDir = path.join(root, "firefox/rules");
  if (fs.existsSync(rulesDir)) {
    for (const name of fs.readdirSync(rulesDir).sort()) if (name.endsWith(".json")) files.push({ to: "fx/rules/" + name, from: "firefox/rules/" + name });
  }
  files.push({ to: "fx/rulesets.json", text: JSON.stringify(rulesets, null, 2) + "\n" });
  files.push({ to: "manifest.json", text: JSON.stringify(manifest, null, 2) + "\n" });
  files.sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
  const have = new Set(files.map((f) => f.to));
  const need = manifest.background.scripts.concat(...(manifest.content_scripts || []).map((c) => (c.js || []).concat(c.css || [])));
  for (const p of need) if (!have.has(p)) throw new Error("the manifest names a file that the build does not have: " + p);
  for (const r of rulesets) {
    for (const p of r.parts || [r.path]) if (!have.has(p)) throw new Error("ruleset file missing: " + p);
  }
  for (const f of files) {
    const size = f.text !== undefined ? Buffer.byteLength(f.text) : fs.statSync(path.join(root, f.from)).size;
    if (/\.(js|json|html|css|mjs)$/.test(f.to) && size > 4 * 1024 * 1024) throw new Error(f.to + " is larger than 4 MB: addons.mozilla.org refuses it");
  }
  return { manifest, files, rulesets };
}

function sourceEpoch(root) {
  const env = Number(process.env.SOURCE_DATE_EPOCH);
  if (Number.isInteger(env) && env > 0) return env;
  try {
    const t = Number(execFileSync("git", ["-C", root, "log", "-1", "--format=%ct"], { encoding: "utf8" }).trim());
    if (Number.isInteger(t) && t > 0) return t;
  } catch { /* not a git checkout */ }
  return 315532800; // zip times start in 1980
}

export function build({ root = ROOT, out = path.join(ROOT, "dist/firefox"), zip = null } = {}) {
  const { manifest, files } = plan(root);
  fs.rmSync(out, { recursive: true, force: true });
  const epoch = Math.max(sourceEpoch(root), 315532800);
  for (const f of files) {
    const dest = path.join(out, f.to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (f.from) fs.copyFileSync(path.join(root, f.from), dest);
    else fs.writeFileSync(dest, f.text);
    fs.chmodSync(dest, 0o644);
    fs.utimesSync(dest, epoch, epoch);
  }
  if (zip) {
    // Same recipe as scripts/pack-zip.sh: sorted names, one time for every
    // entry, no extra fields, so two builds of one commit give the same bytes.
    const zipPath = path.resolve(zip);
    fs.rmSync(zipPath, { force: true });
    execFileSync("zip", ["-q", "-X", "-D", zipPath, "-@"], { cwd: out, input: files.map((f) => f.to).join("\n") + "\n", env: Object.assign({}, process.env, { TZ: "UTC" }) });
  }
  return { manifest, files, out, zip };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const out = opt("--out") ? path.resolve(opt("--out")) : path.join(ROOT, "dist/firefox");
  const r = build({ out, zip: opt("--zip") });
  console.log(`Wrote ${path.relative(process.cwd(), r.out) || "."} (${r.files.length} files), version ${r.manifest.version}` + (r.zip ? `, and ${r.zip}` : ""));
}
