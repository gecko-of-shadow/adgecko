// The pages of the Firefox build (firefox/src/) use the popup's stylesheet, and
// that had three effects that nobody wanted (seen in Firefox 162, 2026-12-23):
//   - the full width of the popup's buttons also held in the rows of the script
//     panel, so the site names broke into one letter per line;
//   - the script settings page was as narrow as the popup;
//   - a look picked in Adgecko's settings ("High contrast") did not reach them.
import popupCss from "../src/popup.css" with { type: "text" };
import popupHtml from "../src/popup.html" with { type: "text" };
import scriptsCss from "../firefox/src/scripts.css" with { type: "text" };
import { element, sheet } from "./fixtures/css-cascade.js";
import { openFxPage } from "./fixtures/fx-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
const read = (name) => Deno.readTextFileSync(new URL("../firefox/src/" + name, import.meta.url));
const PAGES = ["access.html", "scripts.html", "scripts-settings.html"];
const css = sheet(popupCss, scriptsCss);
const root = element("html");
const body = (cls = "") => element("body", { cls, parent: root });

Deno.test("firefox script pages: the buttons in a row leave the room to the site name", () => {
  for (const page of [body(), body("settings-page")]) {
    const list = element("ul", { cls: "rows", parent: element("main", { parent: page }) });
    for (const cls of ["primary", "secondary"]) {
      const width = css.value(element("button", { cls, parent: element("li", { parent: list }) }), "width");
      assert(width === "auto", `a ${cls} button in a row is ${width} wide`);
    }
    // The picked design: the name has the whole line, so no button can press on it.
    const li = element("li", { parent: list });
    assert(css.value(li, "flex-wrap") === "wrap" && css.value(element("span", { cls: "name", parent: li }), "flex") === "1 0 100%", "the name on a line of its own");
  }
});

Deno.test("firefox script pages: the sign in front of the title follows the look, and stays in system colours", () => {
  for (const page of ["scripts.html", "scripts-settings.html"]) {
    assert(/<svg class="code"[^>]*aria-hidden="true"/.test(read(page)) && !/<img/.test(read(page)), page + ": drawn in the page, not a picture with one fixed colour");
  }
  const code = element("svg", { cls: "code", parent: body() });
  assert(css.value(code, "stroke") === "#a254ff", "purple: " + css.value(code, "stroke"));
  const bold = element("svg", { cls: "code", parent: element("body", { parent: element("html", { attrs: { "data-theme": "contrast" } }) }) });
  assert(css.value(bold, "stroke") === "#ffffff", "high contrast: " + css.value(bold, "stroke"));
  assert(css.value(code, "stroke", ["(forced-colors: active)"]) === "CanvasText", "system colours");
});

// Until the add-on may see websites it does nothing: the panel says so like the
// popup of a switched-off Adgecko does, with the dark gecko.
Deno.test("firefox: without access to websites the panel shows the dark gecko, and lights it once Firefox allows it", async () => {
  const paths = (html) => [...html.matchAll(/<path class="gk-(?:head|tongue|ad)"[^>]* d="([^"]+)"/g)].map((m) => m[1]);
  assert(paths(read("access.html")).length === 3 && JSON.stringify(paths(read("access.html"))) === JSON.stringify(paths(popupHtml)), "the popup's gecko");
  const open = async (request) => {
    const p = await openFxPage("access.html", "access.js", { permissions: { contains: async () => false, request } });
    return p;
  };
  const p = await open(async () => true);
  assert(p.el["brand-icon"].dataset.lit === "off" && p.el["status-mark"].dataset.mark === "stop", "dark");
  assert(p.el.state.textContent === "Adgecko is not blocking anything" && p.shown("allow") && p.el.allow.textContent === "Allow on all websites", "what is wrong and the one button");
  await p.press(p.el.allow);
  assert(p.el["brand-icon"].dataset.lit === "on" && p.el["status-mark"].dataset.mark === "ok" && !p.shown("allow"), "lit");
  assert(p.el.state.textContent === "Adgecko works again" && !p.el.note.textContent, "said: " + p.el.state.textContent + " " + p.el.note.textContent);
  assert(p.sent.some((m) => m.type === "access"), "the background page looks again");
  const no = await open(async () => false);
  await no.press(no.el.allow);
  assert(no.el["brand-icon"].dataset.lit === "off" && no.shown("allow"), "still dark, and it can be tried again");
  assert(/^Firefox did not allow it\. .*Permissions.*"Access your data for all websites"/.test(no.el.note.textContent), "the way by hand: " + no.el.note.textContent);
});

Deno.test("firefox script pages: the settings page is not held to the width of the popup, the panel is", () => {
  assert(css.value(body(), "width") === "300px", "the panel: " + css.value(body(), "width"));
  assert(css.value(body("settings-page"), "width") === "auto", "the settings page: " + css.value(body("settings-page"), "width"));
});

Deno.test("firefox pages: each one loads the look that was picked, before its own script", () => {
  for (const page of PAGES) {
    const scripts = [...read(page).matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    assert(scripts[0] === "theme.js" && scripts.length === 2, page + " loads " + scripts);
  }
});

Deno.test("firefox pages: the picked look is put on the page, follows a change, and goes with Automatic", async () => {
  for (const [stored, want] of [["contrast", "contrast"], ["purple", "purple"], ["auto", undefined], [undefined, undefined], ["odd", undefined]]) {
    const attrs = {};
    let changed = null;
    const documentElement = { setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; } };
    const browser = { storage: {
      local: { get: (key) => Promise.resolve(key === "uiTheme" && stored !== undefined ? { uiTheme: stored } : {}) },
      onChanged: { addListener(f) { changed = f; } },
    } };
    new Function("document", "browser", read("theme.js"))({ documentElement }, browser);
    await new Promise((r) => setTimeout(r, 0));
    assert(attrs["data-theme"] === want, `stored ${stored}: ${attrs["data-theme"]}`);
    changed({ uiTheme: { newValue: "contrast" } }, "local");
    assert(attrs["data-theme"] === "contrast", "a change in settings reaches the open page");
    changed({ uiTheme: { newValue: "auto" } }, "local");
    assert(!("data-theme" in attrs), "Automatic takes it off again");
    changed({ uiTheme: { newValue: "contrast" } }, "session");
    assert(!("data-theme" in attrs), "another storage area does not count");
  }
});
