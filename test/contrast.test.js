// Recomputes WCAG 2.2 contrast from the real CSS tokens (src/popup.css), in the
// purple and the high-contrast theme. The settings page takes its colours from
// the same sheet. Text needs 4.5:1, UI parts and focus rings 3:1 (1.4.3, 1.4.11);
// no text is counted as "large". Forced colours use the system palette. The
// colours of each button, also under the mouse: button-look.test.js.
import popupCss from "../src/popup.css" with { type: "text" };
import settingsHtml from "../src/settings.html" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }

const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const settingsCss = strip(settingsHtml.match(/<style>([\s\S]*?)<\/style>/)[1]);
const popup = strip(popupCss);

function tokens(css, re, label) {
  const m = css.match(re);
  assert(m, "no block: " + label);
  return Object.fromEntries([...m[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((t) => [t[1], t[2].trim()]));
}
const BASE = /(?:^|\})\s*:root\s*\{([^}]*)\}/;
const MANUAL = /:root\[data-theme="contrast"\]\s*\{([^}]*)\}/;
const AUTO = /@media \(prefers-contrast: more\)\s*\{\s*:root:not\(\[data-theme="purple"\]\)\s*\{([^}]*)\}/;

function rgb(hex) {
  assert(/^#[0-9a-f]{6}$/i.test(hex), "not a #rrggbb colour: " + hex);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function luminance(c) {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const over = (fg, bg, alpha) => fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)));

function check(theme, label, fg, bg, need) {
  const r = ratio(fg, bg);
  assert(r >= need, `${theme}: ${label} is ${r.toFixed(3)}:1, needs ${need}:1`);
}

const POPUP_THEMES = (() => {
  const base = tokens(popup, BASE, "popup purple");
  return {
    purple: base,
    "manual contrast": { ...base, ...tokens(popup, MANUAL, "popup manual contrast") },
    "automatic contrast": { ...base, ...tokens(popup, AUTO, "popup automatic contrast") },
  };
})();
Deno.test("popup: every text and UI pair meets AA in each theme, hover included", () => {
  for (const [name, t] of Object.entries(POPUP_THEMES)) {
    const c = (k) => rgb(t[k]);
    for (const surface of ["--bg", "--panel"]) {
      check(name, "text on " + surface, c("--text"), c(surface), 4.5);
      check(name, "note on " + surface, c("--muted"), c(surface), 4.5);
      check(name, "link / Block again on " + surface, c("--outline"), c(surface), 4.5);
      check(name, "button shape on " + surface, c("--accent"), c(surface), 3);
      check(name, "focus ring on " + surface, c("--focus"), c(surface), 3);
    }
    check(name, "button label", c("--accent-text"), c("--accent"), 4.5);
    check(name, "button label on hover", c("--accent-text"), c("--accent-hover"), 4.5);
    check(name, "credit line at 0.85", over(c("--muted"), c("--bg"), 0.85), c("--bg"), 4.5);
  }
});

Deno.test("settings page: switches, text box and error meet AA in each theme, on the page and in its boxes", () => {
  for (const [name, t] of Object.entries(POPUP_THEMES)) {
    const c = (k) => rgb(t[k]);
    for (const surface of ["--bg", "--panel"]) {
      check(name, "edge of a text box or switch, and its knob, on " + surface, c("--edge"), c(surface), 3);
      check(name, "a switch that is on, on " + surface, c("--accent"), c(surface), 3);
      check(name, "edge of the error on " + surface, c("--stop"), c(surface), 3);
    }
    check(name, "knob of a switch that is on", c("--accent-text"), c("--accent"), 3);
    check(name, "placeholder in the text box", c("--muted"), c("--bg"), 4.5);
  }
});

// The tokens above only count if the rules use them, and if nothing else brings
// in a colour of its own.
Deno.test("the checked tokens are the ones the rules use, on both pages", () => {
  assert(/button\.primary:hover(?::not\(:disabled\))?\s*\{[^}]*background:\s*var\(--accent-hover\)/.test(popup), "popup hover uses the token");
  assert(settingsHtml.includes('<link rel="stylesheet" href="popup.css">'), "the settings page uses the popup's sheet");
  assert(!/--[\w-]+:|#[0-9a-f]{3,8}\b|rgba?\(|filter:/i.test(settingsCss), "the settings page has no colours of its own");
  assert(/input\[type="text"\]\s*\{[^}]*border:\s*1px solid var\(--edge\)/.test(settingsCss), "field edge uses the token");
  assert(/::placeholder\s*\{[^}]*color:\s*var\(--muted\)[^}]*opacity:\s*1/.test(settingsCss), "placeholder uses the token");
  assert(/\.switch::before\s*\{[^}]*background:\s*var\(--edge\)/.test(settingsCss) && /\.switch:checked::before\s*\{[^}]*background:\s*var\(--accent-text\)/.test(settingsCss), "knob uses the tokens");
});

Deno.test("manual and automatic high contrast are the same theme", () => {
  const manual = tokens(popup, MANUAL, "manual");
  const auto = tokens(popup, AUTO, "automatic");
  assert(JSON.stringify(manual) === JSON.stringify(auto), "the two high-contrast blocks differ");
});

Deno.test("the settings page does not scroll sideways at 320 px: no column is wider than the page", () => {
  assert(/\.columns\s*\{[^}]*minmax\(min\(100%, 400px\), 1fr\)/.test(settingsCss), "columns give way");
  assert(/fieldset\s*\{[^}]*min-width:\s*0/.test(settingsCss), "a fieldset may shrink");
  assert(!/(?:^|[;{\s])(?:min-)?width:\s*(?:3[3-9]\d|[4-9]\d\d|\d{4,})px/.test(settingsCss), "nothing has a fixed width over 320 px");
});
