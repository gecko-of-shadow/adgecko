// Audit of 0.3.28, MEDIUM-05: chrome.storage.local has a 10 MB quota and the
// Chrome build has no unlimitedStorage permission. Since 0.3.29 the parsed
// lists live in a database of the extension (src/general/list-store.js), so
// storage.local keeps only small keys. test/final-storage-budget.test.js runs
// the REAL lists but needs the packer's cache, which CI does not have; this
// test runs in CI with synthetic lists of about the real size (more than the
// quota when parsed) and Chrome's quota enforced in the worker model.
// LIST_DATA_PACKED_WRITES (gzip in storage.local) stays off: with the lists
// in the database there is little left to compress.
// Also here: a failed write of the generalEnabled / generalAllowedOrigins
// mirrors (a full storage.local) no longer holds back the rule update.
// UNVERIFIED in a real Chrome.
import "../src/general/never-block-captcha.js";
import "../src/settings/features.js";
import { loadWorker, settle } from "./fixtures/fake-chrome-worker.js";
import { fakeIndexedDB } from "./fixtures/fake-firefox.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import backgroundSource from "../src/general-background.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const QUOTA = 10485760;
const UPDATE = { source: "adgecko-general", type: "updateLists" };

// About the size of the real lists: 9 lists, 300,000 host rules together and
// some hide rules. Parsed, the host rules alone take more than the quota.
const OWN_URL = U.SOURCES.find((s) => s.own).url;
// The live exceptions file holds no blocks: a valid one with no line.
const EXCEPTIONS_URL = U.SOURCES.find((s) => s.exceptions).url;
const NO_EXCEPTIONS = "! Expires: 4 days\n";
const PER_LIST = 34000;
const OWN_LIST = 2000;
const tagOf = (url) => new URL(url).pathname.replace(/[^a-z0-9]/gi, "").slice(-10);
const body = (tag, n = PER_LIST) => "! Expires: 4 days\n" +
  Array.from({ length: n }, (_, i) => `||trk-${tag}-${i}.ads-network-example.com^`).join("\n") + "\n" +
  Array.from({ length: 400 }, (_, i) => `##.promo-${tag}-${i}`).join("\n");
function listFetch() {
  return async (url) => {
    if (url.startsWith("chrome-extension://") && url.endsWith("/src/rules/threat-network.json")) {
      return new Response(Deno.readTextFileSync(new URL("../src/rules/threat-network.json", import.meta.url)));
    }
    return new Response(url === EXCEPTIONS_URL ? NO_EXCEPTIONS : body(tagOf(url), url === OWN_URL ? OWN_LIST : PER_LIST), { headers: { ETag: '"e"' } });
  };
}

Deno.test({
  name: "storage quota: a refresh of lists larger than the quota keeps storage.local small, with no quota error (MEDIUM-05)",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const db = {};
    const w = loadWorker({ store: { generalEnabled: true, generalAllowedOrigins: [] }, indexedDB: fakeIndexedDB(db), listFetch: listFetch(), captureWarnings: true, quotaBytes: QUOTA });
    await settle(50);
    const res = await w.send(UPDATE);
    assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
    await settle(300);
    let parsed = 0;
    for (const s of U.SOURCES) {
      const v = db.stores && db.stores.kv ? db.stores.kv.get("listData:" + s.name) : null;
      assert(v && Array.isArray(v.domains) && v.domains.length >= (s.exceptions ? 0 : s.own ? OWN_LIST : PER_LIST), "in the database: " + s.name);
      parsed += JSON.stringify(v).length;
    }
    assert(parsed > QUOTA, "the parsed lists are larger than the quota: " + parsed);
    const st = w.store.listState || {};
    assert(!st.lastError, "no storage error: " + JSON.stringify(st.lastError));
    assert(!w.warnings.some((x) => /QUOTA_BYTES|storage write failed/.test(x)), "no write warning: " + w.warnings.join(" | "));
    assert(w.peakBytes < 3_000_000, "storage.local peak: " + w.peakBytes + " bytes");
    console.log("storage quota: parsed lists " + parsed + " bytes in the database, storage.local peak " + w.peakBytes + " bytes");
  },
});

Deno.test({
  name: "storage quota: without a database the same refresh fails loudly: the error is logged and shown, never dropped (MEDIUM-05)",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const w = loadWorker({ store: { generalEnabled: true, generalAllowedOrigins: [] }, listFetch: listFetch(), captureWarnings: true, quotaBytes: QUOTA });
    await settle(50);
    await w.send(UPDATE);
    await settle(300);
    assert(w.warnings.some((x) => /storage write failed: QUOTA_BYTES/.test(x)), "a warning in the worker's console: " + w.warnings.slice(0, 3).join(" | "));
    const st = w.store.listState || {};
    assert(st.lastError && /QUOTA_BYTES/.test(st.lastError.message), "the error is kept for the popup: " + JSON.stringify(st.lastError));
    assert(w.peakBytes <= QUOTA, "the model never went over the quota");
  },
});

Deno.test("storage quota: packed (gzip) list writes stay off in this release", () => {
  assert(/\nconst LIST_DATA_PACKED_WRITES = false;\n/.test(backgroundSource), "LIST_DATA_PACKED_WRITES must stay false");
});

// The mirrors are the change signal for the rule update. When their write
// fails, the worker updates the rules itself, from `settings`.
const set = (w, patch) => new Promise((r) => w.chrome.storage.local.set(patch, r));
async function until(cond, ms = 8000) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await settle(25);
  return cond();
}
const MIRRORS = ["generalEnabled", "generalAllowedOrigins", "feedPaused"];

Deno.test({
  name: "storage quota: a failed mirror write still turns the lists off and adds the site allow (MEDIUM-05)",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    let full = false;
    const w = loadWorker({
      store: { settings: { v: 1, enabled: true, features: {} } },
      captureWarnings: true,
      setError: (items) => (full && Object.keys(items).some((k) => MIRRORS.includes(k)) ? "QUOTA_BYTES quota exceeded" : null),
    });
    await settle(250);
    assert(await until(() => w.dnr.staticOn === true && w.store.generalEnabled === true), "precondition: lists on");
    full = true;
    await set(w, { settings: { v: 1, enabled: true, features: { network: false } } });
    assert(await until(() => w.dnr.staticOn === false), "the lists go off although the mirror write failed");
    assert(w.store.generalEnabled === true, "the mirror is stale (the write failed)");
    assert(w.warnings.some((x) => /mirror sync failed/.test(x)), "the failure is logged: " + w.warnings.join(" | "));
    await set(w, { settings: { v: 1, enabled: true, features: {} }, siteOverrides: { "news.example": { enabled: false } } });
    const allows = () => w.dnr.dynamic.filter((r) => r.priority === 10000).map((r) => r.condition.initiatorDomains[0]);
    assert(await until(() => w.dnr.staticOn === true && allows().includes("news.example")), "lists back on and the site allow in place: " + allows());
  },
});

Deno.test({
  name: "storage quota: the threat feed's pause follows settings, not a stale feedPaused mirror (MEDIUM-05)",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    let api = null;
    const w = loadWorker({ store: { settings: { v: 1, enabled: true, features: { threatFeed: false } }, feedPaused: false }, expose: (x) => { api = x; } });
    await settle(250);
    assert(api && api.feedDeps, "worker deps exposed");
    w.store.feedPaused = false; // stale: as after a failed mirror write
    assert(await api.feedDeps().getPaused() === true, "feed off in settings: paused");
    w.store.settings = { v: 1, enabled: true, features: { threatFeed: true } };
    w.store.feedPaused = true; // stale the other way
    assert(await api.feedDeps().getPaused() === false, "feed on in settings: not paused");
    delete w.store.settings;
    w.store.feedPaused = true;
    assert(await api.feedDeps().getPaused() === true, "no settings yet: the old key decides");
  },
});
