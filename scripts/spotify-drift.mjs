// Spotify drift alarm: fetch the public, signed-out web-player code and check
// that the strings Adgecko's Spotify part depends on are still there.
// No account, no extension, no browser. Research 2026-12-06, quick win 7.
//
//   node scripts/spotify-drift.mjs            (live: open.spotify.com)
//   node scripts/spotify-drift.mjs --dir D    (offline: every .js file in D)
//
// Exit 0: all found. Exit 1: a marker is missing (look before the next sync).
// Exit 2: the page or a bundle could not be fetched.
import fs from "node:fs"; import path from "node:path";
import { MARKERS, checkMarkers, bundleUrls } from "./lib/spotify-markers.mjs";
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
const i = process.argv.indexOf("--dir");
let texts, names;
if (i > 0) {
  const dir = process.argv[i + 1];
  names = fs.readdirSync(dir).filter((f) => f.endsWith(".js"));
  texts = names.map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
} else {
  const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA } }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.text(); };
  try {
    names = bundleUrls(await get("https://open.spotify.com/"));
    if (!names.length) throw new Error("no web-player bundle named on the page");
    texts = await Promise.all(names.map(get));
  } catch (e) { console.error("fetch failed:", e.message); process.exit(2); }
}
console.log(`checked ${names.length} files: ${names.map((n) => path.basename(n)).join(", ")}`);
const { missing } = checkMarkers(texts);
for (const m of MARKERS) console.log(`${missing.includes(m) ? "MISSING" : "ok     "} ${m.text}  (${m.why})`);
process.exit(missing.length ? 1 : 0);
