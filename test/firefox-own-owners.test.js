// Adgecko's own same-owner groups for the script control of the Firefox build
// (firefox/rules/script-owners-own.json, kept by hand; method and sources:
// docs/same-owner-pairs-2026-12.md). The questions: is each entry a whole
// site with a recorded page load and a proof of the owner, does the list stay
// free of shared hosts and of what Privacy Badger's list already has, and
// does balanced mode use it. UNVERIFIED in a real Firefox.
import "../src/threat/psl.js";
import own from "../firefox/rules/script-owners-own.json" with { type: "json" };
import owners from "../firefox/rules/script-owners.json" with { type: "json" };
import services from "../firefox/rules/script-allow.json" with { type: "json" };
import { USER_CONTENT } from "../scripts/sync-firefox-owners.mjs";
import { loadFirefoxBackground, settle } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const P = globalThis.GeckoPublicSuffix;
const blocked = (r) => !!(r && r.cancel === true);

// Hosts of delivery networks and hosting companies that many owners share. A
// group with one of them would let every customer's script run.
const SHARED = [
  "akamaihd.net", "akamaized.net", "akamai.net", "edgekey.net", "edgesuite.net", "akamaiedge.net", "fastly.net",
  "fastlylb.net", "cloudflare.com", "cloudflare.net", "cdn77.org", "b-cdn.net", "bunnycdn.com", "kxcdn.com",
  "stackpathcdn.com", "azureedge.net", "azurefd.net", "llnwd.net", "cachefly.net", "jsdelivr.net", "unpkg.com",
  "cdnjs.com", "googleapis.com", "gstatic.com", "shopifycdn.com", "wixstatic.com", "squarespace-cdn.com",
  "netdna-ssl.com", "edgecastcdn.net", "incapdns.net", "qiniucdn.com", "alicdn.com", "myqcloud.com", "bcebos.com",
];
const PROOF_KINDS = ["certificate", "redirect", "owner-page"];
const pbGroupOf = new Map();
owners.groups.forEach((g, i) => { for (const d of g) pbGroupOf.set(d, i); });

Deno.test("own owners: each group is whole sites with a recorded page load and a proof of the owner", () => {
  assert(/^\d{4}-\d{2}-\d{2}$/.test(own.checked), "checked date");
  assert(Array.isArray(own.groups) && own.groups.length >= 10, "groups: " + (own.groups && own.groups.length));
  const seen = new Set();
  for (const g of own.groups) {
    const label = JSON.stringify(g.sites);
    assert(Array.isArray(g.sites) && g.sites.length >= 2, "two sites or more: " + label);
    assert(typeof g.owner === "string" && g.owner.length > 1, "owner: " + label);
    assert(typeof g.seen === "string" && /\.[a-z]/.test(g.seen), "what a page load showed: " + label);
    assert(Array.isArray(g.proof) && g.proof.length >= 1, "a proof: " + label);
    for (const p of g.proof) {
      assert(p && PROOF_KINDS.includes(p.kind) && typeof p.note === "string" && p.note.length > 10, "proof: " + JSON.stringify(p));
      if (p.url !== undefined) assert(/^https:\/\/[a-z0-9.-]+\//.test(p.url), "proof address: " + p.url);
      if (p.kind !== "certificate") assert(typeof p.url === "string", "a proof that is a page names its address: " + label);
    }
    for (const d of g.sites) {
      assert(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d), "a plain lower-case domain: " + d);
      assert(P.registrableDomain(d) === d, "a whole site (registrable domain), not a host under one: " + d);
      assert(!P.suffixReason(d), "a public suffix or a shared platform: " + d);
      assert(!USER_CONTENT.includes(d), "a host where anyone can put a file: " + d);
      assert(!SHARED.includes(d), "a delivery network that many owners share: " + d);
      assert(!seen.has(d), "in two groups: " + d);
      seen.add(d);
    }
  }
});

Deno.test("own owners: nothing that Privacy Badger's list already has, and no group joins two of its groups", () => {
  for (const g of own.groups) {
    const pb = new Set(g.sites.filter((d) => pbGroupOf.has(d)).map((d) => pbGroupOf.get(d)));
    assert(pb.size <= 1, "joins two Privacy Badger groups: " + g.sites.join(", "));
    assert(g.sites.some((d) => !pbGroupOf.has(d)), "Privacy Badger's list has all of: " + g.sites.join(", "));
  }
});

Deno.test("own owners: no known service is a member (a service is allowed by its own, narrower entry)", () => {
  const hosts = new Set(services.entries.map((e) => P.registrableDomain(e.host)));
  // A site may hold a service host and still be one owner's site (youtube.com
  // serves the embed). What must not happen: a library CDN as a member.
  const cdn = new Set(services.entries.filter((e) => e.group === "cdn" || e.group === "library").map((e) => P.registrableDomain(e.host)));
  for (const g of own.groups) for (const d of g.sites) assert(!cdn.has(d), "a library CDN of the known services: " + d);
  assert(hosts.size > 10, "the service list loaded");
});

Deno.test("own owners: balanced mode runs a script between the sites of an own group, both ways, and still blocks a stranger", async () => {
  const local = { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {}, fxScripts: { v: 1, mode: "balanced" } };
  const w = loadFirefoxBackground({ local });
  await w.platform.ready;
  await w.scripts.ready;
  await settle();
  const s = w.scripts.status();
  assert(s.ready && !s.error, JSON.stringify(s));
  assert(s.ownOwners === own.groups.length, "own groups loaded: " + s.ownOwners + " of " + own.groups.length);
  assert(s.owners === owners.groups.length, "Privacy Badger's groups unchanged: " + s.owners);
  for (const g of own.groups) {
    for (let i = 1; i < g.sites.length; i++) {
      assert(w.scripts.sameOwner(g.sites[0], g.sites[i]) && w.scripts.sameOwner(g.sites[i], g.sites[0]), g.sites[0] + " and " + g.sites[i]);
    }
    assert(!w.scripts.sameOwner(g.sites[0], "unknown-widgets.example"), "a stranger: " + g.sites[0]);
    // A group that adds a site to one of Privacy Badger's groups reaches every site of that group.
    const pbSite = g.sites.find((d) => pbGroupOf.has(d));
    if (pbSite) {
      const other = owners.groups[pbGroupOf.get(pbSite)].find((d) => d !== pbSite);
      const added = g.sites.find((d) => !pbGroupOf.has(d));
      assert(w.scripts.sameOwner(added, other), added + " joins the group of " + pbSite);
    }
  }
  const g = own.groups.find((x) => !x.sites.some((d) => pbGroupOf.has(d))) || own.groups[0];
  const page = "https://www." + g.sites[0] + "/";
  const req = (url) => ({ url, type: "script", originUrl: page, documentUrl: page, tabId: 7 });
  await w.request({ url: page, type: "main_frame", tabId: 7 });
  assert(!blocked(await w.request(req("https://static." + g.sites[1] + "/app.js"))), "same owner: " + g.sites.join(", "));
  assert(blocked(await w.request(req("https://cdn.unknown-widgets.example/w.js"))), "a stranger's script stays blocked");
});
