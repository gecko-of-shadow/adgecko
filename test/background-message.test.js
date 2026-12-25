// The background worker's message handler: only the extension's own pages (the
// popup) may drive list refresh / DNR state; content scripts and other
// extensions are ignored.
import backgroundSource from "../src/general-background.js" with { type: "text" };
import { canvas, fakeButton } from "./fixtures/fake-button.js";
function assert(c, l) { if (!c) throw new Error(l); }

const EXT = "abcdefghijklmnopabcdefghijklmnop";

function loadWorker(rec = { session: {} }) {
  rec.button = fakeButton();
  const store = {};
  const listener = () => ({ addListener() {} });
  // rec.pending counts storage answers not yet given.
  const later = (f) => {
    if (!rec.async) return f();
    rec.pending = (rec.pending || 0) + 1;
    setTimeout(() => { try { f(); } finally { rec.pending--; } }, 2);
  };
  let onMessage = null;
  const chrome = {
    runtime: {
      id: EXT, lastError: undefined,
      getURL: (p) => "chrome-extension://" + EXT + "/" + p,
      onMessage: { addListener(f) { onMessage = f; } },
      onInstalled: listener(), onStartup: listener(),
    },
    storage: {
      local: {
        get(keys, cb) { const out = {}; for (const k of [].concat(keys || [])) if (k in store) out[k] = store[k]; cb(out); },
        set(items, cb) { Object.assign(store, items); if (cb) cb(); },
        remove(_k, cb) { if (cb) cb(); },
      },
      session: {
        // rec.async: answer later, like Chrome, so overlapping reads show.
        get(k, cb) { const out = { listRefreshStarted: true }; for (const key of [].concat(k || [])) if (key in rec.session) out[key] = structuredClone(rec.session[key]); later(() => cb(out)); },
        set(o, cb) { later(() => { Object.assign(rec.session, structuredClone(o)); if (cb) cb(); }); },
      },
      onChanged: listener(),
    },
    declarativeNetRequest: {
      getDynamicRules(cb) { cb([]); },
      updateDynamicRules(_o, cb) { if (cb) cb(); },
      updateEnabledRulesets(_o, cb) { if (cb) cb(); },
    },
    action: rec.button.action,
  };
  const importScripts = (...names) => {
    for (const n of names) (0, eval)(Deno.readTextFileSync(new URL("../src/" + n, import.meta.url)));
  };
  // Offline, but the package's own files are there.
  const offline = (url) => (String(url).startsWith(chrome.runtime.getURL("icons/")) ? Promise.resolve(new Response(String(url))) : Promise.reject(new TypeError("offline")));
  new Function("chrome", "importScripts", "setTimeout", "fetch", "createImageBitmap", "OffscreenCanvas", backgroundSource)(chrome, importScripts, () => 0, offline, canvas.createImageBitmap, canvas.OffscreenCanvas);
  return onMessage;
}

async function send(onMessage, message, sender) {
  let response;
  const keepOpen = onMessage(message, sender, (r) => { response = r; });
  await new Promise((r) => setTimeout(r, 50));
  return { keepOpen, response };
}

Deno.test("background messages: the popup is answered", async () => {
  const onMessage = loadWorker();
  const r = await send(onMessage, { source: "adgecko-general", type: "applyGeneralState" }, { id: EXT, url: "chrome-extension://" + EXT + "/src/popup.html" });
  assert(r.keepOpen === true && r.response && r.response.ok, "popup answered: " + JSON.stringify(r));
});

Deno.test("background messages: content scripts and other extensions are ignored", async () => {
  const onMessage = loadWorker();
  for (const sender of [
    { id: EXT, tab: { id: 7 }, frameId: 0, url: "https://ads.example/" },
    { id: "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz", url: "chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz/x.html" },
    undefined,
  ]) {
    for (const type of ["updateLists", "applyGeneralState"]) {
      const r = await send(onMessage, { source: "adgecko-general", type }, sender);
      assert(r.keepOpen === undefined && r.response === undefined, type + " from " + JSON.stringify(sender) + " was handled");
    }
  }
});

// Design rules: a quiet magenta dot on the tab where a page guard blocked
// something. Content scripts may only report {kind} for their own tab. How the
// dot looks and how long the event lives: toolbar-icon.test.js.
Deno.test("background messages: a guard event from our content script sets that tab's dot; only the popup reads it", async () => {
  const rec = { session: {} };
  const onMessage = loadWorker(rec);
  const tabSender = { id: EXT, tab: { id: 7 }, frameId: 0, url: "https://news.example/" };
  let r = await send(onMessage, { source: "adgecko-general", type: "guardEvent", kind: "clipboard" }, tabSender);
  assert(r.keepOpen === undefined && r.response === undefined, "no answer to a content script");
  assert(rec.button.look(7) === "working+dot", "the dot: " + rec.button.look(7));
  assert(rec.session.tabSignals && rec.session.tabSignals[7].kind === "clipboard", "remembered for the popup");
  // Narrow: unknown kinds, no tab, other extensions: nothing.
  await send(onMessage, { source: "adgecko-general", type: "guardEvent", kind: "flags" }, { id: EXT, tab: { id: 8 } });
  await send(onMessage, { source: "adgecko-general", type: "guardEvent", kind: "popup" }, { id: EXT });
  await send(onMessage, { source: "adgecko-general", type: "guardEvent", kind: "popup" }, { id: "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz", tab: { id: 9 } });
  assert(!rec.button.hasOwn(8) && !rec.button.hasOwn(9), "ignored");
  // A content script cannot read or clear signals.
  r = await send(onMessage, { source: "adgecko-general", type: "tabSignal", tabId: 7 }, tabSender);
  assert(r.response === undefined && rec.button.look(7) === "working+dot", "tabSignal answered a content script");
  r = await send(onMessage, { source: "adgecko-general", type: "tabSignal", tabId: 7 }, { id: EXT, url: "chrome-extension://" + EXT + "/src/popup.html" });
  assert(r.response && r.response.ok && r.response.signal.kind === "clipboard", JSON.stringify(r));
  assert(rec.button.look(7) === "working", "the dot is gone: " + rec.button.look(7));
  // The icon's hover text says what happened, for that tab only.
  assert(/copied command/.test(rec.button.title(7)) && rec.button.title(8) === "Adgecko", rec.button.title(7) + " | " + rec.button.title(8));
  await send(onMessage, { source: "adgecko-general", type: "guardEvent", kind: "popup" }, { id: EXT, tab: { id: 11 }, frameId: 0, url: "https://news.example/" });
  assert(/blocked a pop-up/.test(rec.button.title(11)) && /allow/.test(rec.button.title(11)) && rec.button.look(11) === "working+dot", "pop-up on tab 11: " + rec.button.title(11));
});

// The popup and settings page add "Last update: <date>" themselves.
Deno.test("the list status text carries no date of its own", () => {
  const fn = backgroundSource.match(/function listStatusText[\s\S]*?\r?\n}\r?\n/);
  assert(fn, "listStatusText found");
  const listStatusText = new Function(fn[0] + "; return listStatusText;")();
  const when = new Date(0).toLocaleString();
  const text = listStatusText({ dynamicActive: true, updatedAt: 0, domainCount: 5 }, { ok: true });
  assert(text === "Lists updated (5 domains).", "got: " + text);
  assert(!listStatusText({ dynamicActive: true, updatedAt: 0, domainCount: 5, lastErrors: { a: "x" } }, { ok: true }).includes(when), "date repeated");
});

// Lists that share a host (easylist and easyprivacy, and their mirrors) give
// the same error parts; the popup shows each "host: reason" once.
Deno.test("the list status text names each failed host and reason once", () => {
  const fn = backgroundSource.match(/function listStatusText[\s\S]*?\r?\n}\r?\n/);
  const listStatusText = new Function(fn[0] + "; return listStatusText;")();
  const down = (h) => h + ": network error (Failed to fetch)";
  const text = listStatusText({ dynamicActive: false, lastErrors: {
    easylist: [down("easylist.to"), down("ublockorigin.github.io")].join("; "),
    easyprivacy: [down("easylist.to"), down("ublockorigin.github.io")].join("; "),
    adguard_base: "filters.adtidy.org: HTTP 403",
  } }, { ok: false });
  assert(text === "Using the built-in lists (refresh failed; will retry later). Problems: " + down("easylist.to") + "; " + down("ublockorigin.github.io") + "; filters.adtidy.org: HTTP 403.", "got: " + text);
});

const popupSender = { id: EXT, url: "chrome-extension://" + EXT + "/src/popup.html" };
const guard = (documentId) => ({ id: EXT, tab: { id: 7 }, frameId: 0, documentId, url: "https://news.example/" });
const ping = { source: "adgecko-general", type: "guardEvent", kind: "clipboard" };

// The browser drops a tab's own icon and title when the tab navigates, but the
// stored signal stays, so the popup used to blame the next page for the last
// page's block.
Deno.test("background messages: after the page is left the popup gets no message, and the stale one is dropped", async () => {
  const rec = { session: {} };
  const onMessage = loadWorker(rec);
  await send(onMessage, ping, guard("doc-1"));
  assert(rec.session.tabSignals[7], "remembered");
  rec.button.leave(7);
  const r = await send(onMessage, { source: "adgecko-general", type: "tabSignal", tabId: 7 }, popupSender);
  assert(r.response.ok && r.response.signal === null, "stale signal handed out: " + JSON.stringify(r.response));
  assert(!rec.session.tabSignals[7], "stale signal kept");
});

Deno.test("background messages: bursts are per page, so a block right after navigating still gets its dot", async () => {
  const rec = { session: {} };
  const onMessage = loadWorker(rec);
  const paints = () => rec.button.calls.filter(([what, tab]) => what === "icon" && tab === 7).length;
  await send(onMessage, ping, guard("doc-1"));
  assert(paints() === 1, "first block");
  await send(onMessage, ping, guard("doc-1"));
  assert(paints() === 1, "same page: still one burst");
  rec.button.leave(7);
  await send(onMessage, ping, guard("doc-2"));
  assert(paints() === 2 && rec.button.look(7) === "working+dot", "new page, same tab: dot again");
});

// Wait until check() is true, or give up after 3 s and let the asserts report.
// Windows timers fire about every 15 ms, so fixed short waits are not enough.
async function waitFor(check, ms = 3000) {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
}

// Blocks in several tabs at the same moment: each event is a read-modify-write
// of one storage.session map. Overlapping, the last write kept only its own
// tab (Chrome for Testing 155: 6 tabs, 1 to 3 events left), and the popup of
// the other tabs showed a dot with no message.
Deno.test("background messages: blocks in several tabs at once each keep their event", async () => {
  const rec = { session: {}, async: true };
  const onMessage = loadWorker(rec);
  for (let tab = 1; tab <= 6; tab++) onMessage(ping, { id: EXT, tab: { id: tab }, frameId: 0, documentId: "doc-" + tab, url: "https://news.example/" }, () => {});
  await waitFor(() => !rec.pending && Object.keys(rec.session.tabSignals || {}).length === 6);
  const kept = Object.keys(rec.session.tabSignals || {}).sort();
  assert(kept.join() === "1,2,3,4,5,6", "events kept: " + kept.join());
  // The popup of tab 3 reads its event while tab 7 blocks: both land, and the
  // event of tab 3 stays for the next opening.
  const r = {};
  onMessage({ source: "adgecko-general", type: "tabSignal", tabId: 3 }, popupSender, (answer) => { r.response = answer; });
  onMessage(ping, { id: EXT, tab: { id: 7 }, frameId: 0, documentId: "doc-7", url: "https://news.example/" }, () => {});
  await waitFor(() => !rec.pending && r.response && Object.keys(rec.session.tabSignals || {}).length === 7);
  assert(r.response && r.response.signal && r.response.signal.kind === "clipboard", "tab 3 got its event: " + JSON.stringify(r.response));
  const after = Object.keys(rec.session.tabSignals).sort().join();
  assert(after === "1,2,3,4,5,6,7", "after the popup: " + after);
});
