// Regression tests for adblock/updater fixes:
// - listStatusText() surfacing fastOnly errors and rejections
// - writeCosmetic applying bundledExtras before upstream #@# generic exceptions
// - !#if / !#else / !#endif parity across url-rules.mjs, update.js, cosmetic-parse.js, pack-filter-lists.py
// - merge-dnr-rules.py deduplicating EXTRA_TRACKER_DOMAINS against whole-domain blocks
// - pack-filter-lists.py drop_covered_subdomains covering same-scope scoped entries
// - twitch-vendor-prelude.js accepting Request and URL objects in self.fetch and URL in withPool
import "../src/settings/features.js";
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import "../src/general/cosmetic-parse.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import bgSource from "../src/general-background.js" with { type: "text" };
import preludeSource from "../src/twitch-vendor-prelude.js" with { type: "text" };
import cosmeticJson from "../src/rules/cosmetic-rules.json" with { type: "json" };
import { activeLines as urlActiveLines, preprocessorValue as urlPrepVal } from "../scripts/lib/url-rules.mjs";
import { pythonCommand } from "./fixtures/python-bin.mjs";

const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const CP = globalThis.GeneralCosmeticParse;
const ROOT = new URL("..", import.meta.url);

function assert(c, l) { if (!c) throw new Error(l); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function runPython(script) {
  const res = await pythonCommand(["-I", "-B", "-c", script], { cwd: ROOT, stdout: "piped", stderr: "piped" }).output();
  assert(res.code === 0, new TextDecoder().decode(res.stderr));
  return new TextDecoder().decode(res.stdout).replace(/\r/g, "").trim();
}

Deno.test("listStatusText surfaces fastOnly errors and lastRejected entries without altering happy paths", () => {
  const fn = bgSource.match(/function listStatusText[\s\S]*?\r?\n}\r?\n/);
  assert(fn, "listStatusText found");
  const listStatusText = new Function(fn[0] + "; return listStatusText;")();
  assert(listStatusText({ dynamicActive: true, domainCount: 5 }, { ok: true }) === "Lists updated (5 domains).", "happy path exact");
  const rej = listStatusText({ dynamicActive: true, domainCount: 5, lastRejected: { adgecko_own: { reason: "names 1 protected stream hosts" } } }, { ok: true });
  assert(rej.includes("Problems:") && rej.includes("adgecko_own: rejected (names 1 protected stream hosts)"), "lastRejected surfaced: " + rej);
  const fast = listStatusText({ dynamicActive: true, domainCount: 5 }, { ok: true, ran: false, reason: "fast lists: raw.githubusercontent.com: HTTP 500" });
  assert(fast.includes("Problems:") && fast.includes("raw.githubusercontent.com: HTTP 500"), "fastOnly error surfaced: " + fast);
  assert(bgSource.includes('startsWith("fast lists")') && bgSource.includes('startsWith("fast lists: ")'), "refreshLists writes status for fast list problems");
});

Deno.test("writeCosmetic merges bundledExtras before upstream #@# generic exceptions while keeping ClickAdu selector", () => {
  assert(/CP\.mergeCosmetic\(\[\{ generic: bundledExtras \}, data\]\)/.test(bgSource), "bundledExtras merged before data in writeCosmetic");
  const el = CP.parseCosmetic('##.el-ad\n#@#.cornerstone_slot\n');
  const ep = CP.parseCosmetic('##.ep-ad\n');
  const merged = CP.mergeCosmetic([el, ep]);
  assert(Array.isArray(merged.genericExceptions) && merged.genericExceptions.includes(".cornerstone_slot"), "mergeCosmetic preserves genericExceptions");
  const withExtras = CP.mergeCosmetic([{ generic: cosmeticJson.extras }, merged]);
  assert(!withExtras.generic.includes(".cornerstone_slot"), "upstream #@# overrides bundled extra");
  assert(withExtras.generic.includes('[id^="__clb-spot_"]'), "ClickAdu extra preserved");
  assert(withExtras.generic.includes(".el-ad") && withExtras.generic.includes(".ep-ad"), "list generics preserved");
});

Deno.test("preprocessor !#if / !#else / !#endif parity across url-rules, update.js, cosmetic-parse.js, and pack-filter-lists.py", async () => {
  const sample = [
    "||always.example^",
    "!#if env_firefox",
    "||fx-only.example^",
    "##.fx-only",
    "!#else",
    "||cr-else.example^",
    "##.cr-else",
    "!#endif",
    "!#if env_chromium && !env_mobile",
    "||cr-on.example^",
    "!#if ext_ubol",
    "||ubol-nested.example^",
    "!#endif",
    "!#if env_safari",
    "||safari-off.example^",
    "!#else",
    "||not-safari.example^",
    "!#endif",
    "!#endif",
    "||end.example^",
  ].join("\n");
  const exprs = ["env_chromium", "env_mv3 && !env_firefox", "env_firefox", "(env_mobile || ext_ubol)", "!env_chromium", "", "env_chromium &&", "(env_chromium"];
  assert(same(U.activeLines(sample), urlActiveLines(sample)), "update.js activeLines matches url-rules.mjs");
  assert(same(CP.activeLines(sample), urlActiveLines(sample)), "cosmetic-parse.js activeLines matches url-rules.mjs");
  for (const e of exprs) {
    assert(U.preprocessorValue(e) === urlPrepVal(e), "update.js expr " + e);
    assert(CP.preprocessorValue(e) === urlPrepVal(e), "cosmetic-parse.js expr " + e);
  }
  const parsedNet = U.parseEntriesFull(sample);
  assert(same(parsedNet.domains, ["always.example", "cr-else.example", "cr-on.example", "ubol-nested.example", "not-safari.example", "end.example"]), "update.js domains: " + JSON.stringify(parsedNet.domains));
  const parsedCos = CP.parseCosmetic(sample);
  assert(same(parsedCos.generic, [".cr-else"]), "cosmetic-parse.js generics: " + JSON.stringify(parsedCos.generic));
  const py = JSON.parse(await runPython([
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    `sample = json.loads(${JSON.stringify(JSON.stringify(sample))})`,
    `exprs = json.loads(${JSON.stringify(JSON.stringify(exprs))})`,
    "print(json.dumps({'lines': mod.active_lines(sample), 'domains': mod.extract_domains(sample), 'exprs': [mod.preprocessor_value(e) for e in exprs]}))",
  ].join("\n")));
  assert(same(py.lines, urlActiveLines(sample)), "packer active_lines matches url-rules.mjs");
  assert(same(py.domains, parsedNet.domains), "packer extract_domains matches update.js");
  assert(same(py.exprs, exprs.map(urlPrepVal)), "packer preprocessor_value matches url-rules.mjs");
});

Deno.test("merge-dnr-rules.py deduplicates EXTRA_TRACKER_DOMAINS against whole-domain blocks only", async () => {
  const out = JSON.parse(await runPython([
    "import importlib.util, json, sys",
    "from pathlib import Path",
    "sys.argv = ['merge-dnr-rules.py']",
    "spec = importlib.util.spec_from_file_location('mdr', Path('scripts/merge-dnr-rules.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    "blocks = [",
    "  {'id': 100, 'priority': 1, 'action': {'type': 'block'}, 'condition': {'requestDomains': ['facebook.net', 'other.example']}},",
    "  {'id': 101, 'priority': 1, 'action': {'type': 'block'}, 'condition': {'requestDomains': ['qkuodcarb.in'], 'domainType': 'thirdParty'}},",
    "]",
    "print(json.dumps(mod.dedupe_extra_tracker_domains(['facebook.net', 'sub.facebook.net', 'qkuodcarb.in', 'ads.twitch.tv', 'imasdk.googleapis.com'], blocks)))",
  ].join("\n")));
  assert(same(out, ["qkuodcarb.in", "ads.twitch.tv", "imasdk.googleapis.com"]), "dedupe result: " + JSON.stringify(out));
});

Deno.test("merge-dnr-rules.py keeps dedicated hosts in the extra rule when a list starts naming them", async () => {
  const out = JSON.parse(await runPython([
    "import importlib.util, json, sys",
    "sys.argv = ['merge-dnr-rules.py']",
    "spec = importlib.util.spec_from_file_location('mdr', 'scripts/merge-dnr-rules.py')",
    "m = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(m)",
    "def block(hosts, **scope):",
    "    return {'action': {'type': 'block'}, 'condition': {'requestDomains': hosts, **scope}}",
    "blocks = m.renumber_blocks([",
    "    block(['qkuodcarb.in', 'other.example']),",
    "    block(['imasdk.googleapis.com']),",
    "    block(['qkuodcarb.in'], domainType='thirdParty'),",
    "    block(['facebook.net']),",
    "])",
    "extra = m.dedupe_extra_tracker_domains(m.EXTRA_TRACKER_DOMAINS, blocks)",
    "print(json.dumps({'blocks': blocks, 'extra': extra}))",
  ].join("\n")));
  for (const host of ["qkuodcarb.in", "imasdk.googleapis.com", "ads.twitch.tv"]) {
    assert(out.extra.filter((d) => d === host).length === 1, "kept by the worker: " + host);
  }
  assert(!out.extra.includes("facebook.net"), "ordinary extras still deduplicate");
  assert(same(out.blocks.map((r) => r.condition), [
    { requestDomains: ["other.example"] },
    { requestDomains: ["qkuodcarb.in"], domainType: "thirdParty" },
    { requestDomains: ["facebook.net"] },
  ]), "drop only the duplicate whole-domain entries; keep scope and neighbours");
  assert(out.blocks.every((r, i) => r.id === out.blocks[0].id + i), "no gap left by an empty rule");
});

Deno.test("pack-filter-lists.py drop_covered_subdomains drops same-scope scoped subdomains only", async () => {
  const out = JSON.parse(await runPython([
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    "k1 = 'p=thirdParty|t=|x='",
    "k2 = 'p=|t=script|x='",
    "domains = ['a.example', 'sub.a.example', 'b.example']",
    "scoped = [['x.example', k1], ['sub.x.example', k1], ['deep.sub.x.example', k1], ['sub.x.example', k2], ['y.example', k2]]",
    "wd, wc = mod.drop_covered_subdomains(domains)",
    "d, s, dc, sc = mod.drop_covered_subdomains(domains, scoped)",
    "print(json.dumps({'wd': wd, 'wc': wc, 'd': d, 's': s, 'dc': dc, 'sc': sc}))",
  ].join("\n")));
  assert(same(out.wd, ["a.example", "b.example"]) && out.wc === 1, "1-arg compat: " + JSON.stringify(out));
  assert(same(out.d, ["a.example", "b.example"]) && out.dc === 1, "2-arg whole: " + JSON.stringify(out));
  assert(same(out.s, [["x.example", "p=thirdParty|t=|x="], ["sub.x.example", "p=|t=script|x="], ["y.example", "p=|t=script|x="]]) && out.sc === 2, "2-arg scoped: " + JSON.stringify(out));
});

Deno.test("pack-filter-lists.py drop_covered_subdomains drops third-party-covered scoped rules while keeping first-party and main_frame scopes", async () => {
  const out = JSON.parse(await runPython([
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    "scoped = [",
    "  ['html-load.example', 'p=thirdParty|t=|x='],",
    "  ['html-load.example', 'p=|t=script,xmlhttprequest|x=|i=news.test,blog.test'],",
    "  ['sub.html-load.example', 'p=thirdParty|t=script|x='],",
    "  ['html-load.example', 'p=|t=script|x=|i=html-load.example,news.test'],",
    "  ['html-load.example', 'p=|t=main_frame|x='],",
    "  ['y.example', 'p=thirdParty|t=script|x='],",
    "]",
    "d, s, dc, sc = mod.drop_covered_subdomains([], scoped)",
    "print(json.dumps({'s': s, 'sc': sc}))",
  ].join("\n")));
  assert(same(out.s, [
    ["html-load.example", "p=thirdParty|t=|x="],
    ["html-load.example", "p=|t=script|x=|i=html-load.example,news.test"],
    ["html-load.example", "p=|t=main_frame|x="],
    ["y.example", "p=thirdParty|t=script|x="],
  ]) && out.sc === 2, "third-party coverage dedup: " + JSON.stringify(out));
});

Deno.test("twitch prelude accepts URL objects in withPool and Request/URL objects in self.fetch", async () => {
  const blobs = { "blob:https://www.twitch.tv/worker": "function hookWorkerFetch() {}" };
  const created = [];
  const made = new Map();
  class NativeWorker { constructor(u, o) { created.push({ u, o }); } }
  class Blob { constructor(parts, o) { this.text = parts.join(""); this.type = o && o.type; } }
  const URLx = Object.assign(URL, {
    createObjectURL(b) { const u = "blob:https://www.twitch.tv/gk-1"; made.set(u, b); return u; },
    revokeObjectURL() {},
  });
  class XMLHttpRequest {
    open(_m, url, _a) { this.url = url; }
    overrideMimeType() {}
    send() { this._status = 200; this._text = blobs[this.url] || ""; }
    get status() { return this._status || 0; }
    get responseText() { return this._text || ""; }
  }
  const win = { Worker: NativeWorker, Blob, URL: URLx, XMLHttpRequest, setTimeout: () => 1 };
  const ls = { setItem() {}, removeItem() {} };
  new Function("localStorage", "window", preludeSource)(ls, win);
  new win.Worker(new URL("blob:https://www.twitch.tv/worker"));
  assert(created.length === 1 && created[0].u === "blob:https://www.twitch.tv/gk-1", "URL blob worker wrapped: " + JSON.stringify(created));

  const part = made.get(created[0].u).text.split("function hookWorkerFetch()")[0];
  const calls = [];
  const masterUrl = "https://usher.ttvnw.net/api/v2/channel/hls/test.m3u8?token=%7B%7D";
  const playlistUrl = "https://video-weaver.example/v1/playlist/s1.m3u8";
  const selfObj = {
    fetch(input) {
      const href = typeof input === "string" ? input : (input && input.url) || String(input);
      calls.push({ isReq: input instanceof Request, isUrl: input instanceof URL, href });
      if (href === masterUrl) return Promise.resolve(new Response('#EXTM3U\n#EXT-X-STREAM-INF:STABLE-VARIANT-ID="1080p60",CODECS="avc1"\n' + playlistUrl + '\n', { status: 200 }));
      if (href === "https://gql.twitch.tv/gql") return Promise.resolve(Response.json({ data: { streamPlaybackAccessToken: { value: "{}", signature: "s" } } }));
      return Promise.resolve(new Response("#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:1\n", { status: 200 }));
    },
    Date: { now: () => 100000 },
    console: { log() {} },
    BroadcastChannel: class { postMessage() {} },
  };
  new Function("self", part)(selfObj);
  await selfObj.fetch(new Request(masterUrl));
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 3; i++) {
    await selfObj.fetch(new URL(playlistUrl));
    await new Promise((r) => setTimeout(r, 0));
  }
  // The pool's own requests come in between: only the player's are looked at.
  const own = calls.filter((c) => c.href === playlistUrl);
  assert(calls[0].isReq && own.length >= 3 && own.filter((c) => c.isUrl).length === 3, "Request and URL forwarded intact: " + JSON.stringify(calls));
  assert(calls.some((c) => c.href === "https://gql.twitch.tv/gql"), "master Request learned playlist and URL playlist triggered pool prepare: " + JSON.stringify(calls));
});

Deno.test("overbroad limit: site-scoped exceptions narrow only overlapping initiators; $badfilter and cosmetic exceptions never limit (JS and Python parity)", async () => {
  const lists = {
    easylist: [
      "||cdn.ads.example^$script,domain=alpha.test|sub.beta.test|gamma.test|delta.test",
      "||cosmetic.example^$script,domain=site.test",
      "||withdrawn.example^$script,domain=site.test",
      "||global.example^$script,domain=site.test",
      "||wildcard.example^$script,domain=site.test",
      "||negated.example^$script,domain=site.test",
    ].join("\n"),
    adguard_base: [
      "@@||cdn.ads.example/ok.js$domain=alpha.test|beta.test|sub.delta.test",
      "@@||cosmetic.example^$generichide",
      "@@||cosmetic.example^$elemhide,important",
      "@@||withdrawn.example/ok.js$script,badfilter",
      "@@||withdrawn.example^$badfilter",
      "@@||global.example/ok.js$script",
      "@@||wildcard.example/ok.js$domain=google.*|one.test",
      "@@||negated.example/ok.js$domain=~other.test",
    ].join("\n"),
  };
  const payloads = {
    easylist: U.parseEntriesFull(lists.easylist),
    adguard_base: U.parseEntriesFull(lists.adguard_base),
  };
  assert(same(payloads.adguard_base.limit, [
    "cdn.ads.example\nalpha.test,beta.test,sub.delta.test",
    "global.example",
    "negated.example",
    "wildcard.example",
  ]), "JS limit entries: " + JSON.stringify(payloads.adguard_base.limit));
  const cross = U.crossListRules(payloads);
  const jsScoped = U.mergeScoped({
    easylist: U.crossScoped(cross, payloads.easylist.scoped),
    adguard_base: U.crossScoped(cross, payloads.adguard_base.scoped),
  }, []);
  const want = [
    ["cdn.ads.example", "p=|t=script|x=|i=gamma.test"],
    ["cosmetic.example", "p=|t=script|x=|i=site.test"],
    ["withdrawn.example", "p=|t=script|x=|i=site.test"],
  ];
  assert(same(jsScoped, want), "JS scoped after limit: " + JSON.stringify(jsScoped));
  const py = JSON.parse(await runPython([
    "import importlib.util, json",
    "from collections import OrderedDict",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    `lists = json.loads(${JSON.stringify(JSON.stringify(lists))})`,
    "el = mod.extract_list(lists['easylist'])",
    "ag = mod.extract_list(lists['adguard_base'])",
    "buckets = OrderedDict([('easylist', el[0]), ('adguard_base', ag[0])])",
    "scoped = OrderedDict([('easylist', el[1]), ('adguard_base', ag[1])])",
    "buckets, scoped = mod.apply_cross_list(buckets, scoped, [el, ag])",
    "domains, _ = mod.merge_domains(buckets)",
    "sc, _ = mod.merge_scoped(scoped, domains)",
    "packed = mod.packed_cross_data(OrderedDict([('easylist', el), ('adguard_base', ag)]))",
    "print(json.dumps({'limit': sorted(ag.limit), 'scoped': sc, 'packed_limit': packed['lists']['adguard_base']['limit']}))",
  ].join("\n")));
  assert(same(py.limit, payloads.adguard_base.limit), "Python limit parity: " + JSON.stringify(py.limit));
  assert(same(py.packed_limit, payloads.adguard_base.limit), "packed-cross limit parity: " + JSON.stringify(py.packed_limit));
  assert(same(py.scoped, want), "Python scoped parity: " + JSON.stringify(py.scoped));
});

Deno.test("pack-filter-lists.py feeds URL-only list $badfilter cancels into apply_cross_list and popup_landing_entries", async () => {
  const out = JSON.parse(await runPython([
    "import importlib.util, json",
    "from collections import OrderedDict",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    "el_txt = '||badhost.example^\\n||keep.example^\\n||scoped.example^$script,domain=a.test|b.test\\n||pop.example^\\n||pop.example^$popup\\n||popkeep.example^\\n||popkeep.example^$popup'",
    "ag_txt = '@@||lifted.example^\\n||lifted.example^'",
    "ep_txt = '||ep.example^'",
    "url_texts = {'ublock_unbreak': '||badhost.example^$badfilter\\n||scoped.example^$script,domain=a.test,badfilter\\n@@||lifted.example^$badfilter\\n||pop.example^$popup,badfilter\\n||urlonly-not-added.example^'}",
    "el = mod.extract_list(el_txt); ag = mod.extract_list(ag_txt); ep = mod.extract_list(ep_txt)",
    "buckets = OrderedDict([('easylist', el[0]), ('easyprivacy', ep[0]), ('adguard_base', ag[0])])",
    "scoped = OrderedDict([('easylist', el[1]), ('easyprivacy', ep[1]), ('adguard_base', ag[1])])",
    "cancels = mod.extract_url_cancels(url_texts)",
    "buckets, scoped = mod.apply_cross_list(buckets, scoped, [el, ep, ag] + cancels)",
    "domains, _ = mod.merge_domains(buckets)",
    "sc, _ = mod.merge_scoped(scoped, domains)",
    "pop = mod.popup_landing_entries({'easylist': el_txt, 'easyprivacy': ep_txt, 'adguard_base': ag_txt}, buckets, {'easylist': el, 'easyprivacy': ep, 'adguard_base': ag}, sc, url_texts)",
    "print(json.dumps({'domains': domains, 'scoped': sc, 'pop': pop}))",
  ].join("\n")));
  assert(!out.domains.includes("badhost.example"), "URL-only $badfilter cancels whole-domain block: " + JSON.stringify(out.domains));
  assert(out.domains.includes("keep.example") && out.domains.includes("lifted.example"), "withdrawn @@ restores lifted.example: " + JSON.stringify(out.domains));
  assert(!out.domains.includes("urlonly-not-added.example"), "URL-only non-badfilter blocks not leaked into list tier");
  assert(same(out.scoped, [["scoped.example", "p=|t=script|x=|i=b.test"]]), "per-initiator $badfilter from URL-only list: " + JSON.stringify(out.scoped));
  assert(same(out.pop, [["popkeep.example", "p=|t=main_frame|x="]]), "URL-only $popup,badfilter cancels popup landing: " + JSON.stringify(out.pop));
});

Deno.test("compactLimits merges same-host site-scoped limits and drops entries covered by a global limit (JS and Python parity)", async () => {
  const txt = [
    "@@||multi.example/a.js$domain=b.test",
    "@@||multi.example/b.js$domain=a.test|c.test",
    "@@||glob.example/a.js$domain=site1.test",
    "@@||glob.example/b.js$script",
    "@@||sub.parent.example/a.js$domain=site2.test",
    "@@||parent.example/b.js$script",
  ].join("\n");
  const js = U.parseEntriesFull(txt).limit;
  const want = ["glob.example", "multi.example\na.test,b.test,c.test", "parent.example"];
  assert(same(js, want), "JS compactLimits: " + JSON.stringify(js));
  const py = JSON.parse(await runPython([
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    `txt = json.loads(${JSON.stringify(JSON.stringify(txt))})`,
    "print(json.dumps(sorted(mod.extract_list(txt).limit)))",
  ].join("\n")));
  assert(same(py, want), "Python compact_limits: " + JSON.stringify(py));
});

Deno.test("packer coalesces same-(domain, rest) i= scoped rules and merger strips domain block initiators covered by ||host^ URL rules", async () => {
  const py = JSON.parse(await runPython([
    "import importlib.util, json, sys",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "pfl = importlib.util.module_from_spec(spec); spec.loader.exec_module(pfl)",
    "sys.argv = ['merge-dnr-rules.py']",
    "spec2 = importlib.util.spec_from_file_location('mdr', Path('scripts/merge-dnr-rules.py'))",
    "mdr = importlib.util.module_from_spec(spec2); spec2.loader.exec_module(mdr)",
    "scoped = [['hl.example', 'p=|t=script|x=|i=a.test,b.test'], ['hl.example', 'p=|t=script|x=|i=b.test,c.test'], ['other.example', 'p=|t=image|x=|i=d.test']]",
    "_, coalesced, _, sc_drop = pfl.drop_covered_subdomains([], scoped)",
    "blocks = [",
    "  {'id': 1, 'priority': 1, 'action': {'type': 'block'}, 'condition': {'requestDomains': ['hl.example'], 'resourceTypes': ['script'], 'initiatorDomains': ['a.test', 'b.test', 'c.test']}},",
    "  {'id': 2, 'priority': 1, 'action': {'type': 'block'}, 'condition': {'requestDomains': ['gone.example'], 'resourceTypes': ['script'], 'initiatorDomains': ['x.test']}},",
    "]",
    "url_rules = [",
    "  {'priority': 1, 'action': {'type': 'block'}, 'condition': {'urlFilter': '||hl.example^', 'resourceTypes': ['script', 'xmlhttprequest'], 'initiatorDomains': ['a.test', 'b.test']}},",
    "  {'priority': 1, 'action': {'type': 'block'}, 'condition': {'urlFilter': '||gone.example^', 'resourceTypes': ['script', 'xmlhttprequest'], 'initiatorDomains': ['x.test']}},",
    "]",
    "deduped, changed = mdr.dedupe_blocks_covered_by_url_rules(blocks, url_rules)",
    "print(json.dumps({'coalesced': coalesced, 'sc_drop': sc_drop, 'deduped': deduped, 'changed': changed}))",
  ].join("\n")));
  assert(same(py.coalesced, [["hl.example", "p=|t=script|x=|i=a.test,b.test,c.test"], ["other.example", "p=|t=image|x=|i=d.test"]]), "coalesced: " + JSON.stringify(py.coalesced));
  assert(py.changed === true && py.deduped.length === 1 && same(py.deduped[0].condition.initiatorDomains, ["c.test"]), "merger cross-tier dedup: " + JSON.stringify(py.deduped));
});
