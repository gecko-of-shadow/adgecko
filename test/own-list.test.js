// Adgecko's own list (0.3.30): filters/adgecko.txt, source `adgecko_own` of
// src/general/update.js. The file is live as soon as it is on main, so each
// rule of filters/README.md is checked here, and the refresh path that reads
// it between the 12 h runs (fastDue, the `fast` run) is tested.
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import source from "../src/general/update.js" with { type: "text" };
import bundled from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const PH = globalThis.GeckoProtectedHosts;
const PSL = globalThis.GeckoPublicSuffix;
const TEXT = Deno.readTextFileSync(new URL("../filters/adgecko.txt", import.meta.url));
const OWN = U.SOURCES.find((s) => s.own);
const EXCEPTIONS_URL = U.SOURCES.find((s) => s.exceptions).url;
const HOUR = 60 * 60 * 1000;
const RULE = /^\|\|([a-z0-9-]+(?:\.[a-z0-9-]+)+)\^$/;

function rules(text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith("!")) return;
    out.push({ line: t, at: i + 1, lines });
  });
  return out;
}

Deno.test("own list: the source points at filters/adgecko.txt on main, is small, live-only and fast", () => {
  assert(OWN && OWN.name === "adgecko_own", "source adgecko_own");
  assert(OWN.url === "https://raw.githubusercontent.com/gecko-of-shadow/adgecko/main/filters/adgecko.txt", OWN.url);
  assert(OWN.fast && OWN.minDomains === 0 && OWN.maxDomains <= 5000 && !OWN.threatOnly && !OWN.hostsList, JSON.stringify(OWN));
  assert(U.isListUrl(OWN.url), "the list allow rule covers its host");
  assert(U.OWN_LISTS.has("adgecko_own") && U.SOURCES.filter((s) => s.fast && !s.exceptions).length === 1, "one fast list of blocks");
  const packer = Deno.readTextFileSync(new URL("../scripts/pack-filter-lists.py", import.meta.url));
  assert(!packer.includes("adgecko_own") && !packer.includes("filters/adgecko.txt"), "not packed into the release rules");
});

Deno.test("own list: header, one ||host^ per line, a dated comment above each, no duplicates", () => {
  assert(/^! Title: Adgecko own list$/m.test(TEXT), "title line");
  const rs = rules(TEXT);
  assert(rs.length >= 1 && rs.length <= 5000, "1 to 5000 rules: " + rs.length);
  const seen = new Set();
  for (const r of rs) {
    const m = RULE.exec(r.line);
    assert(m, "line " + r.at + " is not ||host^: " + r.line);
    assert(!seen.has(m[1]), "duplicate " + m[1]);
    seen.add(m[1]);
    // The comment block right above the rule (or above a run of rules) has a dated line.
    let i = r.at - 2;
    while (i >= 0 && RULE.test(r.lines[i].trim())) i--;
    let dated = false;
    while (i >= 0 && r.lines[i].trim().startsWith("!")) {
      if (/^! 20\d\d-\d\d-\d\d: \S/.test(r.lines[i].trim())) dated = true;
      i--;
    }
    assert(dated, "line " + r.at + " (" + m[1] + "): no dated comment above it");
  }
  assert(seen.has("qkuodcarb.in"), "the ClickAdu backup host of 2026-12-14");
});

Deno.test("own list: no protected, never-block or public-suffix host", () => {
  for (const { line } of rules(TEXT)) {
    const host = RULE.exec(line)[1];
    assert(!U.isNeverBlock(host), host + " is a never-block host");
    assert(!PH.protectedReason(host), host + " is protected: " + PH.protectedReason(host));
    assert(!PSL.isPublicSuffix(host), host + " is a public suffix");
  }
  const parsed = U.parseEntriesFull(TEXT);
  assert(parsed.domains.length === rules(TEXT).length && !parsed.scoped.length, "every line is a whole-domain block");
  for (const k of ["allow", "allowScoped", "cancel", "popup", "important"]) assert(!(parsed[k] && parsed[k].length), "no " + k + " entries");
  assert(U.checkListChange(null, parsed, null, "adgecko_own") === null, "the file passes the refresh checks");
});

Deno.test("own list: any protected host rejects the copy; size changes of a small list are fine", () => {
  const one = U.parseEntriesFull("||a-ads.example^\n");
  const three = U.parseEntriesFull("||a-ads.example^\n||b-ads.example^\n||c-ads.example^\n");
  const prev = { parser: U.PARSER_VERSION, count: 1 };
  assert(U.checkListChange(prev, three, null, "adgecko_own") === null, "1 -> 3 accepted for the own list");
  assert(/size changed/.test(U.checkListChange(prev, three, null, "easylist") || ""), "other lists keep the 25% check");
  assert(U.checkListChange({ parser: U.PARSER_VERSION, count: 3 }, one, null, "adgecko_own") === null, "3 -> 1 accepted (a line taken back)");
  const bad = U.parseEntriesFull("||a-ads.example^\n||hcaptcha.com^\n");
  assert(/protected/.test(U.checkListChange(prev, bad, null, "adgecko_own") || ""), "one protected host rejects the copy");
  // Runtime own-list invariants: no @@, scoped, cancel, limit, popup, important, >5000 lines, or >256 KB body.
  for (const [label, body] of [
    ["allow", "@@||ok.example^\n"],
    ["allow-scoped", "@@||ok.example^$script\n"],
    ["scoped", "||ads.example^$third-party\n"],
    ["cancel", "||ads.example^$badfilter\n"],
    ["limit", "@@||ok.example/path$script\n"],
    ["popup", "||ads.example^$popup\n"],
    ["important", "||ads.example^$important\n"],
  ]) {
    const parsed = U.parseEntriesFull(body);
    assert(U.checkListChange(prev, parsed, null, "adgecko_own") !== null, label + " must be rejected for own list");
  }
  const tooMany = U.parseEntriesFull(Array.from({ length: 5001 }, (_, i) => `||a${i}.example^`).join("\n"));
  assert(U.checkListChange(prev, tooMany, null, "adgecko_own") !== null, ">5000 rules rejected for own list");
  assert(U.OWN_MAX_LINES === 5000 && U.OWN_MAX_BYTES === 256 * 1024, "own-list caps exposed");
});

Deno.test("own list: refresh rejects raw @@, >5000 rule lines, >256 KB body, and clears rules when emptied", async () => {
  for (const [label, body] of [
    ["raw @@", HEAD + "@@||ok.example/foo\n||second-ads.example^\n"],
    ["scoped", HEAD + "||second-ads.example^$script\n"],
    ["popup", HEAD + "||second-ads.example^$popup\n"],
    ["important", HEAD + "||second-ads.example^$important\n"],
    ["too many lines", HEAD + Array.from({ length: 5001 }, (_, i) => `||h${i}.example^`).join("\n")],
    ["too large body", HEAD + "! " + "x".repeat(256 * 1024) + "\n||second-ads.example^\n"],
  ]) {
    const d = fakeDeps({ etag: "v1", body: HEAD + "||first-ads.example^\n" });
    assert((await U.refresh(d, {})).ok && blocks(d, "first-ads.example"), "primed " + label);
    d.t += 3 * HOUR;
    d.own = { etag: "bad-" + label, body };
    await U.refresh(d, {});
    const st = await d.getState();
    assert(st.lastErrors.adgecko_own && blocks(d, "first-ads.example") && !blocks(d, "second-ads.example"), label + " kept old copy: " + JSON.stringify(st.lastErrors));
  }
  // Emptying filters/adgecko.txt (0 rules) clears prior adgecko_own dynamic rules on a fast run.
  const d = fakeDeps({ etag: "v1", body: HEAD + "||first-ads.example^\n" });
  assert((await U.refresh(d, {})).ok && blocks(d, "first-ads.example"), "primed clear");
  d.t += 3 * HOUR;
  d.own = { etag: "empty", body: HEAD };
  const cleared = await U.refresh(d, {});
  const st = await d.getState();
  assert(cleared.ok && !st.lastErrors.adgecko_own && !blocks(d, "first-ads.example"), "empty own list cleared rules: " + JSON.stringify({ cleared, err: st.lastErrors }));
  assert(d.data.adgecko_own && d.data.adgecko_own.domains.length === 0, "stored empty payload");
});

// ---- the fast run between the 12 h runs ----
function fakeDeps(own) {
  const state = {}; let dynamic = []; const calls = []; const data = {};
  // Above every list's minDomains: a list without a copy has its own schedule.
  const big = (tag) => "! Expires: 4 days\n" + Array.from({ length: 20000 }, (_, i) => `||${tag}${i}.example.com^`).join("\n");
  const deps = {
    calls, data, get dynamic() { return dynamic; }, t: 1e12, own,
    fetch: async (url, init) => {
      // The live exceptions (test/live-exceptions.test.js) are a file of their own.
      if (url === EXCEPTIONS_URL) return init.headers["If-None-Match"] ? { ok: false, status: 304, headers: new Headers() } : { ok: true, status: 200, headers: new Headers({ ETag: '"x"' }), text: async () => "! no lines\n" };
      calls.push({ url, headers: init.headers });
      if (url === OWN.url) {
        const o = deps.own;
        if (o instanceof Error) throw o;
        if (init.headers["If-None-Match"] === '"' + o.etag + '"') return { ok: false, status: 304, headers: new Headers() };
        return { ok: true, status: 200, headers: new Headers({ ETag: '"' + o.etag + '"' }), text: async () => o.body };
      }
      return { ok: true, status: 200, headers: new Headers({ ETag: '"e"' }), text: async () => big(new URL(url).pathname.replace(/[^a-z0-9]/gi, "").slice(-10)) };
    },
    now: () => deps.t,
    getState: async () => structuredClone(state),
    setState: async (p) => Object.assign(state, structuredClone(p)),
    getListData: async (names) => Object.fromEntries(names.filter((n) => data[n]).map((n) => [n, structuredClone(data[n])])),
    setListData: async (name, payload) => { data[name] = structuredClone(payload); },
    removeListData: async (names) => { for (const n of names) delete data[n]; },
    getDynamicRules: async () => dynamic.slice(),
    updateDynamicRules: async ({ removeRuleIds, addRules }) => { dynamic = dynamic.filter((r) => !removeRuleIds.includes(r.id)).concat(addRules); },
    setStaticEnabled: async () => {},
    loadBundled: async () => ({ rules: bundled, extraIds: [mergeMeta.extra_tracker_rule_id] }),
    enabled: () => true,
    writeCosmetic: async () => {},
  };
  return deps;
}
const blocks = (d, host) => d.dynamic.some((r) => r.action.type === "block" && (r.condition.requestDomains || []).includes(host));
const HEAD = "! Title: Adgecko own list\n";

Deno.test("fast run: a new line in the own list is blocked within one alarm, without a 12 h run", async () => {
  const d = fakeDeps({ etag: "v1", body: HEAD + "||first-ads.example^\n" });
  const r0 = await U.refresh(d, {});
  assert(r0.ok && blocks(d, "first-ads.example"), "first run: " + JSON.stringify(r0));
  const st0 = await d.getState();
  // One hour later: too early for both.
  d.t += 1 * HOUR;
  assert((await U.refresh(d, {})).reason === "throttled", "1 h: throttled");
  // Three hours later: the own list changed; only it is fetched.
  d.t += 2 * HOUR;
  d.own = { etag: "v2", body: HEAD + "||first-ads.example^\n||second-ads.example^\n" };
  d.calls.length = 0;
  const r1 = await U.refresh(d, {});
  assert(d.calls.length === 1 && d.calls[0].url === OWN.url && d.calls[0].headers["If-None-Match"] === '"v1"', "one conditional request: " + JSON.stringify(d.calls));
  assert(r1.ok && blocks(d, "second-ads.example") && blocks(d, "first-ads.example"), "rebuilt: " + JSON.stringify(r1));
  assert(blocks(d, "a0.example.com") || d.dynamic.length > 20, "the other lists stay in the rules");
  const st1 = await d.getState();
  assert(st1.lastRunAt === st0.lastRunAt && st1.lastAttemptAt === st0.lastAttemptAt, "the 12 h schedule is untouched");
  // Taken back: the line is gone at the next fast check.
  d.t += 3 * HOUR;
  d.own = { etag: "v3", body: HEAD + "||first-ads.example^\n" };
  await U.refresh(d, {});
  assert(!blocks(d, "second-ads.example") && blocks(d, "first-ads.example"), "a removed line is unblocked");
});

Deno.test("fast run: an unchanged list (304) rebuilds nothing and reports no run; a failure keeps the copy and the others' errors", async () => {
  const d = fakeDeps({ etag: "v1", body: HEAD + "||first-ads.example^\n" });
  await U.refresh(d, {});
  await d.setState({ lastErrors: { easylist: "easylist.to: timeout" }, lastErrorAt: d.t });
  let writes = 0;
  const upd = d.updateDynamicRules;
  d.updateDynamicRules = async (x) => { writes++; return upd(x); };
  d.t += 3 * HOUR;
  const r = await U.refresh(d, {});
  assert(r.ran === false && r.reason === "fast lists unchanged" && writes === 0, JSON.stringify(r));
  d.t += 3 * HOUR;
  d.own = new TypeError("Failed to fetch");
  const f = await U.refresh(d, {});
  const st = await d.getState();
  assert(f.ran === false && /fast lists/.test(f.reason) && writes === 0 && blocks(d, "first-ads.example"), JSON.stringify(f));
  assert(st.lastErrors.easylist && st.lastErrors.adgecko_own, "errors merged: " + JSON.stringify(st.lastErrors));
  // The next fast check waits FAST_MIN_MS after the failed one.
  d.t += 1 * HOUR;
  d.calls.length = 0;
  assert((await U.refresh(d, {})).reason === "throttled" && d.calls.length === 0, "no retry storm");
});

Deno.test("fast run: none before the first 12 h run fetched the list, none after Revert lists, none with a protected host", async () => {
  const d = fakeDeps({ etag: "v1", body: HEAD + "||first-ads.example^\n" });
  assert(!U.fastDue({}, d.t) && !U.fastDue({ dynamicActive: true, lists: {} }, d.t), "no copy yet: the 12 h run fetches it");
  await U.refresh(d, {});
  assert(U.fastDue(await d.getState(), d.t + 3 * HOUR), "control: due 3 h after a run");
  await U.revertLists(d);
  assert(!U.fastDue(await d.getState(), d.t + 3 * HOUR), "after a revert the 12 h hold stands");
  const e = fakeDeps({ etag: "v1", body: HEAD + "||first-ads.example^\n" });
  await U.refresh(e, {});
  e.t += 3 * HOUR;
  e.own = { etag: "v2", body: HEAD + "||first-ads.example^\n||hcaptcha.com^\n" };
  await U.refresh(e, {});
  const st2 = await e.getState();
  assert(/protected/.test(st2.lastErrors.adgecko_own || "") && blocks(e, "first-ads.example") && !blocks(e, "hcaptcha.com"), JSON.stringify(st2.lastErrors));
});
