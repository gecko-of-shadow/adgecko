// The Firefox build of src/cosmetic.js reads the hide rules of a page from
// the background page by a message (firefoxGet). When that message fails, the
// page must still get the bundled generic sheet: an outside review of 0.3.27
// found that it got no hide rule at all then.
// The second part: a child frame tells its parent of a wall text
// (reportFrameWall) only while the wall remover is on for the top site, so a
// page cannot learn of the extension from that message while it is switched
// off or the site is allowed. UNVERIFIED in a real browser.
import "../src/settings/features.js";
import "../src/general/cosmetic-parse.js";
import source from "../src/cosmetic.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const P = globalThis.GeneralCosmeticParse;
const BUNDLED = ".bundled-ad{display:none!important}";
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// answer: what the background page says to the "cos" message (undefined with
// lastError set = no answer at all).
async function firefoxPage(answer) {
  const local = { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {}, cosMeta: { source: "refresh" } };
  let lastError;
  const chrome = {
    runtime: {
      getURL: (p) => "moz-extension://0f0e0d0c-0b0a-4908-8706-050403020100/" + p,
      get lastError() { return lastError; },
      sendMessage(msg, cb) {
        setTimeout(() => {
          if (msg.type === "cosmeticCss") return cb({ css: BUNDLED });
          if (msg.type === "cos") {
            if (answer === "throw") return undefined;
            lastError = answer === undefined ? { message: "Could not establish connection. Receiving end does not exist." } : undefined;
            try { cb(typeof answer === "function" ? answer(msg) : answer); } finally { lastError = undefined; }
          }
          return undefined;
        }, 1);
      },
    },
    storage: { local: { get(keys, cb) { const out = {}; for (const k of keys) if (k in local) out[k] = local[k]; setTimeout(() => cb(out), 1); } } },
  };
  if (answer === "throw") chrome.runtime.sendMessage = (msg, cb) => { if (msg.type === "cos") throw new Error("Extension context invalidated."); setTimeout(() => cb({ css: BUNDLED }), 1); };
  const install = new Function("chrome", `${source}\nreturn installCosmeticHide;`)(chrome);
  const writes = [];
  let el = null;
  const prevDoc = globalThis.document;
  globalThis.document = {
    documentElement: { appendChild(n) { el = n; n.isConnected = true; } },
    createElement() { return { id: "", isConnected: false, set textContent(t) { writes.push(t); }, remove() { this.isConnected = false; el = null; } }; },
    getElementById() { return el; },
  };
  try {
    const api = { hostname: "news.example", href: "https://news.example/", isTop: true, parse: P };
    install(api);
    const applied = await api.applyState(await api.readStorage());
    return { applied, css: writes[writes.length - 1] || "" };
  } finally {
    globalThis.document = prevDoc;
  }
}

Deno.test("cosmetic, Firefox build: the background page answers -> the stored hide rules of the page are used", async () => {
  const r = await firefoxPage((msg) => ({ ok: true, items: Object.fromEntries(msg.keys.filter((k) => k === "cosG").map((k) => [k, ".stored-ad"])) }));
  assert(r.applied && r.css.includes(".stored-ad") && !r.css.includes(".bundled-ad"), "stored rules: " + r.css);
});

for (const [name, answer] of [["says it failed", { ok: false }], ["gives no answer", undefined], ["gives an answer without rules", { ok: true }], ["cannot be reached (the call throws)", "throw"]]) {
  Deno.test("cosmetic, Firefox build: the background page " + name + " -> the bundled generic sheet is used, not an empty one", async () => {
    const r = await firefoxPage(answer);
    assert(r.applied && r.css === BUNDLED, "bundled sheet: " + JSON.stringify(r));
  });
}

// ---- reportFrameWall ---------------------------------------------------------

const WALL_SOURCE = source.slice(source.indexOf("function installAdblockWalls("));
const WALL_TEXT = "Please disable your ad blocker to continue reading this site.";

// A direct child frame whose whole text is a wall text. Returns the messages
// its parent got.
async function childFrame(local, opts = {}) {
  const posted = [];
  const parent = { postMessage: (data, target) => posted.push({ data, target }) };
  const window = { top: parent, parent, getComputedStyle: () => ({}) };
  const text = { nodeType: 3, nodeValue: WALL_TEXT, nextSibling: null };
  const body = { nodeType: 1, localName: "body", firstChild: text, shadowRoot: null };
  const document = { body, documentElement: {}, readyState: "complete", addEventListener() {} };
  const location = { hostname: "frame.cdn.example", ancestorOrigins: "ancestors" in opts ? opts.ancestors : ["https://www.news.example"] };
  const chrome = {
    runtime: { lastError: undefined },
    storage: {
      local: { get(keys, cb) { const out = {}; for (const k of keys) if (k in local) out[k] = local[k]; setTimeout(() => cb(out), 1); } },
      onChanged: { addListener() {} },
    },
  };
  const timers = [];
  const setTimeoutFake = (fn) => { timers.push(fn); return timers.length; };
  new Function("window", "document", "location", "chrome", "setTimeout", WALL_SOURCE)(window, document, location, chrome, setTimeoutFake);
  await tick(20);
  // The later looks of the frame (it looks a few times).
  for (let i = 0; i < 10 && timers.length; i++) { timers.shift()(); await tick(5); }
  return { posted, timersLeft: timers.length };
}

Deno.test("frame wall: with the wall remover on for the top site, the frame tells its parent once", async () => {
  const r = await childFrame({ settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} });
  assert(r.posted.length === 1 && r.posted[0].data["gk-w1"] === 1, "one message: " + JSON.stringify(r.posted));
  const fresh = await childFrame({});
  assert(fresh.posted.length === 1, "a new install (no settings stored yet) has the feature on: " + fresh.posted.length);
});

for (const [name, local, opts] of [
  ["the master switch is off", { settings: { v: 2, enabled: false, features: {} }, siteOverrides: {} }],
  ["the wall remover is switched off", { settings: { v: 2, enabled: true, features: { adblockWalls: false } }, siteOverrides: {} }],
  ["the top site is allowed (Allow this site)", { settings: { v: 2, enabled: true, features: {} }, siteOverrides: { "news.example": { enabled: false } } }],
  ["the wall remover is off for the top site", { settings: { v: 2, enabled: true, features: {} }, siteOverrides: { "news.example": { features: { adblockWalls: false } } } }],
  ["the top site is not known", { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} }, { ancestors: [] }],
]) {
  Deno.test("frame wall: no message to the page while " + name, async () => {
    const r = await childFrame(local, opts);
    assert(r.posted.length === 0, "messages: " + JSON.stringify(r.posted));
    assert(r.timersLeft === 0, "and no timer keeps running");
  });
}
