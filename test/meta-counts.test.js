// Packed metadata must describe the packed files that ship: the post-merge
// file count is the source of truth (0.3.2 shipped meta 2,536 list rules next
// to 2,541 rules in general-network.json with nothing tying the two together).
import generalRules from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import meta from "../src/rules/meta.json" with { type: "json" };
import threatRules from "../src/rules/threat-network.json" with { type: "json" };
import threatMeta from "../src/rules/threat-meta.json" with { type: "json" };

function assert(condition, label) {
  if (!condition) throw new Error(label);
}

// The ids of the block part: the domain rules of the lists, then the URL
// rules (scripts/pack-url-rules.mjs), then the extra tracker rule.
const listRules = generalRules.filter((r) => r.id >= mergeMeta.block_id_start && r.id < mergeMeta.url_rule_id_start);
const urlRules = generalRules.filter((r) => r.id >= mergeMeta.url_rule_id_start && r.id < mergeMeta.extra_tracker_rule_id);
// The one rule that may have no address and no page: EasyPrivacy's "*$ping,third-party".
const thirdPartyPings = (r) => r.action.type === "block" && r.condition.domainType === "thirdParty" && JSON.stringify(r.condition.resourceTypes) === '["ping"]';
const isWhole = (r) => Object.keys(r.condition).length === 1 && Array.isArray(r.condition.requestDomains);

Deno.test("meta.json carries the post-merge rule count of general-network.json", () => {
  assert(Number.isInteger(meta.general_network_rules_total), "general_network_rules_total missing: run scripts/merge-dnr-rules.py");
  assert(meta.general_network_rules_total === generalRules.length, "meta " + meta.general_network_rules_total + " vs file " + generalRules.length);
  assert(mergeMeta.rule_count === generalRules.length, "dnr-merge-meta rule_count " + mergeMeta.rule_count + " vs file " + generalRules.length);
  assert(typeof meta.general_network_merged_at_utc === "string" && meta.general_network_merged_at_utc === mergeMeta.merged_at_utc, "merged_at mismatch");
});

Deno.test("meta.json list-rule and entry totals match the list rules in the packed file", () => {
  assert(listRules.length === meta.dnr_rules_total, "list rules " + listRules.length + " vs meta.dnr_rules_total " + meta.dnr_rules_total);
  const whole = listRules.filter(isWhole).reduce((n, r) => n + r.condition.requestDomains.length, 0);
  const scoped = listRules.filter((r) => !isWhole(r)).reduce((n, r) => n + r.condition.requestDomains.length, 0);
  assert(whole === meta.domains_total, "whole-domain entries " + whole + " vs meta.domains_total " + meta.domains_total);
  assert(scoped === meta.scoped_entries_total, "scoped entries " + scoped + " vs meta.scoped_entries_total " + meta.scoped_entries_total);
  for (const r of listRules) assert(r.condition.requestDomains.length <= meta.domains_per_rule, "rule " + r.id + " over domains_per_rule");
  // Rules that differ in their hosts only belong in one rule: Chrome looks at
  // each rule without a URL pattern for each request.
  const small = new Map();
  for (const r of listRules) {
    if (r.condition.requestDomains.length >= meta.domains_per_rule) continue;
    const { requestDomains: _, ...rest } = r.condition;
    const key = JSON.stringify(rest);
    assert(!small.has(key), "rules " + small.get(key) + " and " + r.id + " could be one");
    small.set(key, r.id);
  }
});

Deno.test("dnr-merge-meta.json parts add up to the file, and the extra tracker rule is the last one", () => {
  assert(mergeMeta.allow_rules + mergeMeta.youtube_ad_block_rules + mergeMeta.block_rules + mergeMeta.url_rules === mergeMeta.rule_count, "parts do not add up");
  assert(mergeMeta.block_rules === listRules.length + 1, "block_rules = list rules + the extra tracker rule");
  const extra = generalRules.find((r) => r.id === mergeMeta.extra_tracker_rule_id);
  assert(extra && JSON.stringify(extra.condition.requestDomains) === JSON.stringify(mergeMeta.extra_tracker_domains), "extra tracker rule");
  assert(Math.max(...generalRules.map((r) => r.id)) === mergeMeta.extra_tracker_rule_id, "extra tracker rule has the highest id");
});

Deno.test("the URL rules in the packed file match dnr-merge-meta.json and meta.json, and none is a domain rule", () => {
  assert(Number.isInteger(mergeMeta.url_rule_id_start) && mergeMeta.url_rule_id_start === mergeMeta.block_id_start + listRules.length, "the URL rules start right after the domain rules");
  assert(urlRules.length === mergeMeta.url_rules && urlRules.length === meta.url_rules.rules, `URL rules ${urlRules.length} vs dnr-merge-meta ${mergeMeta.url_rules} vs meta ${meta.url_rules.rules}`);
  const n = (t) => urlRules.filter((r) => r.action.type === t).length;
  assert(n("block") === mergeMeta.url_block_rules && n("block") === meta.url_rules.block, "URL block rules");
  assert(n("allow") === mergeMeta.url_allow_rules && n("allow") === meta.url_rules.allow, "URL allow rules");
  assert(n("block") + n("allow") === urlRules.length, "a URL rule is a block or an allow rule");
  for (const r of urlRules) {
    assert(r.priority === 1 || (r.priority === 2 && r.action.type === "block"), "URL rule " + r.id + " has a list priority");
    assert(!("requestDomains" in r.condition), "URL rule " + r.id + " has a field of the domain rules");
    assert(typeof (r.condition.urlFilter || r.condition.regexFilter) === "string" || (r.condition.initiatorDomains || []).length > 0 || thirdPartyPings(r), "URL rule " + r.id + " has no urlFilter and no page scope");
  }
  assert(urlRules.filter((r) => r.condition.regexFilter).length === meta.url_rules.regex, "regular expressions");
  assert(urlRules.filter((r) => !r.condition.urlFilter && !r.condition.regexFilter && !(r.condition.initiatorDomains || []).length).length <= 1, "more than one rule without an address and a page");
  for (const r of listRules) assert(Array.isArray(r.condition.requestDomains) && !("urlFilter" in r.condition), "domain rule " + r.id + " in the URL part");
  const perList = Object.values(meta.url_rules.lists).reduce((a, l) => a + l.block + l.allow, 0);
  assert(perList >= urlRules.length, "the per-list counts cover the rules: " + perList);
});

Deno.test("threat-meta.json matches threat-network.json", () => {
  assert(threatMeta.rule_count === threatRules.length, "threat rule_count " + threatMeta.rule_count + " vs file " + threatRules.length);
  const hosts = threatRules.reduce((n, r) => n + r.condition.requestDomains.length, 0);
  assert(threatMeta.hosts_total === hosts, "threat hosts_total " + threatMeta.hosts_total + " vs file " + hosts);
});

Deno.test("the packer runs the merger after it writes meta.json, so the merged rule count is not overwritten", () => {
  const src = Deno.readTextFileSync(new URL("../scripts/pack-filter-lists.py", import.meta.url));
  const main = src.slice(src.indexOf("def main()"));
  const metaWrite = main.indexOf('(OUT_DIR / "meta.json").write_text(');
  const merger = main.indexOf('"merge-dnr-rules.py"');
  if (metaWrite < 0 || merger < 0) throw new Error("packer shape changed: update this test");
  if (merger < metaWrite) throw new Error("merge-dnr-rules.py runs before meta.json is written: general_network_rules_total would be lost");
});
