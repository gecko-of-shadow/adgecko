// This project's own exceptions list (scripts/adgecko-exceptions.txt, entry
// "adgecko_exceptions" of scripts/url-rule-sources.json). It lifts a block of
// a hosts-format list only where that list takes a site's own files away from
// the site itself (docs/popular-sites-check-2026-12.md). These tests keep it
// that narrow: only exceptions, each one scoped to the pages of the site that
// owns the host, and the host stays blocked on every other site.
import "../src/threat/psl.js";
import generalRules from "../src/rules/general-network.json" with { type: "json" };
import table from "../scripts/url-rule-sources.json" with { type: "json" };
import { parseLine } from "../scripts/lib/url-rules.mjs";
import { evaluate } from "./fixtures/dnr-matcher.js";

function assert(c, l) { if (!c) throw new Error(l); }
const PS = globalThis.GeckoPublicSuffix;
const ROOT = new URL("../", import.meta.url);
const entry = table.lists.find((l) => l.name === "adgecko_exceptions");
const text = await Deno.readTextFile(new URL(entry.file, ROOT));
const lines = text.split(/\r?\n/).filter((l) => l && !l.startsWith("!"));

// The rules that can decide a request to a host: those that name it (or a
// parent) and those without requestDomains.
function rulesFor(host) {
  return generalRules.filter((r) => {
    const d = r.condition.requestDomains;
    return !d || d.some((x) => host === x || host.endsWith("." + x));
  });
}
const decide = (url, type, initiator) => {
  const host = new URL(url).hostname;
  return evaluate(rulesFor(host), { url, type, initiator, frames: [initiator] }).action;
};

Deno.test("own exceptions: a file entry, exceptions only, never downloaded", () => {
  assert(entry && entry.rules === "exceptions" && !entry.url, "adgecko_exceptions reads only the @@ lines of a repository file");
  assert(lines.length > 0, "the list has exceptions");
});

Deno.test("own exceptions: each line is an exception for one host, on that host's own site only", () => {
  for (const line of lines) {
    const f = parseLine(line);
    assert(f && f.exception, "only @@ lines: " + line);
    assert(f.host, "each exception names a host: " + line);
    const m = /\$domain=([^,$]+)$/.exec(line);
    assert(m, "each exception names the pages it applies to ($domain=): " + line);
    const site = PS.registrableDomain(f.host);
    for (const d of m[1].split("|")) {
      assert(!d.startsWith("~") && PS.registrableDomain(d) === site, `the pages of ${line} are on the site of its host (${site})`);
    }
  }
});

Deno.test("own exceptions: shipped as allow rules scoped to the site's own pages", () => {
  for (const line of lines) {
    const f = parseLine(line);
    const pages = /\$domain=([^,$]+)$/.exec(line)[1].split("|");
    const rule = generalRules.find((r) => r.action.type === "allow" && r.condition.urlFilter === "||" + f.host + "^" &&
      Array.isArray(r.condition.initiatorDomains) && pages.every((d) => r.condition.initiatorDomains.includes(d)));
    assert(rule, "an allow rule for " + f.host + ", scoped by initiatorDomains to " + pages.join(", "));
    assert(Object.keys(rule.condition).sort().join() === "initiatorDomains,urlFilter", "nothing wider than the host on those pages: " + f.host);
    assert(rule.priority === 1, "it has the priority of the list rules, below Allow this site and the threat tier: " + f.host);
  }
});

Deno.test("own exceptions: the site's own requests pass; other sites stay blocked", () => {
  const cases = [
    ["https://default.any-any.prd.api.bleacherreport.com/users/me", "xmlhttprequest", "www.bleacherreport.com"],
    ["https://adsense.google.com/adsense/new/u/0/home", "script", "adsense.google.com"],
    ["https://ads.tiktok.com/i18n/dashboard", "xmlhttprequest", "ads.tiktok.com"],
  ];
  for (const [url, type, own] of cases) {
    assert(decide(url, type, "news.example") === "block", "still blocked from another site: " + url);
    assert(decide(url, type, own) === "allow", "allowed on its own site: " + url);
  }
});
