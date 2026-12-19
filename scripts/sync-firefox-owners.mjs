#!/usr/bin/env -S deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com
// Same-owner site groups for the script control of the Firefox build.
//
//   deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com \
//     scripts/sync-firefox-owners.mjs [--check] [--commit <40-hex commit>]
//
// In balanced mode a page runs the scripts of its own site and of the sites
// that belong to the same owner (x.com and twimg.com). Privacy Badger keeps
// such a list by hand (src/js/multiDomainFirstParties.js, EFF, GPLv3 or later,
// the licence of Adgecko too). This script reads that file at one commit of
// EFForg/privacybadger as data (the array text is parsed as JSON, no code
// runs) and writes firefox/rules/script-owners.json for firefox/src/scripts.js.
// Not used: Disconnect's entity list (the source of Firefox's own list). Its
// licence is CC BY-NC-SA 4.0 (its "license" field, read 2026-12-08), which a
// GPLv3 add-on cannot ship.
// Domains where anyone can put a file (USER_CONTENT) are taken out of every
// group: a page of the owner must not run a stranger's script because it sits
// on the owner's upload host.
// Without --commit the commit in the existing file is used again.
// --check writes nothing and exits 1 when the file would change.

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const OUT = ROOT + "firefox/rules/script-owners.json";
const REPO = "EFForg/privacybadger";
const FILE = "src/js/multiDomainFirstParties.js";
const SHA_RE = /^[0-9a-f]{40}$/;

// Upload, user-page and storage hosts. The script control keeps them out of
// the same-owner groups; a user can still allow one on one site.
export const USER_CONTENT = [
  "googleusercontent.com", "appspot.com", "blogspot.com", "windows.net", "azurewebsites.net", "azureedge.net",
  "cloudfront.net", "amazonaws.com", "amazonaws.cn", "github.io", "githubusercontent.com", "imgur.com", "reddituploads.com",
  "discordapp.com", "discordapp.net", "herokuapp.com", "firebaseapp.com", "web.app", "pages.dev", "workers.dev",
  "netlify.app", "vercel.app", "wordpress.com", "tumblr.com", "dropboxusercontent.com", "sharepoint.com",
  "aliyuncs.com", "alicdn.com", "bcebos.com", "myqcloud.com", "qiniucdn.com", "storage.googleapis.com",
  "oraclecloud.com", "r2.dev", "r2.cloudflarestorage.com", "digitaloceanspaces.com", "linodeobjects.com", "backblazeb2.com",
  "parastorage.com", "wixstatic.com", "wixmp.com", "wixsite.com", "weebly.com", "myshopify.com", "shopifycdn.com",
  "cloudflareinsights.com", "omtrdc.net", "msads.net", "ebayrtm.com", "overture.com", "mmstat.com", "tanx.com",
];

// The array literal of the file, as data. Throws when the file no longer has
// the expected shape (a review is then needed).
export function parseGroups(text) {
  const at = text.indexOf("multiDomainFirstPartiesArray");
  if (at < 0) throw new Error("multiDomainFirstPartiesArray not found");
  const start = text.indexOf("[", at);
  let depth = 0;
  let end = -1;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) { end = i; break; }
  }
  if (end < 0) throw new Error("the array has no end");
  const body = text.slice(start, end + 1)
    .replace(/^\s*\/\/.*$/gm, "") // whole-line comments
    .replace(/,(\s*\])/g, "$1"); // trailing commas
  const groups = JSON.parse(body);
  if (!Array.isArray(groups) || !groups.every((g) => Array.isArray(g) && g.every((d) => typeof d === "string"))) {
    throw new Error("unexpected shape");
  }
  return groups;
}

const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export function cleanGroups(groups) {
  const isDropped = (d) => USER_CONTENT.some((u) => d === u || d.endsWith("." + u));
  const seen = new Set();
  const out = [];
  const removed = [];
  for (const g of groups) {
    const kept = [];
    for (const raw of g) {
      const d = raw.trim().toLowerCase();
      if (!DOMAIN_RE.test(d)) throw new Error("not a domain: " + JSON.stringify(raw));
      if (isDropped(d)) { removed.push(d); continue; }
      if (seen.has(d)) continue; // a domain in two groups: the first group keeps it
      seen.add(d);
      kept.push(d);
    }
    if (kept.length >= 2) out.push(kept);
  }
  return { groups: out, removed: removed.sort() };
}

async function main() {
  const args = Deno.args;
  const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const check = args.includes("--check");
  let old = null;
  try { old = JSON.parse(await Deno.readTextFile(OUT)); } catch { /* first run */ }
  const commit = arg("--commit") || (old && old.source && old.source.commit);
  if (!SHA_RE.test(commit || "")) throw new Error("give --commit <40-hex commit of " + REPO + "> (review the file at that commit first)");
  const url = "https://raw.githubusercontent.com/" + REPO + "/" + commit + "/" + FILE;
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ": HTTP " + res.status);
  const { groups, removed } = cleanGroups(parseGroups(await res.text()));
  if (groups.length < 100) throw new Error("only " + groups.length + " groups: the file changed its shape");
  const data = {
    _about: "Generated by scripts/sync-firefox-owners.mjs. Do not edit. Same-owner site groups for firefox/src/scripts.js, from Privacy Badger's " + FILE + " (EFF, GPLv3 or later).",
    source: { repo: REPO, file: FILE, commit },
    removed_user_content: removed,
    groups,
  };
  // One group per line: small diffs when a group changes.
  const head = JSON.stringify(Object.assign({}, data, { groups: [] }), null, 1).replace(/\[\]\n\}$/, "");
  const text = head + "[\n" + groups.map((g) => "  " + JSON.stringify(g)).join(",\n") + "\n ]\n}\n";
  const same = old !== null && JSON.stringify(old.groups) === JSON.stringify(groups) && old.source && old.source.commit === commit;
  if (check) {
    console.log(same ? "unchanged: " + groups.length + " groups" : "CHANGED: run without --check and review the diff");
    if (!same) Deno.exit(1);
    return;
  }
  await Deno.writeTextFile(OUT, text);
  console.log("wrote firefox/rules/script-owners.json: " + groups.length + " groups, " + groups.reduce((n, g) => n + g.length, 0) + " domains, removed " + removed.join(", "));
}

if (import.meta.main) await main();
