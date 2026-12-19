// Audit of 0.3.28, MEDIUM-03: script control of the Firefox build must not
// take a public suffix (github.io, co.uk, a.run.app) or the parent of a shared
// platform (googleusercontent.com, amazonaws.com) as one site. Before the fix
// a NoScript import or a choice of "github.io" allowed the scripts of every
// github.io site. A single-service platform (live.com: in NoScript's own
// defaults) stays one owner. UNVERIFIED in a real Firefox.
import { loadFirefoxBackground, ORIGIN, settle } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const blocked = (r) => !!(r && r.cancel === true);
const PAGE = "https://news.example/article";
const script = (url, extra) => Object.assign({ url, type: "script", originUrl: PAGE, documentUrl: PAGE }, extra);
const PANEL = { id: "@adgecko.test", url: ORIGIN + "/fx/scripts.html" };

async function load(fxScripts) {
  const local = { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} };
  if (fxScripts) local.fxScripts = fxScripts;
  const w = loadFirefoxBackground({ local });
  await w.platform.ready;
  await w.scripts.ready;
  await settle();
  return w;
}
const change = (w, c) => w.send({ source: "adgecko-fx", type: "scripts-change", change: c }, PANEL);

Deno.test("firefox scripts: a NoScript import skips public suffixes and shared platform parents, and says why (MEDIUM-03)", async () => {
  const w = await load({ v: 1, mode: "strict" });
  const backup = { policy: { sites: {
    trusted: ["§:github.io", "co.uk", "*.a.run.app", "googleusercontent.com", "amazonaws.com", "§:cloudfront.net", "live.com", "ajax.googleapis.com", "me.github.io", "shop.co.uk"],
    untrusted: ["§:blogspot.com", "bad.example"],
  } } };
  const res = await change(w, { op: "import-noscript", text: JSON.stringify(backup) });
  assert(res.ok, JSON.stringify(res));
  const r = res.config.importResult;
  assert(JSON.stringify(r.addedAllow) === JSON.stringify(["live.com", "ajax.googleapis.com", "me.github.io", "shop.co.uk"]), "allowed: " + JSON.stringify(r.addedAllow));
  assert(JSON.stringify(r.addedBlock) === '["bad.example"]', "blocked: " + JSON.stringify(r.addedBlock));
  const why = Object.fromEntries(r.skippedSamples.map((x) => [x.entry, x.why]));
  for (const e of ["§:github.io", "co.uk", "*.a.run.app", "§:cloudfront.net", "§:blogspot.com"]) assert(/^a public suffix, which covers the sites of many owners/.test(why[e] || ""), e + ": " + why[e]);
  for (const e of ["googleusercontent.com", "amazonaws.com"]) assert(/^a shared platform, which covers the sites of many owners/.test(why[e] || ""), e + ": " + why[e]);
  assert(r.skipped === 7, "skipped: " + r.skipped);
  await settle();
  assert(blocked(await w.request(script("https://someone.github.io/x.js"))), "another github.io site stays blocked in strict");
  assert(!blocked(await w.request(script("https://me.github.io/x.js"))), "the github.io site in the file runs");
  assert(!blocked(await w.request(script("https://widgets.live.com/x.js"))), "live.com (one owner) still covers its subdomains");
});

Deno.test("firefox scripts: a choice for a bare public suffix is refused; nothing changes (MEDIUM-03)", async () => {
  const w = await load({ v: 1, mode: "strict" });
  const before = JSON.stringify(w.local.fxScripts || null);
  for (const host of ["github.io", "co.uk", "a.run.app", "cloudfront.net"]) {
    for (const scope of ["everywhere", "site"]) {
      const res = await change(w, { op: "allow", host, site: "news.example", scope });
      assert(res.ok === false && /public suffix/.test(res.error), host + " " + scope + ": " + JSON.stringify(res));
    }
  }
  assert(JSON.stringify(w.local.fxScripts || null) === before, "nothing saved");
  // A site under it is fine.
  const ok = await change(w, { op: "allow", host: "cdn.me.github.io", site: "news.example", scope: "everywhere" });
  assert(ok.ok && ok.config.allowEverywhere.includes("me.github.io"), JSON.stringify(ok));
});

Deno.test("firefox scripts: a wide entry already saved (an old import) stands for that host only (MEDIUM-03)", async () => {
  const w = await load({ v: 1, mode: "strict", allowEverywhere: ["github.io", "googleusercontent.com", "live.com"], blockEverywhere: [] });
  await settle();
  assert(blocked(await w.request(script("https://someone.github.io/x.js"))), "github.io does not cover its tenants");
  assert(blocked(await w.request(script("https://lh3.googleusercontent.com/x.js"))), "googleusercontent.com does not cover its tenants");
  assert(!blocked(await w.request(script("https://googleusercontent.com/x.js"))), "the exact host still matches");
  assert(!blocked(await w.request(script("https://widgets.live.com/x.js"))), "a single-service platform covers its subdomains");
  // A shared platform parent cannot be chosen for allow or block either (every site under it belongs to someone else).
  const before = JSON.stringify(w.local.fxScripts);
  for (const host of ["amazonaws.com", "googleusercontent.com"]) {
    for (const scope of ["everywhere", "site"]) {
      for (const op of ["allow", "block"]) {
        const res = await change(w, { op, host, site: "news.example", scope });
        assert(res.ok === false && /shared platform/.test(res.error), `${op} ${host} ${scope}: ${JSON.stringify(res)}`);
      }
    }
  }
  assert(JSON.stringify(w.local.fxScripts) === before, "refused shared platform choices leave settings unchanged");
  assert(blocked(await w.request(script("https://bucket.s3.amazonaws.com/x.js"))), "a tenant of amazonaws.com stays blocked");
});
