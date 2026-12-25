// The popup and the settings page are the same files in both builds
// (docs/firefox.md, section 1). In the Firefox build they must not send the
// user to chrome://extensions or speak of Chrome's blocked page: there the
// add-ons page is about:addons. Since 2026-12-23 most words name no browser.
import "../src/settings/features.js";
import "../src/threat/psl.js";
import "../src/threat/compile.js";
import popupSource from "../src/popup.js" with { type: "text" };
import popupHtml from "../src/popup.html" with { type: "text" };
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

Deno.test("the popup's way out of a blocked page has the same words in both browsers and names neither", () => {
  for (const base of ["chrome-extension://abc/", "moz-extension://abc/"]) {
    const words = popupButtonText(base);
    assert(words === "Website blocked by mistake? Allow it", base + ": " + words);
  }
});

Deno.test("Firefox build: the popup's last step names about:addons", () => {
  assert(popupSource.includes('IN_FIREFOX ? "about:addons" : "chrome://extensions"'), "the add-ons page follows the build");
  assert(/AFTER_LISTS = \[[^\]]*turn it off in \{addons\} and reload/.test(popupSource) && popupSource.includes('.replace("{addons}", ADDONS_PAGE)'), "the verdict uses it");
});

// The words of src/settings.js in both browsers: test/settings-page.test.js ("the
// gecko is lit while ads are blocked ...").
Deno.test("the settings page names no browser in its own text", () => {
  const text = settingsHtml.replace(/<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ");
  assert(!/chrome|firefox|extensions/i.test(text), "a browser is named: " + (/.{0,40}(?:chrome|firefox|extensions).{0,40}/i.exec(text) || [])[0]);
});
