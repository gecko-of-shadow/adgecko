// What was wrong: only the stream hosts, two Google hosts and one captcha host
// (hcaptcha.com) were safe from a wrong line in an upstream filter list or in a
// threat list. One such line for a payment form, a sign-in page or a code
// library host would break every site that uses it.
// Correct behaviour: the hosts in the key "essential" of
// src/rules/never-block-captcha.json never become a list rule or a threat
// rule, with each of their subdomains. Lookalikes and the tracker hosts of the
// same companies stay blockable.
// Correction: the packer (is_never_block), the list refresh (isNeverBlock) and
// the threat tier (protectedReason) read the list. No DNR allow rule is added.
import "../src/general/never-block-captcha.js";
import neverBlock from "../src/rules/never-block-captcha.json" with { type: "json" };
import "../src/threat/psl.js";
import "../src/threat/protected-hosts.js";
import "../src/general/filter-options.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import protectedSource from "../src/threat/protected-hosts.js" with { type: "text" };
import generalRules from "../src/rules/general-network.json" with { type: "json" };
import threatRules from "../src/rules/threat-network.json" with { type: "json" };
import youtubeRules from "../src/rules/ubo-youtube-network.json" with { type: "json" };

const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const PH = globalThis.GeckoProtectedHosts;
const PS = globalThis.GeckoPublicSuffix;

function assert(condition, label) {
  if (!condition) throw new Error(label);
}

async function runPython(script) {
  const root = new URL("..", import.meta.url);
  const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
  let out = null;
  const tried = [];
  for (const [bin, ...pre] of bins) {
    try {
      const res = await new Deno.Command(bin, { args: [...pre, "-c", script], cwd: root, env: { PYTHONDONTWRITEBYTECODE: "1" } }).output();
      if (res.code === 9009 || /Python was not found|Microsoft Store/.test(new TextDecoder().decode(res.stderr))) {
        tried.push(bin + ": Store alias, not a real Python");
        continue;
      }
      out = res;
      break;
    } catch (err) {
      tried.push(bin + ": " + String(err && err.message || err));
    }
  }
  assert(out, "no usable Python 3 (" + tried.join("; ") + ")");
  assert(out.code === 0, new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).replace(/\r/g, "").trim();
}

const ENTRIES = neverBlock.essential;
const HOSTS = ENTRIES.map((e) => e.host);
const GROUPS = ["captcha", "payments", "sign-in", "libraries"];
const under = (h, d) => h === d || h.endsWith("." + d);

// Entries with two labels. Each one is a whole registrable domain, so each
// needs a reason here: the vendor serves nothing else from it that a list
// should block.
const TWO_LABEL_OK = {
  "recaptcha.net": "Google's alternative reCAPTCHA host; only www.recaptcha.net is in use",
  "arkoselabs.com": "each Arkose Labs customer has its own subdomain (<company>-api.arkoselabs.com)",
  "unpkg.com": "the library host is the bare domain",
};

// Tracker and telemetry hosts of the same companies. The lists block them, and
// the essential list must not release them.
const MUST_STAY_BLOCKABLE = [
  "r.stripe.com", "errors.stripe.com", "t.paypal.com", "c.paypal.com", "b.stats.paypal.com",
  "client-analytics.braintreegateway.com", "analytics.plaid.com",
  "stripe.com", "paypal.com", "paypalobjects.com", "braintreegateway.com", "plaid.com", "squareup.com",
  "google.com", "microsoft.com", "microsoftonline.com", "msauth.net", "cloudflare.com", "jsdelivr.net",
];
const LOOKALIKES = (h) => ["not" + h, h + ".evil.example", h.replace(/\./g, "-") + ".example"];

Deno.test("essential source: each entry has a lowercase host, a known group, a reason, an https source and a date", () => {
  assert(Array.isArray(ENTRIES) && ENTRIES.length > 0, "essential list");
  for (const e of ENTRIES) {
    assert(JSON.stringify(Object.keys(e).sort()) === '["added","group","host","reason","source"]', "keys of " + JSON.stringify(e));
    assert(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e.host), "not a lowercase host: " + e.host);
    assert(GROUPS.includes(e.group), "group of " + e.host + ": " + e.group);
    assert(typeof e.reason === "string" && e.reason.trim().length > 10, "reason of " + e.host);
    assert(/^https:\/\/[a-z0-9.-]+\//.test(e.source), "source of " + e.host + ": " + e.source);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(e.added) && !Number.isNaN(Date.parse(e.added)), "added date of " + e.host + ": " + e.added);
  }
  assert(new Set(HOSTS).size === HOSTS.length, "duplicate essential host");
  for (const g of GROUPS) assert(ENTRIES.some((e) => e.group === g), "no entry in group " + g);
});

Deno.test("essential source: no entry is a public suffix, a captcha entry, a host that another entry covers, or an unexplained company domain", () => {
  for (const h of HOSTS) {
    // A host below a shared platform (challenges.cloudflare.com) is allowed: the
    // threat tier refuses it already. The entry itself must not be a suffix.
    assert(!PS.isPublicSuffix(h) && !PS.isIcannSuffix(h), h + " is a public suffix");
    assert(!neverBlock.suffixes.some((s) => under(h, s) || under(s, h)), h + " overlaps the captcha list");
    const labels = h.split(".").length;
    assert(labels >= 3 || Object.hasOwn(TWO_LABEL_OK, h), h + " is a whole registrable domain with no reason in TWO_LABEL_OK");
    // One entry never covers another: each line stands for one decision.
    for (const o of HOSTS) assert(o === h || !under(h, o), h + " is already covered by " + o);
  }
  for (const h of Object.keys(TWO_LABEL_OK)) assert(HOSTS.includes(h), "TWO_LABEL_OK names " + h + ", which is not in the list");
});

Deno.test("essential parity: the packer, the generated runtime file, the list refresh and the threat tier carry exactly the source list", async () => {
  const script = [
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    "probes = json.loads(" + JSON.stringify(JSON.stringify([...HOSTS, ...HOSTS.map((h) => "a." + h), ...MUST_STAY_BLOCKABLE, ...HOSTS.flatMap(LOOKALIKES)])) + ")",
    "print(json.dumps({'packer': list(mod.NEVER_BLOCK_ESSENTIAL), 'captcha': list(mod.NEVER_BLOCK_CAPTCHA), 'stream': list(mod.NEVER_BLOCK_SUFFIXES),",
    "  'generated': mod.render_never_block_captcha_js(mod.NEVER_BLOCK_CAPTCHA), 'never': {h: mod.is_never_block(h) for h in probes}}))",
  ].join("\n");
  const py = JSON.parse(await runPython(script));
  const want = JSON.stringify(HOSTS);
  assert(JSON.stringify(py.packer) === want, "packer essential list: " + JSON.stringify(py.packer));
  for (const h of HOSTS) assert(!py.stream.includes(h) && !py.captcha.includes(h), "essential host in another packer list: " + h);
  const generated = await Deno.readTextFile(new URL("../src/general/never-block-captcha.js", import.meta.url));
  assert(generated === py.generated, "src/general/never-block-captcha.js is stale: run python3 scripts/pack-filter-lists.py --never-block-captcha-js");
  assert(JSON.stringify(globalThis.GeckoNeverBlockCaptcha.ESSENTIAL) === want, "generated global: " + JSON.stringify(globalThis.GeckoNeverBlockCaptcha.ESSENTIAL));
  assert(JSON.stringify(PH.ESSENTIAL) === want, "threat tier essential list: " + JSON.stringify(PH.ESSENTIAL));
  for (const h of HOSTS) {
    assert(py.never[h] === true && py.never["a." + h] === true, "packer is_never_block misses " + h);
    assert(U.isNeverBlock(h) && U.isNeverBlock("a." + h) && U.isNeverBlock(h.toUpperCase() + "."), "runtime isNeverBlock misses " + h);
    assert(PH.protectedReason(h) !== null && PH.protectedReason("a." + h) !== null, "threat tier does not protect " + h);
    for (const l of LOOKALIKES(h)) {
      assert(py.never[l] === false, "packer never-blocks the lookalike " + l);
      assert(!U.isNeverBlock(l), "runtime never-blocks the lookalike " + l);
    }
  }
  for (const h of MUST_STAY_BLOCKABLE) {
    assert(py.never[h] === false, "packer never-blocks " + h);
    assert(!U.isNeverBlock(h), "runtime never-blocks " + h);
  }
});

Deno.test("essential hosts in the threat tier: the entry, its subdomains and its parents are refused; a lookalike is not", () => {
  for (const h of HOSTS) {
    const own = PH.protectedReason(h);
    assert(own !== null, "threat rule possible for " + h);
    assert(PH.protectedReason("x." + h) !== null, "threat rule possible for x." + h);
    // A DNR rule for a parent would also match the entry.
    const parts = h.split(".");
    for (let i = 1; i < parts.length - 1; i++) {
      const parent = parts.slice(i).join(".");
      assert(PH.protectedReason(parent) !== null, "threat rule possible for " + parent + ", a parent of " + h);
    }
    // A lookalike can be refused for another reason (a shared platform), but
    // never because of this list.
    const why = String(PH.protectedReason("not" + h));
    assert(!/protected/.test(why), "lookalike not" + h + " refused: " + why);
  }
  // A tracker host beside an entry stays open to a threat rule.
  for (const h of ["r.stripe.com", "t.paypal.com", "analytics.plaid.com"]) {
    assert(PH.protectedReason(h) === null, h + " refused: " + PH.protectedReason(h));
  }
});

Deno.test("essential hosts in the list refresh: a list line for an entry makes no rule; the tracker hosts beside it do", () => {
  const text = [
    "||js.stripe.com^", "||r.stripe.com^", "||www.paypal.com^", "||t.paypal.com^", "||sub.cdn.jsdelivr.net^",
    "||challenges.cloudflare.com^$third-party", "||login.microsoftonline.com^$script", "||notunpkg.com^", "||ads.example^",
  ].join("\n");
  // The parser keeps every line; the merge of the lists drops the entries
  // (mergeDomains for whole-domain lines, mergeScoped for scoped lines).
  const parsed = U.parseEntries(text);
  const domains = U.mergeDomains({ easylist: parsed.domains });
  const scoped = U.mergeScoped({ easylist: parsed.scoped }, domains);
  assert(parsed.scoped.length === 2, "the parser found the two scoped lines: " + JSON.stringify(parsed.scoped));
  const all = JSON.stringify({ domains, scoped });
  for (const h of ["js.stripe.com", "www.paypal.com", "sub.cdn.jsdelivr.net", "challenges.cloudflare.com", "login.microsoftonline.com"]) {
    assert(!all.includes('"' + h + '"'), "a list line for " + h + " survived: " + all);
  }
  for (const h of ["r.stripe.com", "t.paypal.com", "notunpkg.com", "ads.example"]) {
    assert(domains.includes(h), h + " was dropped: " + JSON.stringify(domains));
  }
});

Deno.test("essential hosts and the shipped rules: no block rule names an entry or a host below it, and the tracker hosts stay blocked", () => {
  const sets = { "general-network.json": generalRules, "threat-network.json": threatRules, "ubo-youtube-network.json": youtubeRules };
  for (const [name, rules] of Object.entries(sets)) {
    for (const r of rules) {
      if (!r.action || r.action.type !== "block") continue;
      for (const d of (r.condition && r.condition.requestDomains) || []) {
        for (const h of HOSTS) assert(!under(d, h), name + " rule " + r.id + " blocks " + d + " (essential entry " + h + ")");
      }
    }
  }
  const blocked = new Set(generalRules.filter((r) => r.action.type === "block").flatMap((r) => r.condition.requestDomains || []));
  for (const h of ["r.stripe.com", "t.paypal.com", "c.paypal.com", "analytics.plaid.com", "client-analytics.braintreegateway.com"]) {
    assert(blocked.has(h), "the shipped rules no longer block " + h);
  }
});

Deno.test("essential list is required: the packer refuses a bad entry, and the runtime files refuse a generated file without the list", async () => {
  const good = { host: "pay.example.com", group: "payments", reason: "a reason", source: "https://example.com/doc", added: "2026-12-08" };
  const bad = [
    [],
    [{ ...good, host: "Pay.Example.com" }],
    [{ ...good, host: "example" }],
    [{ ...good, group: "banks" }],
    [{ ...good, reason: " " }],
    [{ ...good, source: "http://example.com/doc" }],
    [{ ...good, added: "today" }],
    [{ host: good.host, group: good.group }],
    [good, good],
  ];
  const script = [
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    "cases = json.loads(" + JSON.stringify(JSON.stringify([[good], ...bad])) + ")",
    "out = []",
    "for c in cases:",
    "    try:",
    "        out.append(list(mod.load_never_block_essential({'essential': c})))",
    "    except SystemExit:",
    "        out.append(None)",
    "try:",
    "    mod.load_never_block_essential({})",
    "    out.append('no key accepted')",
    "except SystemExit:",
    "    out.append(None)",
    "print(json.dumps(out))",
  ].join("\n");
  const out = JSON.parse(await runPython(script));
  assert(JSON.stringify(out[0]) === '["pay.example.com"]', "a good entry was refused: " + JSON.stringify(out[0]));
  for (let i = 1; i < out.length; i++) assert(out[i] === null, "bad case " + i + " was accepted: " + JSON.stringify(out[i]));

  const old = Object.freeze({ SUFFIXES: Object.freeze(["hcaptcha.com"]) });
  let threw = false;
  try { new Function("self", protectedSource)({ GeckoPublicSuffix: PS, GeckoNeverBlockCaptcha: old }); } catch (e) { threw = /ESSENTIAL/.test(String(e)); }
  assert(threw, "protected-hosts.js loaded without the essential list");
  threw = false;
  const saved = globalThis.GeckoNeverBlockCaptcha;
  try {
    globalThis.GeckoNeverBlockCaptcha = old;
    try { new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()({}); } catch (e) { threw = /ESSENTIAL/.test(String(e)); }
  } finally {
    globalThis.GeckoNeverBlockCaptcha = saved;
  }
  assert(threw, "update.js loaded without the essential list");
});
