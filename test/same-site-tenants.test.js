// Audit of 0.3.28, HIGH-01 and MEDIUM-01: "same site" for the hosts of a
// shared cloud shard and of shared registries.
//
// HIGH-01: registrableDomain() of src/threat/psl.js did not count the
// children of the regional wildcard bases (*.run.app, *.r.appspot.com,
// *.digitaloceanspaces.com, *.compute.amazonaws.com, ...) as suffixes, so
// svc1.a.run.app and svc2.a.run.app were one site "a.run.app". The Firefox
// build uses that answer for script control ("own" scripts, the site key of
// a choice), the matcher (firstParty / thirdParty rules) and the pop-up
// blocker.
// MEDIUM-01: the popup guard in pages (src/guards/popups.js) had a small
// copy with a rule of thumb: live.com hid onedrive.live.com, S3 buckets and
// Cloud Run services were one site, eu.org and tokyo.jp tenants were one
// site, and a.shop.io and b.shop.io were two. It now has the same data as
// psl.js, and siteOf() must give registrableDomain()'s answer for every
// name of that data.
import "../src/threat/psl.js";
import "../firefox/src/engine.js";
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import { unwrapMain } from "./fixtures/main-source.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const PS = globalThis.GeckoPublicSuffix;
const E = globalThis.GeckoFxEngine;
const guard = () => { const g = {}; new Function(`${unwrapMain(popupsSource)}\nreturn installPopupGuard;`)()(g); return g; };

// [host, its site]: two tenants of one shard or registry are two sites.
const TENANTS = [
  ["svc1.a.run.app", "svc1.a.run.app"], ["svc2.a.run.app", "svc2.a.run.app"], ["deep.svc1.a.run.app", "svc1.a.run.app"],
  ["app1.uc.r.appspot.com", "app1.uc.r.appspot.com"], ["app2.uc.r.appspot.com", "app2.uc.r.appspot.com"],
  ["bucket1.nyc3.digitaloceanspaces.com", "bucket1.nyc3.digitaloceanspaces.com"], ["bucket2.nyc3.digitaloceanspaces.com", "bucket2.nyc3.digitaloceanspaces.com"],
  ["ec2-1.us-west-1.compute.amazonaws.com", "ec2-1.us-west-1.compute.amazonaws.com"], ["web.us-central1.hosted.app", "web.us-central1.hosted.app"],
  ["api.uc.gateway.dev", "api.uc.gateway.dev"], ["box.eastus.azurecontainer.io", "box.eastus.azurecontainer.io"],
];
// The popup guard's old copy got these wrong; psl.js and the guard agree now.
const GUARD = [
  ["alice.onedrive.live.com", "alice.onedrive.live.com"], ["bob.onedrive.live.com", "bob.onedrive.live.com"],
  ["a.s3.amazonaws.com", "a.s3.amazonaws.com"], ["b.s3.us-east-2.amazonaws.com", "b.s3.us-east-2.amazonaws.com"],
  ["alice.eu.org", "alice.eu.org"], ["bob.uk.com", "bob.uk.com"], ["news.tokyo.jp", "news.tokyo.jp"], ["town.on.ca", "town.on.ca"],
  // Not a suffix: shop.io is one site, its subdomains are part of it.
  ["a.shop.io", "shop.io"], ["b.shop.io", "shop.io"], ["www.art.co", "art.co"],
  // Unchanged answers.
  ["www.bbc.co.uk", "bbc.co.uk"], ["x.github.io", "x.github.io"], ["deep.x.github.io", "x.github.io"], ["news.example.", "news.example"],
];

Deno.test("same site: the tenants of a shared cloud shard are sites of their own (psl.js and the popup guard)", () => {
  const g = guard();
  for (const [h, site] of TENANTS) {
    assert(PS.registrableDomain(h) === site, "psl.js: " + h + " -> " + PS.registrableDomain(h) + ", want " + site);
    assert(g.siteOf(h) === site, "popup guard: " + h + " -> " + g.siteOf(h) + ", want " + site);
  }
  // The shard itself is a public suffix now, and still refused as a block or an allow.
  for (const shard of ["a.run.app", "uc.r.appspot.com", "nyc3.digitaloceanspaces.com", "us-west-1.compute.amazonaws.com"]) {
    assert(PS.isPublicSuffix(shard), "public suffix: " + shard);
    assert(/public suffix/.test(PS.suffixReason(shard) || ""), "refused: " + shard);
  }
  // A suffix or a platform parent is its own site (callers compare sites).
  assert(PS.registrableDomain("github.io") === "github.io" && g.siteOf("github.io") === "github.io", "a bare suffix is its own site");
});

Deno.test("same site: the popup guard's copy gives psl.js's answer (shadowed platforms, S3, eu.org, tokyo.jp, shop.io)", () => {
  const g = guard();
  for (const [h, site] of GUARD) {
    assert(g.siteOf(h) === site, "popup guard: " + h + " -> " + g.siteOf(h) + ", want " + site);
    assert(PS.registrableDomain(h.replace(/\.$/, "")) === site, "psl.js: " + h + " -> " + PS.registrableDomain(h));
  }
  const loc = (h) => ({ href: "https://" + h + "/", hostname: h });
  assert(!g.sameSiteOrAllowed("https://bob.onedrive.live.com/x", loc("alice.onedrive.live.com")), "two OneDrive users are two sites");
  assert(!g.sameSiteOrAllowed("https://b.s3.amazonaws.com/x", loc("a.s3.amazonaws.com")), "two buckets are two sites");
  assert(!g.sameSiteOrAllowed("https://svc2.a.run.app/x", loc("svc1.a.run.app")), "two Cloud Run services are two sites");
  assert(g.sameSiteOrAllowed("https://b.shop.io/x", loc("a.shop.io")), "a.shop.io and b.shop.io are one site");
});

Deno.test("same site: siteOf() of the popup guard equals registrableDomain() for every name of the data and two levels below it", () => {
  const g = guard();
  const d = PS.DATA;
  const expand = (list, deep) => list.concat(Object.entries(deep).flatMap(([p, ls]) => ls.split(" ").map((l) => l + "." + p)));
  const names = new Set();
  const add = (s) => { names.add(s); names.add("x." + s); names.add("y.x." + s); };
  for (const s of expand(d.suffixes, d.icannDeep).concat(expand(d.privateSuffixes, d.privateDeep))) add(s);
  for (const s of [].concat(d.platforms, d.wildcardTlds, d.wildcardBases, d.icannExceptions, d.privateWildcardBases, d.serviceHosts)) add(s);
  const bad = [];
  for (const h of names) if (g.siteOf(h) !== PS.registrableDomain(h)) bad.push(h + ": " + g.siteOf(h) + " vs " + PS.registrableDomain(h));
  assert(names.size > 25000 && bad.length === 0, names.size + " names, " + bad.length + " differ: " + bad.slice(0, 5).join(" | "));
});

Deno.test("same site: the popup guard reads its tables with captured built-ins (a page changed them before the first check)", () => {
  const g = guard();
  const saved = { split: String.prototype.split, indexOf: String.prototype.indexOf, slice: String.prototype.slice, create: Object.create };
  try {
    String.prototype.split = () => ["x"];
    String.prototype.indexOf = () => -1;
    String.prototype.slice = () => "";
    Object.create = () => ({});
    assert(g.siteOf("svc1.a.run.app") === "svc1.a.run.app" && g.siteOf("www.example.co.uk") === "example.co.uk", "first check under changed built-ins");
  } finally {
    String.prototype.split = saved.split; String.prototype.indexOf = saved.indexOf; String.prototype.slice = saved.slice; Object.create = saved.create;
  }
});

Deno.test("same site: the Firefox matcher treats a request between two Cloud Run services as third-party", () => {
  const engine = E.createEngine({ site: PS.registrableDomain });
  engine.setRules("t", [{ id: 1, priority: 1, action: { type: "block" }, condition: { urlFilter: "/track.js", domainType: "thirdParty" } }]);
  const third = engine.evaluate({ url: "https://svc2.a.run.app/track.js", type: "script", method: "get", initiator: "svc1.a.run.app" });
  const first = engine.evaluate({ url: "https://cdn.svc1.a.run.app/track.js", type: "script", method: "get", initiator: "svc1.a.run.app" });
  assert(third.action === "block", "another tenant's script is third-party: " + third.action);
  assert(first.action === "none", "the service's own subdomain is first-party: " + first.action);
});
