// A list that feeds only the threat tier (owner decision 47, 0.3.21: HaGeZi
// Fake). SOURCES `threatOnly` in src/general/update.js and `threat_only` in
// scripts/pack-filter-lists.py: its hosts go into the threat rules, not into
// the ordinary list rules (so they are not packed twice).
import "../src/threat/psl.js";
import "../src/general/filter-options.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import "../src/threat/compile.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import meta from "../src/rules/meta.json" with { type: "json" };
import threatMeta from "../src/rules/threat-meta.json" with { type: "json" };

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const TC = globalThis.GeckoThreatCompile;
const packer = await Deno.readTextFile(new URL("../scripts/pack-filter-lists.py", import.meta.url));

Deno.test("threat-only lists: the runtime and the packer name the same lists", () => {
  const runtime = U.SOURCES.filter((s) => s.threatOnly).map((s) => s.name).sort();
  const packed = [];
  for (const m of packer.matchAll(/\(\s*"([a-z0-9_]+)",\s*\{([^}]*)\}/g)) if (/"threat_only":\s*True/.test(m[2])) packed.push(m[1]);
  assert(JSON.stringify(runtime) === JSON.stringify(packed.sort()), `runtime ${runtime} vs packer ${packed}`);
  assert(runtime.includes("hagezi_fake"), "HaGeZi Fake is threat-only");
});

Deno.test("threat-only lists: in the threat tier, out of the list tier", () => {
  for (const name of U.THREAT_ONLY) {
    assert(TC.THREAT_LISTS.includes(name), name + " is a threat list");
    assert(!U.LIST_TIER_SOURCES.some((s) => s.name === name), name + " is not a list-tier source");
    assert(meta.sources[name] && meta.sources[name].threat_only === true && meta.sources[name].kept === 0, name + ": no packed list-rule entries");
    assert(threatMeta.sources[name] && threatMeta.sources[name].threat_hosts > 1000, name + ": hosts in the packed threat rules");
  }
});

Deno.test("threat-only lists: a refresh builds the list rules without them", () => {
  assert(/const listPayloads = Object\.fromEntries\(Object\.entries\(payloads\)\.filter\(\(\[n\]\) => !THREAT_ONLY\.has\(n\)\)\)/.test(updateSource), "swap filters the payloads");
  assert(/applyThreatRules\(deps, payloads, now/.test(updateSource), "the threat rules get every list");
});
