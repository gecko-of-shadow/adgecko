// A hosts-format list (Peter Lowe's list, HaGeZi Pro mini) names whole
// domains with no options. When such a list names a site's own domain
// (`news.example`, the name right under a public suffix) and no other list
// blocks that domain whole, a whole-domain block also takes the site's own
// images, scripts and requests away from the site itself: the page opens and
// is broken. Such an entry is kept as a third-party block. It still blocks
// the domain everywhere it is embedded. A subdomain entry
// (`ads.news.example`) stays a whole-domain block.
// The runtime (src/general/update.js) and the packer
// (scripts/pack-filter-lists.py) must decide the same way.
import "../src/threat/psl.js";
import "../src/general/filter-options.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import generalRules from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import meta from "../src/rules/meta.json" with { type: "json" };
import { evaluate } from "./fixtures/dnr-matcher.js";

const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
function assert(c, l) { if (!c) throw new Error(l); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function runPython(script) {
  const root = new URL("..", import.meta.url);
  const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
  let out = null;
  const tried = [];
  for (const [bin, ...pre] of bins) {
    try {
      const res = await new Deno.Command(bin, { args: [...pre, "-c", script], cwd: root, env: { PYTHONDONTWRITEBYTECODE: "1" } }).output();
      if (res.code === 9009 || /Python was not found|Microsoft Store/.test(new TextDecoder().decode(res.stderr))) { tried.push(bin + ": Store alias"); continue; }
      out = res;
      break;
    } catch (err) {
      tried.push(bin + ": " + String((err && err.message) || err));
    }
  }
  assert(out, "no usable Python 3 (" + tried.join("; ") + ")");
  assert(out.code === 0, new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).replace(/\r/g, "").trim();
}

// One input for both sides (the packer gets it in the order of the source table). The names of the lists are the real ones: the
// two hosts lists, and two lists with options.
const LISTS = {
  peter_lowe: ["tracker-site.example", "ads.news.example", "both-lists.example", "shop.co.uk", "cdn.shop.co.uk", "shared.example"],
  hagezi_pro_mini: ["another-site.example", "metrics.another-site.example", "both-lists.example", "deep.sub.portal.example", "easy-too.example"],
  easylist: ["easy-too.example", "adnetwork.example"],
  adguard_base: ["shared.example"],
};
const SITES = ["another-site.example", "both-lists.example", "shop.co.uk", "tracker-site.example"];

Deno.test("hosts-list sites: only a site's own domain that no other list blocks whole is one", () => {
  for (const d of ["news.example", "shop.co.uk", "site.com"]) assert(U.isSiteDomain(d), d + " is a site domain");
  for (const d of ["ads.news.example", "cdn.shop.co.uk", "com", "a.b.site.com"]) assert(!U.isSiteDomain(d), d + " is not a site domain");
  assert(same(Array.from(U.hostsListSites(LISTS)).sort(), SITES), JSON.stringify(Array.from(U.hostsListSites(LISTS)).sort()));
  assert(same(U.SOURCES.filter((s) => s.hostsList).map((s) => s.name).sort(), ["hagezi_pro_mini", "peter_lowe"]), "the hosts lists of the source table");
});

Deno.test("hosts-list sites: the merge keeps them as third-party blocks and the rest whole", () => {
  const whole = U.mergeDomains(LISTS);
  for (const d of SITES) assert(!whole.includes(d), d + " is still a whole-domain block");
  for (const d of ["ads.news.example", "cdn.shop.co.uk", "shared.example", "metrics.another-site.example", "deep.sub.portal.example", "easy-too.example", "adnetwork.example"]) assert(whole.includes(d), d + " lost its whole-domain block");
  const scoped = U.mergeScoped({}, whole, LISTS);
  assert(same(scoped.map((e) => e[0]).sort(), SITES), JSON.stringify(scoped));
  assert(scoped.every((e) => e[1] === U.THIRD_PARTY_SCOPE), "each with the third-party scope");
  // As rules: the site's own requests pass, the same host on another site is blocked.
  const rules = U.buildListRules(whole, scoped, []);
  const ask = (url, type, initiator) => evaluate(rules, { url, type, method: "get", initiator }).action;
  assert(ask("https://tracker-site.example/img/logo.png", "image", "tracker-site.example") !== "block", "the site's own image");
  assert(ask("https://cdn.tracker-site.example/app.js", "script", "www.tracker-site.example") !== "block", "the site's own script from its subdomain");
  assert(ask("https://tracker-site.example/pixel.gif", "image", "news.example") === "block", "the same host embedded in another site");
  assert(ask("https://ads.news.example/banner.js", "script", "news.example") === "block", "a subdomain entry blocks on its own site too");
});

Deno.test("hosts-list sites: the packer decides as the runtime does", async () => {
  const out = await runPython([
    "import importlib.util, json",
    "from collections import OrderedDict",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    `lists = OrderedDict(json.loads(${JSON.stringify(JSON.stringify(U.SOURCES.filter((s) => LISTS[s.name]).map((s) => [s.name, LISTS[s.name]])))}))`,
    "whole, stats = mod.merge_domains(lists)",
    "scoped, sstats = mod.merge_scoped(OrderedDict((n, []) for n in lists), whole, lists)",
    "kept, dropped = mod.drop_covered_subdomains(['a.example', 'x.a.example', 'y.x.a.example', 'b.example', 'co.uk', 'z.co.uk'])",
    "print(json.dumps({'sites': sorted(mod.hosts_list_sites(lists)), 'whole': whole, 'scoped': sorted(scoped), 'names': sorted(mod.HOSTS_LIST_SOURCES), 'scope': mod.THIRD_PARTY_SCOPE, 'third': {n: sstats[n].get('site_third_party') for n in mod.HOSTS_LIST_SOURCES}, 'kept': kept, 'dropped': dropped}))",
  ].join("\n"));
  const py = JSON.parse(out);
  assert(same(py.sites, SITES), "sites: " + JSON.stringify(py.sites));
  assert(same(py.whole, U.mergeDomains(LISTS)), "whole-domain entries differ: " + JSON.stringify(py.whole));
  const js = U.mergeScoped({}, U.mergeDomains(LISTS), LISTS).map((e) => [e[0], e[1]]).sort();
  assert(same(py.scoped, js), "third-party entries differ: " + JSON.stringify(py.scoped));
  assert(py.scope === U.THIRD_PARTY_SCOPE && same(py.names, ["hagezi_pro_mini", "peter_lowe"]), "scope and list names");
  assert(py.third.peter_lowe + py.third.hagezi_pro_mini === SITES.length, "the per-list count: " + JSON.stringify(py.third));
  // The packed file leaves out an entry that a parent entry covers.
  assert(same(py.kept, ["a.example", "b.example", "co.uk"]) && py.dropped === 3, "covered subdomains: " + JSON.stringify(py.kept));
});

Deno.test("hosts-list sites: the packed file has them as third-party rules, and no entry under a whole-domain entry", () => {
  const listRules = generalRules.filter((r) => r.id >= mergeMeta.block_id_start && r.id < mergeMeta.url_rule_id_start);
  const third = listRules.filter((r) => r.condition.domainType === "thirdParty" && Object.keys(r.condition).length === 2);
  const thirdHosts = third.flatMap((r) => r.condition.requestDomains);
  const counted = Object.values(meta.sources).reduce((n, s) => n + (s.site_third_party || 0), 0);
  assert(counted > 1000, "meta.json counts the hosts-list sites: " + counted);
  assert(thirdHosts.length >= counted, `third-party entries ${thirdHosts.length} hold the ${counted} hosts-list sites`);
  const whole = new Set(listRules.filter((r) => Object.keys(r.condition).length === 1).flatMap((r) => r.condition.requestDomains));
  let covered = 0;
  for (const d of whole) {
    const labels = d.split(".");
    for (let i = 1; i < labels.length - 1; i++) if (whole.has(labels.slice(i).join("."))) covered++;
  }
  assert(covered === 0, covered + " whole-domain entries are under another whole-domain entry");
  assert(meta.domains_covered_by_parent > 0 && whole.size === meta.domains_total, "meta.json counts the entries that were left out");
});
