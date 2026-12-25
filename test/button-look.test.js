// The look of the buttons, worked out by the cascade (fixtures/css-cascade.js)
// instead of read from the tokens: right after "Allow this site" the mouse still
// rests on the button, now "Block again". The rule for a filled button under the
// mouse won there and put purple text on purple (2.18:1, high contrast 1.29:1).
import popupCss from "../src/popup.css" with { type: "text" };
import popupHtml from "../src/popup.html" with { type: "text" };
import settingsHtml from "../src/settings.html" with { type: "text" };
import { element, sheet } from "./fixtures/css-cascade.js";

function assert(c, l) { if (!c) throw new Error(l); }
const css = sheet(popupCss);
const settingsCss = sheet(popupCss, settingsHtml.match(/<style>([\s\S]*?)<\/style>/)[1]);
const lum = (hex) => {
  const f = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [1, 3, 5].map((i) => f(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const colour = (v) => (/#[0-9a-f]{6}\b/i.exec(v || "") || [null])[0];

Deno.test("cascade fixture: specificity, order and states decide as in a browser", () => {
  const s = sheet("button.a { color: red } button.a:hover:not(:disabled) { color: blue } button.a[data-x=\"1\"] { color: green } @media (m) { button.a { color: black } }");
  const b = (states, attrs = {}) => element("button", { cls: "a", states, attrs });
  assert(s.own(b([])).color === "red", "plain");
  assert(s.own(b(["hover"], { "data-x": "1" })).color === "blue", "the longer hover rule beats the attribute");
  assert(s.own(b(["hover", "disabled"], { "data-x": "1" })).color === "green", ":not(:disabled) keeps it out");
  assert(s.own(b([]), ["(m)"]).color === "black", "a media rule that holds, later in the file");
});

Deno.test("popup: the label of every button can be read, also under the mouse", () => {
  const buttons = [...popupHtml.matchAll(/<button id="([\w-]+)"[^>]*class="([^"]+)"/g)].map((m) => ({ id: m[1], cls: m[2] }));
  assert(buttons.length > 6, "buttons found: " + buttons.length);
  for (const theme of ["purple", "contrast"]) {
    const root = element("html", { attrs: { "data-theme": theme } });
    const body = element("body", { parent: root });
    for (const surface of ["--bg", "--panel"]) for (const { id, cls } of buttons) {
      for (const states of [[], ["hover"]]) for (const allowed of id === "allow-site" ? ["false", "true"] : [null]) {
        const el = element("button", { id, cls, states, parent: body, attrs: allowed === null ? {} : { "data-allowed": allowed } });
        const bg = colour(css.value(el, "background")) || css.value(root, surface);
        const fg = colour(css.value(el, "color")) || css.value(root, "--text");
        const r = ratio(fg, bg);
        assert(r >= 4.5, `${theme}, ${id}${allowed === "true" ? " (Block again)" : ""}, ${states[0] || "at rest"}: ${fg} on ${bg} is ${r.toFixed(2)}:1`);
      }
    }
  }
});

// The space above a card's own button pushed the one beside the words down (seen 2026-12-23).
Deno.test("popup: a button beside words stands in the middle of its card", () => {
  const body = element("body", { parent: element("html") });
  const card = element("section", { cls: "card", parent: body }), side = element("section", { cls: "card side", parent: body });
  assert(css.value(element("button", { cls: "secondary", parent: card }), "margin-top") === "10px", "under the words: with a gap");
  assert(css.value(element("button", { id: "welcome-close", cls: "secondary small", parent: side }), "margin-top") === "0", "beside them: none");
});

Deno.test("settings page: every button and switch is as big as a finger needs, and can be read, also under the mouse", () => {
  const buttons = [...settingsHtml.matchAll(/<button id="([\w-]+)"[^>]*class="([^"]+)"/g)].map((m) => ({ id: m[1], cls: m[2] }));
  assert(buttons.length === 6, "buttons found: " + buttons.length);
  for (const theme of ["purple", "contrast"]) {
    const root = element("html", { attrs: { "data-theme": theme } });
    const body = element("body", { cls: "settings-page", parent: root });
    for (const { id, cls } of buttons) for (const states of [[], ["hover"]]) {
      const el = element("button", { id, cls, states, parent: element("div", { cls: "buttons", parent: body }) });
      const bg = colour(settingsCss.value(el, "background")) || settingsCss.value(root, "--panel");
      const r = ratio(colour(settingsCss.value(el, "color")), bg);
      assert(r >= 4.5, `${theme}, ${id}, ${states[0] || "at rest"}: ${r.toFixed(2)}:1`);
      assert(parseFloat(settingsCss.value(el, "min-height")) >= 24 && settingsCss.value(el, "width") === "auto", id + ": size");
    }
    const box = element("input", { cls: "switch", attrs: { type: "checkbox" }, parent: body });
    assert(settingsCss.value(box, "height") === "24px", "switch: " + settingsCss.value(box, "height"));
  }
});
