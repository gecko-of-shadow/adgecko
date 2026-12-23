// Packed list payloads (gzip as base64 text under listData:z:<name>), in two
// phases. Phase 1 is what the worker source ships: it reads a packed copy but
// writes the plain copy under listData:<name>. Phase 2 (a later release) turns
// LIST_DATA_PACKED_WRITES on; the fixture option `packedWrites` runs the worker
// source with the constant set to true, so both modes are tested here.
//
// The tests run the worker model and assert what lands in chrome.storage.local
// and what a refresh does with it. Three defects of a one-step change each
// have a test, in both modes:
//   - packed keys left in storage after a step back to an older build,
//   - a stale packed copy used in place of a newer plain copy,
//   - a failed write that loses the last good copy.
// "An older build" is modelled by the storage it leaves behind (plain copies
// next to packed keys, or an empty listState next to packed keys). No old
// worker source runs here.
import "../src/general/never-block-captcha.js";
import { loadWorker, settle } from "./fixtures/fake-chrome-worker.js";
import updateSource from "../src/general/update.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const NAMES = U.SOURCES.map((s) => s.name);
const OWN_URL = U.SOURCES.find((s) => s.own).url;
// The live exceptions file holds no blocks: a valid one with no line.
const EXCEPTIONS_URL = U.SOURCES.find((s) => s.exceptions).url;
const NO_EXCEPTIONS = "! Expires: 4 days\n";
const expectedCount = (n, c) => (n === "adgecko_allow" ? 0 : n === "adgecko_own" ? Math.floor(c / 10) : c);
const urlCount = (url, c) => (url === OWN_URL ? Math.floor(c / 10) : c);
const UPDATE = { source: "adgecko-general", type: "updateLists" };
const REVERT = { source: "adgecko-general", type: "revertLists" };

// Synthetic hosts: they pack far better than a real list, so no test here
// makes a claim about the compression ratio of real data.
const listBody = (tag, count) => "! Expires: 4 days\n" + Array.from({ length: count }, (_, i) => `||${tag}${i}.example.com^`).join("\n");
const tagOf = (url) => new URL(url).pathname.replace(/[^a-z0-9]/gi, "").slice(-12);
// mode.value "200": full list with the ETag mode.etag; "304": Not Modified
// when the request carries that ETag. mode.count is the number of hosts in
// each list. Every list request is logged with its headers.
function listFetch(log, mode) {
  return async (url, init) => {
    if (url.startsWith("chrome-extension://") && url.endsWith("/src/rules/threat-network.json")) {
      return new Response(Deno.readTextFileSync(new URL("../src/rules/threat-network.json", import.meta.url)));
    }
    const headers = (init && init.headers) || {};
    log.push({ url, etag: headers["If-None-Match"] });
    if (mode.value === "304" && headers["If-None-Match"] === mode.etag) return new Response(null, { status: 304 });
    return new Response(url === EXCEPTIONS_URL ? NO_EXCEPTIONS : listBody(tagOf(url), urlCount(url, mode.count)), { headers: { ETag: mode.etag } });
  };
}
async function gunzipB64(d) {
  const bin = Uint8Array.from(atob(d), (c) => c.charCodeAt(0));
  const out = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return JSON.parse(out);
}
const zKey = (n) => "listData:z:" + n;
const plainKey = (n) => "listData:" + n;
const zKeysIn = (store) => Object.keys(store).filter((k) => k.startsWith("listData:z:"));
const BASE = { generalEnabled: true, generalAllowedOrigins: [] };

function start(store, opts = {}, modeInit = {}) {
  const log = [];
  const mode = Object.assign({ value: "200", etag: '"e"', count: 30000 }, modeInit);
  const w = loadWorker(Object.assign({ store, listFetch: listFetch(log, mode), captureWarnings: true }, opts));
  return { w, log, mode };
}
async function freshRefresh(opts = {}, modeInit = {}) {
  const s = start(BASE, opts, modeInit);
  await settle(50);
  s.res = await s.w.send(UPDATE);
  assert(s.res && s.res.ok, "first refresh ok: " + JSON.stringify(s.res));
  return s;
}
// The stored payload of one list, whichever key holds it.
async function payloadOf(store, n) {
  if (store[plainKey(n)]) return store[plainKey(n)];
  return store[zKey(n)] ? gunzipB64(store[zKey(n)].d) : null;
}
const PHASES = [
  { packedWrites: false, label: "phase 1 (plain writes)" },
  { packedWrites: true, label: "phase 2 (packed writes)" },
];

Deno.test("list storage: the shipped worker source has packed writes turned off (phase 1)", () => {
  const backgroundSource = Deno.readTextFileSync(new URL("../src/general-background.js", import.meta.url));
  // The release that turns packed writes on changes this test with the constant.
  assert(backgroundSource.split("const LIST_DATA_PACKED_WRITES = false;").length === 2, "LIST_DATA_PACKED_WRITES = false, one time");
  assert(!backgroundSource.includes("const LIST_DATA_PACKED_WRITES = true"), "not turned on");
});

Deno.test("phase 1: a refresh stores every list plain under listData:<name> and writes no listData:z: key", async () => {
  const { w } = await freshRefresh();
  for (const n of NAMES) {
    const p = w.store[plainKey(n)];
    assert(p && Array.isArray(p.domains) && p.domains.length === expectedCount(n, 30000) && p.parser === U.PARSER_VERSION, n + " stored plain");
  }
  assert(zKeysIn(w.store).length === 0, "no packed key: " + zKeysIn(w.store));
  assert(w.store.listState.dynamicActive === true && w.dnr.dynamic.length > 0, "list rules installed");
});

Deno.test("phase 2: a refresh stores every list packed under listData:z:<name>, smaller than its plain JSON, and nothing under listData:<name>", async () => {
  const { w } = await freshRefresh({ packedWrites: true });
  for (const n of NAMES) {
    const z = w.store[zKey(n)];
    assert(z && z.z === "gzip-b64" && typeof z.d === "string", n + " packed: " + JSON.stringify(z && Object.keys(z)));
    assert(!(plainKey(n) in w.store), n + " has no plain copy");
    const p = await gunzipB64(z.d);
    assert(Array.isArray(p.domains) && p.domains.length === expectedCount(n, 30000) && p.parser === U.PARSER_VERSION, n + " unpacks to the parsed payload");
    // An exceptions file with no line is a few bytes: nothing to pack.
    if (n !== "adgecko_allow") assert(z.d.length < JSON.stringify(p).length, n + " smaller than plain: " + z.d.length + " vs " + JSON.stringify(p).length);
  }
  assert(w.store.listState.dynamicActive === true && w.dnr.dynamic.length > 0, "list rules installed");
});

Deno.test("phase 1 reads the packed copies a phase 2 build left (a 304 keeps them, with validators sent), and a 200 replaces them with plain copies", async () => {
  const first = await freshRefresh({ packedWrites: true });
  const domains = first.res.result.domains;
  const { w, log, mode } = start(structuredClone(first.w.store), {}, { value: "304" });
  await settle(50);
  const res = await w.send(UPDATE);
  // A list missing from storage is rebuilt from the packed bundle instead
  // (far more domains), so the domain count tells which data was used.
  assert(res && res.ok && res.result.domains === domains, "rebuilt from the packed payloads: " + JSON.stringify(res) + " vs " + domains);
  assert(log.length >= NAMES.length && log.every((r) => r.etag === '"e"'), "the packed copies count as present, conditional requests only: " + JSON.stringify(log.slice(0, 3)));
  for (const n of NAMES) assert(zKey(n) in w.store && !(plainKey(n) in w.store), n + " left packed after 304");
  assert(!w.warnings.some((t) => /unpack/.test(t)), "no unpack warning: " + JSON.stringify(w.warnings));
  mode.value = "200";
  const res2 = await w.send(UPDATE);
  assert(res2 && res2.ok && res2.result.domains === domains, "second refresh ok: " + JSON.stringify(res2));
  for (const n of NAMES) assert(plainKey(n) in w.store && !(zKey(n) in w.store), n + " rewritten plain, packed copy gone");
});

Deno.test("phase 2 reads the plain copies an older build left (a 304 keeps them), and a 200 replaces them with packed copies", async () => {
  const first = await freshRefresh();
  const domains = first.res.result.domains;
  const { w, log, mode } = start(structuredClone(first.w.store), { packedWrites: true }, { value: "304" });
  await settle(50);
  const res = await w.send(UPDATE);
  assert(res && res.ok && res.result.domains === domains, "rebuilt from the plain payloads: " + JSON.stringify(res) + " vs " + domains);
  assert(log.length >= NAMES.length && log.every((r) => r.etag === '"e"'), "conditional requests only: " + JSON.stringify(log.slice(0, 3)));
  for (const n of NAMES) assert(plainKey(n) in w.store && !(zKey(n) in w.store), n + " left plain after 304");
  mode.value = "200";
  const res2 = await w.send(UPDATE);
  assert(res2 && res2.ok && res2.result.domains === domains, "second refresh ok: " + JSON.stringify(res2));
  for (const n of NAMES) assert(zKey(n) in w.store && !(plainKey(n) in w.store), n + " rewritten packed, plain copy gone");
});

Deno.test("phase 2 without CompressionStream stores plain listData:<name> payloads and reads them back", async () => {
  const saved = globalThis.CompressionStream;
  delete globalThis.CompressionStream;
  try {
    const { w } = await freshRefresh({ packedWrites: true });
    for (const n of NAMES) {
      const p = w.store[plainKey(n)];
      assert(p && Array.isArray(p.domains) && p.domains.length === expectedCount(n, 30000), n + " stored plain");
      assert(!(zKey(n) in w.store), n + " no packed copy");
    }
  } finally {
    globalThis.CompressionStream = saved;
  }
});

for (const phase of PHASES) {
  const opt = { packedWrites: phase.packedWrites };

  // ---- packed keys left behind by a step back to an older build ----

  Deno.test(phase.label + ": packed keys with no entry in listState (an older build reverted the lists) are removed by the next refresh, a key of an unknown list too", async () => {
    const packed = await freshRefresh({ packedWrites: true });
    for (const getKeys of [true, false]) {
      const store = Object.assign({}, BASE, { listState: { schema: 2, lists: {}, dynamicActive: false } });
      for (const n of NAMES) store[zKey(n)] = structuredClone(packed.w.store[zKey(n)]);
      store[zKey("list_of_a_later_build")] = structuredClone(packed.w.store[zKey(NAMES[0])]);
      const { w, log } = start(store, Object.assign({ getKeys }, opt), { etag: '"new"', count: 25000 });
      await settle(50);
      const res = await w.send(UPDATE);
      assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
      assert(log.every((r) => r.etag === undefined), "an orphan is no stored copy: full downloads only");
      for (const n of NAMES) {
        const p = await payloadOf(w.store, n);
        assert(p && p.domains.length === expectedCount(n, 25000), n + " holds the new download, one copy");
        assert(!(zKey(n) in w.store && plainKey(n) in w.store), n + " not stored two times");
        assert((zKey(n) in w.store) === phase.packedWrites, n + " in the key of this phase");
      }
      // Without storage.local.getKeys only keys of known list names can be found.
      assert((zKey("list_of_a_later_build") in w.store) === !getKeys, "unknown list, getKeys " + getKeys + ": " + zKeysIn(w.store));
    }
  });

  Deno.test(phase.label + ": packed keys next to newer plain copies (an older build downloaded the lists again) are removed by a refresh that reads no payload", async () => {
    const packed = await freshRefresh({ packedWrites: true });
    const older = await freshRefresh({}, { etag: '"b"', count: 25000 });
    for (const getKeys of [true, false]) {
      // The storage error fires on every list payload write: these refreshes
      // may only remove.
      const { w } = start(structuredClone(older.w.store), Object.assign({ getKeys, setError: (items) => (Object.keys(items).some((k) => k.startsWith("listData:")) ? "no payload write expected" : null) }, opt), { value: "304", etag: '"b"', count: 25000 });
      await settle(50);
      // The first refresh of a new worker installs the rules and reads the payloads.
      const res = await w.send(UPDATE);
      assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
      // Now the packed keys appear next to the plain copies, and every server
      // answers 304 to an unchanged state: nothing rebuilds the rules.
      for (const n of NAMES) w.store[zKey(n)] = structuredClone(packed.w.store[zKey(n)]);
      const before = w.totalBytes();
      const onePayload = JSON.stringify(w.store[plainKey(NAMES[0])]).length;
      w.resetBytes();
      const res2 = await w.send(UPDATE);
      assert(res2 && res2.ok, "second refresh ok: " + JSON.stringify(res2));
      assert(w.bytesRead < onePayload, "no payload was read: " + w.bytesRead + " bytes read, one payload is " + onePayload);
      assert(zKeysIn(w.store).length === 0, "getKeys " + getKeys + ": no packed key left: " + zKeysIn(w.store));
      for (const n of NAMES) assert(w.store[plainKey(n)] && w.store[plainKey(n)].domains.length === expectedCount(n, 25000), n + " plain copy untouched");
      assert(w.totalBytes() < before, "storage went down: " + before + " -> " + w.totalBytes());
    }
  });

  Deno.test(phase.label + ": Revert lists removes plain and packed copies, a packed key of an unknown list too", async () => {
    const packed = await freshRefresh({ packedWrites: true });
    const plain = await freshRefresh();
    for (const getKeys of [true, false]) {
      const store = structuredClone(plain.w.store);
      for (const n of NAMES.slice(0, 3)) store[zKey(n)] = structuredClone(packed.w.store[zKey(n)]);
      store[zKey("list_of_a_later_build")] = structuredClone(packed.w.store[zKey(NAMES[0])]);
      const { w } = start(store, Object.assign({ getKeys }, opt));
      await settle(50);
      const r = await w.send(REVERT);
      assert(r && r.ok, "revert ok: " + JSON.stringify(r));
      const left = Object.keys(w.store).filter((k) => k.startsWith("listData:"));
      assert(JSON.stringify(left) === JSON.stringify(getKeys ? [] : [zKey("list_of_a_later_build")]), "getKeys " + getKeys + ": left " + left);
    }
  });

  // ---- a stale packed copy must not win over a newer plain copy ----

  Deno.test(phase.label + ": with both keys in storage the plain copy is used, and only the packed key is removed", async () => {
    const stale = await freshRefresh({ packedWrites: true }, { etag: '"a"', count: 30000 });
    const newer = await freshRefresh({}, { etag: '"b"', count: 25000 });
    assert(newer.res.result.domains !== stale.res.result.domains, "the two generations differ in size");
    const store = structuredClone(newer.w.store);
    for (const n of NAMES) store[zKey(n)] = structuredClone(stale.w.store[zKey(n)]);
    // One packed copy is also unreadable: it still must not take the plain copy with it.
    store[zKey(NAMES[1])] = { z: "gzip-b64", d: "bm90IGd6aXA=" };
    const { w, log } = start(store, opt, { value: "304", etag: '"b"', count: 25000 });
    await settle(50);
    const res = await w.send(UPDATE);
    assert(res && res.ok && res.result.domains === newer.res.result.domains, "rules from the newer plain generation: " + JSON.stringify(res.result) + " vs " + newer.res.result.domains);
    assert(log.every((r) => r.etag === '"b"'), "validators of the plain generation");
    assert(zKeysIn(w.store).length === 0, "packed keys removed: " + zKeysIn(w.store));
    for (const n of NAMES) assert(w.store[plainKey(n)] && w.store[plainKey(n)].domains.length === expectedCount(n, 25000), n + " plain copy kept");
    // The same when the clean-up before the refresh did not see the packed
    // keys: here they appear at the first list request, after it ran, so the
    // read of the payloads itself has to choose.
    let late = null;
    const s2 = start(structuredClone(newer.w.store), Object.assign({ onFetch: (url) => {
      if (late || url.startsWith("chrome-extension://")) return;
      late = true;
      for (const n of NAMES) s2.w.store[zKey(n)] = structuredClone(store[zKey(n)]);
    } }, opt), { value: "304", etag: '"b"', count: 25000 });
    await settle(50);
    const res2 = await s2.w.send(UPDATE);
    assert(late, "the packed keys were added during the refresh");
    assert(res2 && res2.ok && res2.result.domains === newer.res.result.domains, "read path: rules from the plain generation: " + JSON.stringify(res2.result));
    assert(zKeysIn(s2.w.store).length === 0, "read path: packed keys removed: " + zKeysIn(s2.w.store));
    for (const n of NAMES) assert(s2.w.store[plainKey(n)] && s2.w.store[plainKey(n)].domains.length === expectedCount(n, 25000), n + " plain copy kept by the read path");
  });

  // ---- a failed write must keep the last good copy ----

  Deno.test(phase.label + ": a refresh whose payload writes all fail (not a quota error) keeps the last good copy of every list and reports the error", async () => {
    const first = await freshRefresh(opt, { etag: '"a"', count: 30000 });
    let fail = false;
    const { w, mode } = start(structuredClone(first.w.store), Object.assign({ setError: (items) => (fail && Object.keys(items).some((k) => k.startsWith("listData:")) ? "An I/O error happened" : null) }, opt), { etag: '"a"', count: 30000 });
    await settle(50);
    fail = true;
    mode.etag = '"b"';
    mode.count = 25000;
    await w.send(UPDATE);
    let kept = 0;
    for (const n of NAMES) {
      const p = await payloadOf(w.store, n);
      if (p && p.domains.length === expectedCount(n, 30000)) kept += 1;
    }
    assert(kept === NAMES.length, "last good copies kept: " + kept + " of " + NAMES.length);
    const st = w.store.listState;
    assert(Object.keys(st.lastErrors || {}).length === NAMES.length, "every list has an error: " + JSON.stringify(st.lastErrors));
    assert(st.lastError && /I\/O error/.test(st.lastError.message), "storage error recorded for the popup: " + JSON.stringify(st.lastError));
    for (const n of NAMES) assert(st.lists[n] && st.lists[n].etag === '"a"', n + " keeps the validators of the stored copy");
  });

  Deno.test(phase.label + ": a refresh whose payload writes all fail for the quota keeps the copy under the written key and reports the error", async () => {
    const first = await freshRefresh(opt, { etag: '"a"', count: 30000 });
    let fail = false;
    const { w, mode } = start(structuredClone(first.w.store), Object.assign({ setError: (items) => (fail && Object.keys(items).some((k) => k.startsWith("listData:")) ? "QUOTA_BYTES quota exceeded" : null) }, opt), { etag: '"a"', count: 30000 });
    await settle(50);
    fail = true;
    mode.etag = '"b"';
    mode.count = 25000;
    await w.send(UPDATE);
    for (const n of NAMES) {
      const p = await payloadOf(w.store, n);
      assert(p && p.domains.length === expectedCount(n, 30000), n + " last good copy kept");
    }
    const st = w.store.listState;
    assert(Object.keys(st.lastErrors || {}).length === NAMES.length, "every list has an error: " + JSON.stringify(st.lastErrors));
    assert(st.lastError && /QUOTA_BYTES/.test(st.lastError.message), "quota error recorded for the popup: " + JSON.stringify(st.lastError));
  });

  // ---- a packed copy that cannot be read ----

  Deno.test(phase.label + ": a packed payload that does not unpack is removed with a warning and downloaded again without validators on the next refresh", async () => {
    const first = await freshRefresh({ packedWrites: true });
    const store = structuredClone(first.w.store);
    const victim = NAMES[0];
    store[zKey(victim)] = { z: "gzip-b64", d: "bm90IGd6aXA=" }; // base64 of "not gzip"
    const { w, log } = start(store, opt, { value: "304" });
    await settle(50);
    const res = await w.send(UPDATE);
    assert(res && res.ok, "the refresh still succeeds: " + JSON.stringify(res));
    assert(res.result.domains > first.res.result.domains, "the dropped list came from the packed bundle meanwhile: " + JSON.stringify(res.result));
    assert(!(zKey(victim) in w.store) && !(plainKey(victim) in w.store), "corrupt payload removed");
    assert(w.warnings.some((t) => t.includes("did not unpack") && t.includes(victim)), "warned: " + JSON.stringify(w.warnings));
    for (const n of NAMES.slice(1)) assert(zKey(n) in w.store, n + " untouched");
    log.length = 0;
    const res3 = await w.send(UPDATE);
    assert(res3 && res3.ok && res3.result.domains === first.res.result.domains, "back to the downloaded data: " + JSON.stringify(res3));
    const again = log.find((r) => tagOf(r.url) === tagOf(U.SOURCES[0].url));
    assert(again && again.etag === undefined, "refetched from scratch: " + JSON.stringify(again));
    const p = await payloadOf(w.store, victim);
    assert(p && p.domains.length === expectedCount(victim, 30000), "stored again");
    assert((zKey(victim) in w.store) === phase.packedWrites && (plainKey(victim) in w.store) === !phase.packedWrites, "in the key of this phase");
  });

  Deno.test(phase.label + ": nothing is deleted when DecompressionStream is missing or throws, not a good packed copy and not a bad one", async () => {
    const first = await freshRefresh({ packedWrites: true });
    const store = structuredClone(first.w.store);
    store[zKey(NAMES[0])] = { z: "gzip-b64", d: "bm90IGd6aXA=" };
    const want = JSON.stringify(zKeysIn(store).sort());
    const saved = globalThis.DecompressionStream;
    const broken = [undefined, class { constructor() { throw new RangeError("out of memory"); } }];
    for (const stand of broken) {
      if (stand) globalThis.DecompressionStream = stand;
      else delete globalThis.DecompressionStream;
      let w;
      try {
        const s = start(store, opt, { value: "304" });
        w = s.w;
        await settle(50);
        const res = await w.send(UPDATE);
        assert(res && res.ok, "the refresh still succeeds from the packed bundle: " + JSON.stringify(res));
      } finally {
        globalThis.DecompressionStream = saved;
      }
      assert(JSON.stringify(zKeysIn(w.store).sort()) === want, (stand ? "throws" : "missing") + ": every packed key still there: " + zKeysIn(w.store));
      assert(!w.warnings.some((t) => t.includes("did not unpack")), "nothing called bad: " + JSON.stringify(w.warnings));
      assert(w.warnings.some((t) => t.includes("cannot unpack")), "warned that it cannot unpack: " + JSON.stringify(w.warnings));
    }
    for (const n of NAMES.slice(1)) assert((await gunzipB64(store[zKey(n)].d)).domains.length === expectedCount(n, 30000), n + " still unpacks with a working DecompressionStream");
  });
}

// ---- a read of a list while a write of it runs ----

// A worker whose list storage functions the test calls directly.
async function startWithDeps(store, opts = {}) {
  let api = null;
  const s = start(store, Object.assign({ expose: (a) => { api = a; } }, opts));
  await settle(50);
  s.deps = api.listDeps();
  return s;
}

for (const phase of PHASES) {
  Deno.test(phase.label + ": a read of a list at the moment of its write removes no copy that the write needs, and one copy of the new payload is left", async () => {
    const n = NAMES[0];
    const oldP = { domains: ["old.example"], parser: U.PARSER_VERSION };
    const newP = { domains: ["new.example"], parser: U.PARSER_VERSION };
    // The old copy is under the key this phase does not write, so the write
    // has both keys in storage for a moment.
    const seed = await startWithDeps(BASE, { packedWrites: !phase.packedWrites });
    await seed.deps.setListData(n, oldP);
    const oldKey = phase.packedWrites ? plainKey(n) : zKey(n);
    const newKey = phase.packedWrites ? zKey(n) : plainKey(n);
    assert(oldKey in seed.w.store && !(newKey in seed.w.store), "the old copy is under the other key: " + Object.keys(seed.w.store));
    for (const readFirst of [false, true]) {
      const label = readFirst ? "read started first" : "read started at the payload write";
      let reader = null;
      const s = await startWithDeps(structuredClone(seed.w.store), { packedWrites: phase.packedWrites, setError: (items) => {
        if (!reader && newKey in items) reader = s.deps.getListData([n]);
        return null;
      } });
      if (readFirst) reader = s.deps.getListData([n]);
      await s.deps.setListData(n, newP);
      assert(reader, label + ": the read ran");
      const got = await reader;
      await settle(20);
      const left = Object.keys(s.w.store).filter((k) => k.startsWith("listData:"));
      assert(JSON.stringify(left) === JSON.stringify([newKey]), label + ": one copy, under the key of this phase: " + JSON.stringify(left));
      const stored = await payloadOf(s.w.store, n);
      assert(stored && stored.domains[0] === "new.example", label + ": the new payload is stored: " + JSON.stringify(stored));
      const seen = got && got[n] && got[n].domains[0];
      assert(seen === "old.example" || seen === "new.example", label + ": the read returned a whole payload: " + JSON.stringify(got));
    }
  });
}

// ---- the write order of phase 2 ----

Deno.test("phase 2: the packed copy is written before the plain copy is removed; with no room for both, the plain copy goes first and the write is tried one more time", async () => {
  const first = await freshRefresh({}, { etag: '"a"', count: 30000 });
  // Normal case: at the moment of each packed write the plain copy is still there.
  {
    const seen = [];
    const s = start(structuredClone(first.w.store), { packedWrites: true, setError: (items) => {
      for (const k of Object.keys(items)) if (k.startsWith("listData:z:")) seen.push(plainKey(k.slice("listData:z:".length)) in s.w.store);
      return null;
    } }, { etag: '"b"', count: 25000 });
    await settle(50);
    const res = await s.w.send(UPDATE);
    assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
    assert(seen.length === NAMES.length && seen.every(Boolean), "plain copy present at each packed write: " + JSON.stringify(seen));
    for (const n of NAMES) assert(zKey(n) in s.w.store && !(plainKey(n) in s.w.store), n + " one packed copy afterwards");
  }
  // No room for two copies of a list: a packed write fails for the quota
  // while the plain copy of that list is still stored.
  {
    let refused = 0;
    const s = start(structuredClone(first.w.store), { packedWrites: true, setError: (items) => {
      for (const k of Object.keys(items)) {
        if (k.startsWith("listData:z:") && plainKey(k.slice("listData:z:".length)) in s.w.store) { refused += 1; return "QUOTA_BYTES quota exceeded"; }
      }
      return null;
    } }, { etag: '"b"', count: 25000 });
    await settle(50);
    const res = await s.w.send(UPDATE);
    assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
    assert(refused === NAMES.length, "each first write was refused: " + refused);
    for (const n of NAMES) {
      assert(zKey(n) in s.w.store && !(plainKey(n) in s.w.store), n + " moved to the packed key");
      assert((await gunzipB64(s.w.store[zKey(n)].d)).domains.length === expectedCount(n, 25000), n + " holds the new download");
    }
    const st = s.w.store.listState;
    assert(Object.keys(st.lastErrors || {}).length === 0 && !st.lastError, "a repaired quota failure is no error: " + JSON.stringify([st.lastErrors, st.lastError]));
  }
});

Deno.test("phase 2: when the packed write fails for the quota two times, the plain copy is gone, nothing is restored, the list has an error and is downloaded in full the next time", async () => {
  const first = await freshRefresh({}, { etag: '"a"', count: 30000 });
  let fail = true;
  const { w, log, mode } = start(structuredClone(first.w.store), { packedWrites: true, setError: (items) => (fail && Object.keys(items).some((k) => k.startsWith("listData:z:")) ? "QUOTA_BYTES quota exceeded" : null) }, { etag: '"b"', count: 25000 });
  await settle(50);
  await w.send(UPDATE);
  const left = Object.keys(w.store).filter((k) => k.startsWith("listData:"));
  assert(left.length === 0, "this is the known cost of the quota fallback: no copy left: " + left);
  const st = w.store.listState;
  assert(Object.keys(st.lastErrors || {}).length === NAMES.length, "every list has an error: " + JSON.stringify(st.lastErrors));
  assert(st.lastError && /QUOTA_BYTES/.test(st.lastError.message), "quota error recorded for the popup");
  fail = false;
  log.length = 0;
  mode.etag = '"c"';
  const res = await w.send(UPDATE);
  assert(res && res.ok, "next refresh ok: " + JSON.stringify(res));
  assert(log.length >= NAMES.length && log.every((r) => r.etag === undefined), "full downloads, no validators of a copy that is gone: " + JSON.stringify(log.slice(0, 3)));
  for (const n of NAMES) assert(zKey(n) in w.store, n + " stored again");
});
