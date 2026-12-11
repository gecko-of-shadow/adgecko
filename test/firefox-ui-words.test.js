// The popup and the settings page are the same files in both builds
// (docs/firefox.md, section 1). In the Firefox build they must not send the
// user to chrome://extensions or speak of Chrome's blocked page: there the
// add-ons page is about:addons. In the Chrome build the words stay as they are
// (other tests read them there).
import "../src/settings/features.js";
import "../src/threat/psl.js";
import "../src/threat/compile.js";
import popupSource from "../src/popup.js" with { type: "text" };
import popupHtml from "../src/popup.html" with { type: "text" };
import settingsSource from "../src/settings.js" with { type: "text" };
import settingsHtml from "../src/settings.html" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };

function assert(condition, label) {
  if (!condition) throw new Error(label || "assert failed");
}

// An element that takes any property and any call (the pages only need
// textContent of the elements this test reads).
function fakeElement(text = "") {
  const base = {
    textContent: text,
    value: "",
    hidden: false,
    disabled: false,
    checked: false,
    dataset: {},
    style: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  };
  return new Proxy(base, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "then") return undefined;
      return () => fakeElement();
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function fakeChrome(base) {
  const silent = () => {}; // answers that never come: the pages wait, the test reads the first words
  return {
    runtime: {
      lastError: undefined,
      getURL: (p) => base + p,
      getManifest: () => manifest,
      sendMessage: silent,
      openOptionsPage: silent,
      onMessage: { addListener: silent },
    },
    storage: {
      local: { get: silent, set: silent, remove: silent },
      onChanged: { addListener: silent },
    },
    tabs: { query: silent, create: silent, reload: silent, sendMessage: silent },
  };
}

function popupButtonText(base) {
  const els = new Map();
  const document = {
    getElementById(id) {
      if (!els.has(id)) {
        const m = new RegExp('id="' + id + '"[^>]*>([^<]*)<').exec(popupHtml);
        els.set(id, fakeElement(m ? m[1] : ""));
      }
      return els.get(id);
    },
    querySelector: () => fakeElement(),
    querySelectorAll: () => [],
    addEventListener() {},
    documentElement: fakeElement(),
    body: fakeElement(),
  };
  new Function("document", "chrome", popupSource)(document, fakeChrome(base));
  return document.getElementById("open-allow-domain").textContent;
}

function settingsNotes(base) {
  const notes = [...settingsHtml.matchAll(/<p class="note">([^<]*)<\/p>/g)].map((m) => fakeElement(m[1]));
  const document = {
    getElementById: () => fakeElement(),
    querySelector: () => fakeElement(),
    querySelectorAll: (sel) => (sel === "p.note" ? notes : []),
    createElement: () => fakeElement(),
    addEventListener() {},
    documentElement: fakeElement(),
    body: fakeElement(),
  };
  new Function("document", "chrome", settingsSource)(document, fakeChrome(base));
  return notes.map((n) => n.textContent).join("\n");
}

Deno.test("Firefox build: the popup's way out of a blocked page names Firefox, not Chrome", () => {
  assert(popupButtonText("chrome-extension://abc/").startsWith("Chrome says the page is blocked?"), "Chrome keeps its words");
  const fx = popupButtonText("moz-extension://abc/");
  assert(!/chrome/i.test(fx) && fx.includes("Firefox"), "Firefox words: " + fx);
});

Deno.test("Firefox build: the popup's last step names about:addons", () => {
  assert(popupSource.includes('IN_FIREFOX ? "about:addons" : "chrome://extensions"'), "the add-ons page follows the build");
  assert(/NOTE_LISTS_NO = "[^"]*turn it off in \{addons\} and reload/.test(popupSource) && popupSource.includes('.replace("{addons}", ADDONS_PAGE)'), "the verdict uses it");
});

Deno.test("Firefox build: the settings notes name about:addons and Firefox", () => {
  const chromeText = settingsNotes("chrome-extension://abc/");
  assert(chromeText.includes("chrome://extensions") && chromeText.includes("when Chrome shows a blocked page"), "Chrome keeps its words");
  const fx = settingsNotes("moz-extension://abc/");
  assert(!fx.includes("chrome://") && !/\bChrome\b/.test(fx), "no Chrome words left in Firefox:\n" + fx);
  assert(fx.includes("about:addons") && fx.includes("when Firefox shows a blocked or error page"), "Firefox words:\n" + fx);
});
