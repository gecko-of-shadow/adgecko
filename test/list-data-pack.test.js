// M2 (research 2026-12-06): list payloads are stored gzip-compressed under
// listData:z:<name>. These tests run the worker model and assert what lands in
// chrome.storage.local and what a refresh does with it: packed writes, legacy
// plain payloads still used, a payload that does not unpack is dropped and
// refetched, plain storage when CompressionStream is missing, and no
// listData:<name> left for an older build to misread after a rollback.
import "../src/general/never-block-captcha.js";
import { loadWorker, settle } from "./fixtures/fake-chrome-worker.js";
import updateSource from "../src/general/update.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const NAMES = U.SOURCES.map((s) => s.name);
const UPDATE = { source: "adgecko-general", type: "updateLists" };

const listBody = (tag) => "! Expires: 4 days\n" + Array.from({ length: 30000 }, (_, i) => `||${tag}${i}.example.com^`).join("\n");
const tagOf = (url) => new URL(url).pathname.replace(/[^a-z0-9]/gi, "").slice(-12);
// mode "200": full list with an ETag; mode "304": Not Modified when the
// request carries the ETag. Every list request is logged with its headers.
function listFetch(log, mode) {
  return async (url, init) => {
    if (url.startsWith("chrome-extension://") && url.endsWith("/src/rules/threat-network.json")) {
      return new Response(Deno.readTextFileSync(new URL("../src/rules/threat-network.json", import.meta.url)));
    }
    const headers = (init && init.headers) || {};
    log.push({ url, etag: headers["If-None-Match"] });
    if (mode.value === "304" && headers["If-None-Match"] === '"e"') return new Response(null, { status: 304 });
    return new Response(listBody(tagOf(url)), { headers: { ETag: '"e"' } });
  };
}
async function gunzipB64(d) {
  const bin = Uint8Array.from(atob(d), (c) => c.charCodeAt(0));
  const out = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return JSON.parse(out);
}
const zKey = (n) => "listData:z:" + n;
const plainKey = (n) => "listData:" + n;

async function freshRefresh(extra = {}) {
  const log = [];
  const mode = { value: "200" };
  const w = loadWorker(Object.assign({ store: { generalEnabled: true, generalAllowedOrigins: [] }, listFetch: listFetch(log, mode), captureWarnings: true }, extra));
  await settle(50);
  const res = await w.send(UPDATE);
  return { w, log, mode, res };
}

Deno.test("M2: a refresh stores every list packed under listData:z:<name>, smaller than plain JSON, and nothing under listData:<name>", async () => {
  const { w, res } = await freshRefresh();
  assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
  for (const n of NAMES) {
    const z = w.store[zKey(n)];
    assert(z && z.z === "gzip-b64" && typeof z.d === "string", n + " packed: " + JSON.stringify(z && Object.keys(z)));
    assert(!(plainKey(n) in w.store), n + " has no plain copy (an older build would misread nothing)");
    const p = await gunzipB64(z.d);
    assert(Array.isArray(p.domains) && p.domains.length === 30000 && p.parser === U.PARSER_VERSION, n + " unpacks to the parsed payload");
    assert(z.d.length * 3 < JSON.stringify(p).length, n + " at least 3x smaller: " + z.d.length + " vs " + JSON.stringify(p).length);
  }
  assert(w.store.listState.dynamicActive === true && w.dnr.dynamic.length > 0, "list rules installed");
});

Deno.test("M2: plain payloads written by an older build are used as they are (304 keeps them), and a 200 replaces them with a packed copy", async () => {
  const first = await freshRefresh();
  // A list missing from storage is rebuilt from the packed bundle instead
  // (far more domains), so the domain count tells which data was used.
  const domains = first.res.result.domains;
  assert(domains > 0, "first refresh counted domains");
  const store = structuredClone(first.w.store);
  for (const n of NAMES) {
    store[plainKey(n)] = await gunzipB64(store[zKey(n)].d);
    delete store[zKey(n)];
  }
  const log = [];
  const mode = { value: "304" };
  const w = loadWorker({ store, listFetch: listFetch(log, mode), captureWarnings: true });
  await settle(50);
  const res = await w.send(UPDATE);
  assert(res && res.ok && res.result.domains === domains, "rebuilt from the plain payloads: " + JSON.stringify(res) + " vs " + domains);
  assert(log.length >= NAMES.length && log.every((r) => r.etag === '"e"'), "conditional requests only: " + JSON.stringify(log.slice(0, 3)));
  for (const n of NAMES) assert(plainKey(n) in w.store && !(zKey(n) in w.store), n + " left plain after 304");
  assert(!w.warnings.some((t) => /did not unpack/.test(t)), "no unpack warning");
  mode.value = "200";
  const res2 = await w.send(UPDATE);
  assert(res2 && res2.ok && res2.result.domains === domains, "second refresh ok: " + JSON.stringify(res2));
  for (const n of NAMES) assert(zKey(n) in w.store && !(plainKey(n) in w.store), n + " rewritten packed, plain copy gone");
});

Deno.test("M2: a packed payload that does not unpack is removed with a warning and downloaded again without validators on the next refresh", async () => {
  const first = await freshRefresh();
  const store = structuredClone(first.w.store);
  const victim = NAMES[0];
  store[zKey(victim)] = { z: "gzip-b64", d: "bm90IGd6aXA=" }; // base64 of "not gzip"
  const log = [];
  const mode = { value: "304" };
  const w = loadWorker({ store, listFetch: listFetch(log, mode), captureWarnings: true });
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
  const z = w.store[zKey(victim)];
  assert(z && (await gunzipB64(z.d)).domains.length === 30000, "stored packed again");
});

Deno.test("M2: without CompressionStream the worker stores plain listData:<name> payloads and reads them back", async () => {
  const saved = globalThis.CompressionStream;
  delete globalThis.CompressionStream;
  try {
    const { w, res } = await freshRefresh();
    assert(res && res.ok, "refresh ok: " + JSON.stringify(res));
    for (const n of NAMES) {
      const p = w.store[plainKey(n)];
      assert(p && Array.isArray(p.domains) && p.domains.length === 30000, n + " stored plain");
      assert(!(zKey(n) in w.store), n + " no packed copy");
    }
  } finally {
    globalThis.CompressionStream = saved;
  }
});

Deno.test("M2: a packed refresh needs less than half the storage of a plain one (quota headroom on a fresh install)", async () => {
  const packed = await freshRefresh();
  const saved = globalThis.CompressionStream;
  delete globalThis.CompressionStream;
  let plain;
  try {
    plain = await freshRefresh();
  } finally {
    globalThis.CompressionStream = saved;
  }
  assert(packed.w.peakBytes * 2 < plain.w.peakBytes, "peak " + packed.w.peakBytes + " vs plain " + plain.w.peakBytes);
});
