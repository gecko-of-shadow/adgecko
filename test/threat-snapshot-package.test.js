// src/rules/threat-snapshot.json is the offline fallback of the signed threat
// feed. The feed is dormant (no host and no key: src/feed/config.js, owner
// decisions D-1 and D-7), so nothing reads the file, and since 0.3.29 it is
// not in the package (owner decision 48: 0.54 MB for the list packs). The
// questions: is it out of the package and the gate's lists, and does a worker
// without the file go on, also with a feed set up. The file stays in the
// repository: scripts/build-threat-rules.mjs still writes it, and the feed
// tests read it. When the feed is set up, the file goes back into the package
// (docs/feed-setup.md).
import "../src/general/never-block-captcha.js";
import { loadWorker, settle } from "./fixtures/fake-chrome-worker.js";
import { pythonCommand } from "./fixtures/python-bin.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const ROOT = new URL("..", import.meta.url);
const SNAPSHOT = "src/rules/threat-snapshot.json";
const dec = new TextDecoder();

Deno.test("threat snapshot: not in the package list, not in the gate's required list; the feed code is", async () => {
  const out = await pythonCommand(["-B", "scripts/lib/package_files.py", "--root", "."], { cwd: ROOT, stdout: "piped", stderr: "piped" }).output();
  assert(out.code === 0, dec.decode(out.stderr));
  const files = dec.decode(out.stdout).replace(/\r/g, "").split("\n").filter(Boolean);
  assert(files.length > 50 && !files.includes(SNAPSHOT), "the snapshot is not packed");
  assert(files.includes("src/feed/client.js") && files.includes("src/rules/threat-network.json"), "the feed client and the threat ruleset are");
  const gate = Deno.readTextFileSync(new URL("scripts/release-gate.sh", ROOT));
  const required = /\nREQUIRED=\(\r?\n([\s\S]*?)\r?\n\)/.exec(gate)[1].split(/\s+/).filter(Boolean);
  assert(!required.includes(SNAPSHOT), "the gate does not require it");
  assert(Deno.statSync(new URL(SNAPSHOT, ROOT)).size > 100000, "the file stays in the repository");
});

Deno.test("threat snapshot: a worker without the file starts with no error, and its feed would use no snapshot", async () => {
  let deps = null;
  const w = loadWorker({ store: { settings: { v: 2, enabled: true, features: {} } }, noFile: (p) => p === SNAPSHOT, expose: (api) => { deps = api.feedDeps(); }, captureWarnings: true });
  w.install({ reason: "install" });
  await settle(300);
  assert(w.warnings.length === 0, "no warning: " + w.warnings.join(" | "));
  assert(w.store.feedState === undefined || w.store.feedState.status === "dormant", "the feed is dormant: " + JSON.stringify(w.store.feedState));
  assert(!w.fetched.some((u) => u.endsWith(SNAPSHOT)), "a dormant feed never asks for the file");
  // What a feed that is set up would get from this worker.
  assert((await deps.snapshotAllowed()) === false, "no file: the snapshot is not allowed, so the feed installs no rules from it");
  let threw = false;
  try { await deps.loadSnapshot(); } catch { threw = true; }
  assert(threw, "and a read of it fails clearly");
});

Deno.test("threat snapshot: a build that has the file again uses it as before (threat tier on: allowed; off: not)", async () => {
  let deps = null;
  loadWorker({ store: { settings: { v: 2, enabled: true, features: {} } }, expose: (api) => { deps = api.feedDeps(); } });
  await settle(50);
  assert((await deps.snapshotAllowed()) === true, "file there, threat tier on");
  const doc = await deps.loadSnapshot();
  assert(doc && doc.snapshot === true && Array.isArray(doc.dnr), "the file is read");
  let off = null;
  loadWorker({ store: { settings: { v: 2, enabled: true, features: { threatTier: false } } }, expose: (api) => { off = api.feedDeps(); } });
  await settle(50);
  assert((await off.snapshotAllowed()) === false, "threat tier off: not allowed");
});
