// The parsed filter lists in a database of the extension (IndexedDB) in place
// of chrome.storage.local (src/general/list-store.js, used by the worker of
// the Chrome build since 0.3.29; the Firefox build has had its own store
// since 0.3.25). The questions: do the megabytes stay out of storage.local,
// does a profile of an older version keep its lists (the one-time move), and
// does a worker without a usable database go on as before.
// UNVERIFIED in a real Chrome; scripts/chrome-storage-probe.mjs measures it
// in Chromium.
import "../src/general/never-block-captcha.js";
import "../src/general/list-store.js";
import { loadWorker, settle } from "./fixtures/fake-chrome-worker.js";
import { fakeIndexedDB } from "./fixtures/fake-firefox.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };

function assert(c, l) { if (!c) throw new Error(l); }
const S = globalThis.GeneralListStore;
const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const NAMES = U.SOURCES.map((s) => s.name);
const OWN_URL = U.SOURCES.find((s) => s.own).url;
// The live exceptions file holds no blocks: a valid one with no line.
const EXCEPTIONS_URL = U.SOURCES.find((s) => s.exceptions).url;
const NO_EXCEPTIONS = "! Expires: 4 days\n";
const UPDATE = { source: "adgecko-general", type: "updateLists" };
const APPLY = { source: "adgecko-general", type: "applyGeneralState" };
const BASE = { generalEnabled: true, generalAllowedOrigins: [] };
const listBody = (tag, count) => "! Expires: 4 days\n" + Array.from({ length: count }, (_, i) => `||${tag}${i}.example.com^`).join("\n");
const tagOf = (url) => new URL(url).pathname.replace(/[^a-z0-9]/gi, "").slice(-12);
function listFetch(log) {
  return async (url) => {
    if (url.startsWith("chrome-extension://") && url.endsWith("/src/rules/threat-network.json")) {
      return new Response(Deno.readTextFileSync(new URL("../src/rules/threat-network.json", import.meta.url)));
    }
    log.push(url);
    return new Response(url === EXCEPTIONS_URL ? NO_EXCEPTIONS : listBody(tagOf(url), url === OWN_URL ? 2000 : 30000), { headers: { ETag: '"e"' } });
  };
}
const listKeysIn = (store) => Object.keys(store).filter((k) => k.startsWith("listData:"));
const inDb = (db, name) => (db.stores && db.stores.kv ? db.stores.kv.get("listData:" + name) : undefined);

// The old storage of a profile, as the store's env.
function oldStorage(data) {
  const calls = { get: [], remove: [] };
  return {
    data, calls,
    env: {
      oldNames: () => ["a", "b", "c"],
      oldBytes: async (keys) => keys.reduce((n, k) => n + (k in data ? JSON.stringify(data[k]).length : 0), 0),
      oldGet: async (keys) => { calls.get.push(keys); const out = {}; for (const k of keys) if (k in data) out[k] = structuredClone(data[k]); return out; },
      oldRemove: async (keys) => { calls.remove.push(keys); for (const k of keys) delete data[k]; },
    },
  };
}

Deno.test("list store: set, get, present and remove work on the database; names without a payload are left out", async () => {
  const db = {};
  const old = oldStorage({});
  const st = S.create(Object.assign({ indexedDB: fakeIndexedDB(db) }, old.env));
  assert((await st.usable()) === true, "usable");
  await st.set("a", { domains: ["x.example"] });
  await st.set("b", { domains: ["y.example"], cosmetic: { g: [] } });
  const got = await st.get(["a", "b", "c"]);
  assert(got.a.domains[0] === "x.example" && got.b.cosmetic && !("c" in got), JSON.stringify(got));
  assert((await st.present(["c", "b", "a"])).join() === "b,a", "present, in the asked order");
  await st.remove(["a"]);
  assert((await st.present(["a", "b"])).join() === "b" && !("a" in (await st.get(["a"]))), "removed");
  assert(old.calls.get.length === 0 && old.calls.remove.length === 0, "an empty old storage is not read or written");
});

Deno.test("list store: the lists of an older version move to the database one list at a time, and the old keys go", async () => {
  const db = {};
  const old = oldStorage({ "listData:a": { domains: ["old-a.example"] }, "listData:b": { domains: ["old-b.example"] }, "listData:z:c": { z: "gzip-b64", d: "xx" }, listState: { schema: 2 }, settings: { v: 2 } });
  const st = S.create(Object.assign({ indexedDB: fakeIndexedDB(db) }, old.env));
  const got = await st.get(["a", "b", "c"]);
  assert(got.a.domains[0] === "old-a.example" && got.b.domains[0] === "old-b.example" && !("c" in got), "the first read has the moved lists: " + JSON.stringify(got));
  assert(Object.keys(old.data).sort().join() === "listState,settings", "only the list keys left storage.local: " + Object.keys(old.data).join());
  assert(old.calls.get.every((k) => k.length === 1), "one list is read at a time");
  assert(st.status().moved === 2 && !st.status().error, JSON.stringify(st.status()));
  // A second start finds nothing to move.
  const again = oldStorage(old.data);
  const st2 = S.create(Object.assign({ indexedDB: fakeIndexedDB(db) }, again.env));
  assert((await st2.get(["a"])).a.domains[0] === "old-a.example" && again.calls.get.length === 0, "the next start reads the database only");
});

Deno.test("list store: a copy left in storage.local by a build without the store wins over the database copy", async () => {
  const db = {};
  const first = S.create(Object.assign({ indexedDB: fakeIndexedDB(db) }, oldStorage({}).env));
  await first.set("a", { domains: ["from-the-database.example"] });
  const old = oldStorage({ "listData:a": { domains: ["newer.example"] } });
  const st = S.create(Object.assign({ indexedDB: fakeIndexedDB(db) }, old.env));
  assert((await st.get(["a"])).a.domains[0] === "newer.example" && !("listData:a" in old.data), "the storage.local copy is the newer one");
});

Deno.test("list store: a move that fails keeps what it did not reach, says so, and the next start goes on", async () => {
  const db = {};
  const old = oldStorage({ "listData:a": { domains: ["a.example"] }, "listData:b": { domains: ["b.example"] } });
  let fail = true;
  const remove = old.env.oldRemove;
  old.env.oldRemove = async (keys) => { if (fail && keys[0] === "listData:b") throw new Error("storage is busy"); return remove(keys); };
  const warned = [];
  const st = S.create(Object.assign({ indexedDB: fakeIndexedDB(db), warn: (t) => warned.push(t) }, old.env));
  assert((await st.usable()) === true && /move: storage is busy/.test(st.status().error || ""), "usable, with the error: " + JSON.stringify(st.status()));
  assert(warned.length === 1 && "listData:b" in old.data && !("listData:a" in old.data), "b stays in storage.local");
  fail = false;
  const st2 = S.create(Object.assign({ indexedDB: fakeIndexedDB(db) }, old.env));
  assert((await st2.get(["a", "b"])).b.domains[0] === "b.example" && !("listData:b" in old.data), "moved at the next start");
});

Deno.test("list store: no database, or one that does not open -> not usable, and the old storage is not touched", async () => {
  for (const idb of [undefined, fakeIndexedDB({ failOpen: true })]) {
    const old = oldStorage({ "listData:a": { domains: ["a.example"] } });
    const st = S.create(Object.assign({ indexedDB: idb }, old.env));
    assert((await st.usable()) === false && st.status().error, "not usable: " + JSON.stringify(st.status()));
    assert("listData:a" in old.data && old.calls.remove.length === 0, "storage.local keeps its lists");
  }
});

Deno.test("worker with a database: a refresh keeps every parsed list in the database and none in storage.local", async () => {
  const db = {};
  const log = [];
  const w = loadWorker({ store: BASE, indexedDB: fakeIndexedDB(db), listFetch: listFetch(log), captureWarnings: true });
  const store = w.store;
  await settle(50);
  const res = await w.send(UPDATE);
  assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
  assert(listKeysIn(store).length === 0, "no list key in storage.local: " + listKeysIn(store).join());
  for (const n of NAMES) assert(inDb(db, n) && Array.isArray(inDb(db, n).domains) && (n === "adgecko_allow" || inDb(db, n).domains.length > 1000), "in the database: " + n);
  const state = store.listState;
  assert(state && state.dynamicActive === true && Object.keys(state.lists).length === NAMES.length, "the small state stays in storage.local");
  const bytes = JSON.stringify(store).length;
  assert(bytes < 2_000_000, "storage.local stays small: " + bytes + " bytes");
  // The next start of the worker applies the stored lists: no download, no warning.
  const log2 = [];
  const w2 = loadWorker({ store: w.store, indexedDB: fakeIndexedDB(db), listFetch: listFetch(log2), captureWarnings: true });
  await settle(50);
  const res2 = await w2.send(APPLY);
  await settle(200);
  assert(res2 && res2.ok && log2.length === 0 && w2.warnings.length === 0, "applied from the database: " + log2.length + " downloads, " + w2.warnings.join(" | "));
  assert(listKeysIn(w2.store).length === 0, "still nothing in storage.local");
});

Deno.test("worker with a database: the lists an older version kept in storage.local move over, and no list is downloaded for it", async () => {
  // An older version (no database) refreshes: the lists are in storage.local.
  const w0 = loadWorker({ store: BASE, listFetch: listFetch([]), captureWarnings: true });
  await settle(50);
  assert((await w0.send(UPDATE)).ok, "the older version's refresh");
  assert(listKeysIn(w0.store).length === NAMES.length, "its lists are in storage.local: " + listKeysIn(w0.store).length);
  const sample = structuredClone(w0.store["listData:" + NAMES[0]]);
  // The new version starts on that profile.
  const db = {};
  const log = [];
  const w = loadWorker({ store: w0.store, indexedDB: fakeIndexedDB(db), listFetch: listFetch(log), captureWarnings: true });
  const store = w.store;
  await settle(50);
  const res = await w.send(APPLY);
  assert(res && res.ok, "applied: " + JSON.stringify(res));
  for (let i = 0; i < 100 && listKeysIn(store).length; i++) await settle(50);
  assert(listKeysIn(store).length === 0, "storage.local has no list key left: " + listKeysIn(store).join());
  assert(JSON.stringify(inDb(db, NAMES[0])) === JSON.stringify(sample), "the moved list is the stored one");
  assert(log.length === 0, "nothing was downloaded: " + log.length);
  assert(w.warnings.length === 0, "no warning: " + w.warnings.join(" | "));
});

// Found with scripts/chrome-storage-probe.mjs in Chromium: an updated worker
// that got no message and whose refresh found every list unchanged never
// asked for a list, so the old lists stayed in storage.local.
Deno.test("worker with a database: the move runs at the start of the worker, with no message and no refresh", async () => {
  const w0 = loadWorker({ store: BASE, listFetch: listFetch([]), captureWarnings: true });
  await settle(50);
  assert((await w0.send(UPDATE)).ok, "the older version's refresh");
  assert(listKeysIn(w0.store).length === NAMES.length, "its lists are in storage.local");
  const db = {};
  const log = [];
  const w = loadWorker({ store: w0.store, indexedDB: fakeIndexedDB(db), listFetch: listFetch(log), captureWarnings: true });
  for (let i = 0; i < 60 && listKeysIn(w.store).length; i++) await settle(50);
  assert(listKeysIn(w.store).length === 0, "storage.local has no list key left: " + listKeysIn(w.store).length);
  assert(inDb(db, NAMES[0]) !== undefined, "the list is in the database");
  assert(log.length === 0, "nothing was downloaded: " + log.length);
});

Deno.test("worker whose database does not open: the lists stay in storage.local, as before", async () => {
  const w = loadWorker({ store: BASE, indexedDB: fakeIndexedDB({ failOpen: true }), listFetch: listFetch([]), captureWarnings: true });
  const store = w.store;
  await settle(50);
  const res = await w.send(UPDATE);
  assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
  assert(listKeysIn(store).length === NAMES.length, "lists in storage.local: " + listKeysIn(store).length);
});

Deno.test("list store: the worker loads the file, the package has it, and it has no chrome call of its own", () => {
  const worker = Deno.readTextFileSync(new URL("../src/general-background.js", import.meta.url));
  const m = /importScripts\(([\s\S]*?)\);/.exec(worker);
  assert(m && m[1].includes('"general/list-store.js"'), "in the worker's importScripts call");
  const src = Deno.readTextFileSync(new URL("../src/general/list-store.js", import.meta.url));
  const code = src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert(!/\bchrome\.|\bbrowser\./.test(code), "no chrome.* in the store");
  assert(!(manifest.permissions || []).includes("unlimitedStorage"), "no new permission for it");
});
