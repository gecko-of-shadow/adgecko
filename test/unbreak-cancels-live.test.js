// uBlock Origin's own lists take back a block that breaks sites
// (`||host^$badfilter`). The packer reads those lists for URL rules only and
// the browser never downloads them, so each list refresh blocked the hosts
// again (blocking audit of 2026-12-23: piano.io, t.co and 53 more). The
// packer now puts their cancel lines into packed-cross.json ("always"), and
// the refresh applies them next to the cancel lines of the downloaded lists.
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import source from "../src/general/update.js" with { type: "text" };
import { evaluate } from "./fixtures/dnr-matcher.js";

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const DOC = globalThis.GeneralFilterOptions.DOCUMENT_KEY;
const ALWAYS = { cancel: ["freed.example\n", "party.example\np=thirdParty|t=|x="], cancelAllow: ["taken-back.example\n"], popupCancel: ["landing.example"] };
const EASYLIST = "||freed.example^\n||party.example^$third-party\n||listed.example^\n||landing.example^\n||landing.example^$popup\n||landing2.example^\n||landing2.example^$popup\n@@||taken-back.example^\n||taken-back.example^";

async function refreshed(always, down) {
  let dynamic = [];
  const state = {}; const data = {};
  const packedCross = { version: 1, lists: {} };
  if (always) packedCross.always = always;
  const r = await U.refresh({
    now: () => 1e12,
    getState: async () => structuredClone(state),
    setState: async (p) => Object.assign(state, structuredClone(p)),
    fetch: async (url) => {
      const src = U.SOURCES.find((s) => [s.url].concat(s.mirrors).includes(url));
      if (src.name === down) throw new TypeError("Failed to fetch");
      const text = Array.from({ length: src.own ? 0 : 12000 }, (_, i) => `||${src.name.replace(/_/g, "-")}-${i}.example^`).join("\n") + (src.name === "easylist" ? "\n" + EASYLIST : "");
      return { ok: true, status: 200, headers: new Headers(), text: async () => text };
    },
    getListData: async (names) => Object.fromEntries(names.filter((n) => data[n]).map((n) => [n, structuredClone(data[n])])),
    setListData: async (n, p) => { data[n] = structuredClone(p); },
    removeListData: async (names) => { for (const n of names) delete data[n]; },
    getDynamicRules: async () => dynamic,
    updateDynamicRules: async ({ removeRuleIds, addRules }) => { dynamic = dynamic.filter((x) => !removeRuleIds.includes(x.id)).concat(addRules); },
    setStaticEnabled: async () => {},
    loadBundled: async () => ({ rules: [], extraIds: [], packedCross }),
    enabled: () => true,
    writeCosmetic: async () => {},
  }, { manual: true });
  assert(r.ok, JSON.stringify(r));
  return (host, type = "script") => evaluate(dynamic, { url: "https://" + host + "/", type, frames: type === "main_frame" ? [] : ["news.example"] }).action === "block";
}

Deno.test("unbreak cancels: a list refresh does not block a host again that uBlock Origin's lists free", async () => {
  const before = await refreshed(null);
  assert(before("freed.example") && before("party.example") && before("landing.example", "main_frame"), "control: without the cancels the lists block them");
  assert(!before("taken-back.example"), "control: the list's own exception");
  const blocks = await refreshed(ALWAYS);
  assert(!blocks("freed.example"), "freed.example is blocked again");
  assert(!blocks("party.example"), "the third-party form is blocked again");
  assert(!blocks("landing.example", "main_frame"), "a withdrawn pop-up filter still closes the page");
  assert(blocks("listed.example") && blocks("landing.example") && blocks("landing2.example", "main_frame"), "a block that nobody took back is lost");
  assert(blocks("taken-back.example"), "an exception that uBlock Origin withdraws still lifts the block");
});

Deno.test("unbreak cancels: they also hold when a list could not be downloaded", async () => {
  const blocks = await refreshed(ALWAYS, "adguard_base");
  assert(!blocks("freed.example") && blocks("listed.example"), "partial refresh");
});

async function packer(lines) {
  const code = ["import importlib.util, json", "from collections import OrderedDict", "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)", "spec.loader.exec_module(mod)"].concat(lines).join("\n");
  for (const cmd of ["python3", "python", "py"]) {
    try {
      const out = await new Deno.Command(cmd, { args: ["-c", code], stdout: "piped", stderr: "piped", env: { PYTHONUTF8: "1" } }).output();
      if (out.success) return JSON.parse(new TextDecoder().decode(out.stdout));
      if (cmd === "py") throw new Error(new TextDecoder().decode(out.stderr));
    } catch (e) { if (cmd === "py") throw e; }
  }
}

Deno.test("unbreak cancels: the packer writes the cancel lines of the lists that the browser never downloads", async () => {
  const out = await packer([
    "url = {'ublock_unbreak': '||freed.example^$badfilter\\n||party.example^$3p,badfilter\\n@@||taken-back.example^$badfilter\\n||landing.example^$popup,badfilter\\n||new.example^\\n@@||lift.example^\\n||deep.example/path$badfilter'}",
    "print(json.dumps(mod.packed_cross_data(OrderedDict([('easylist', mod.extract_list('||a.example^'))]), url)))",
  ]);
  assert(JSON.stringify(out.always.cancel) === JSON.stringify(ALWAYS.cancel), JSON.stringify(out.always));
  assert(JSON.stringify(out.always.cancelAllow) === JSON.stringify(ALWAYS.cancelAllow), JSON.stringify(out.always));
  assert(JSON.stringify(out.always.popupCancel) === JSON.stringify(ALWAYS.popupCancel), JSON.stringify(out.always));
  assert(Object.keys(out.always).length === 3, "only cancels, never a block or an exception: " + JSON.stringify(out.always));
});

Deno.test("unbreak cancels: the shipped file has them, for real hosts only", () => {
  const p = JSON.parse(Deno.readTextFileSync(new URL("../src/rules/packed-cross.json", import.meta.url)));
  assert(p.always && p.always.cancel.length > 50, "no cancel lines packed");
  for (const c of p.always.cancel) assert(/^[a-z0-9.-]+\.[a-z0-9-]+\n/.test(c), JSON.stringify(c));
  assert(p.always.cancel.includes("piano.io\n"), "piano.io (corriere.it and others)");
  assert(DOC, "scope key");
});
