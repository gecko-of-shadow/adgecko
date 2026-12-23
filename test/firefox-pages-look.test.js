// The pages of the Firefox build (firefox/src/) use the popup's stylesheet, and
// that had three effects that nobody wanted (seen in Firefox 162, 2026-12-23):
//   - the full width of the popup's buttons also held in the rows of the script
//     panel, so the site names broke into one letter per line;
//   - the script settings page was as narrow as the popup;
//   - a look picked in Adgecko's settings ("High contrast") did not reach them.
import popupCss from "../src/popup.css" with { type: "text" };
import scriptsCss from "../firefox/src/scripts.css" with { type: "text" };
import { element, sheet } from "./fixtures/css-cascade.js";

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
  }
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
