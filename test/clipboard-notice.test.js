// The notice on a page after the clipboard guard blocked a command (design of
// 2026-12-23, docs/design/README.md): the gecko leans over the edge of its frame,
// who blocked what, what to do now, and Close. The guard itself is tested in
// test/guards.test.js.
import source from "../src/guards/clipboard.js" with { type: "text" };
import "../src/settings/features.js";
import popupHtml from "../src/popup.html" with { type: "text" };
import { unwrapMain } from "./fixtures/main-source.mjs";
import { element, sheet } from "./fixtures/css-cascade.js";

function assert(c, l) { if (!c) throw new Error(l); }

// A page with what the notice needs: elements, a window with a constructed sheet
// and capture listeners, and the browser's showPopover.
function page({ platform = "Win32", popover = true, look = "", modal = false } = {}) {
  const p = { t: 100000, timers: 0, raised: [], clicks: [], keys: [], watching: [], look, over: null };
  const node = (tag, ns = "") => {
    const el = {
      tag, ns, attrs: {}, children: [], style: { cssText: "" }, textContent: "", heard: {}, parent: null,
      setAttribute(k, v) { el.attrs[k] = String(v); },
      appendChild(c) { if (c.parent) c.remove(); c.parent = el; el.children.push(c); return c; },
      get isConnected() { return el === body || (!!el.parent && el.parent.isConnected); },
      get parentNode() { return el.parent; },
      remove() { if (el.parent) el.parent.children = el.parent.children.filter((c) => c !== el); el.parent = null; },
      attachShadow({ mode }) { el.shadow = node("#shadow"); el.shadow.mode = mode; return el.shadow; },
      addEventListener(type, fn) { (el.heard[type] ||= []).push(fn); },
      // The button has a place only while the notice is in the page.
      getBoundingClientRect: () => (el.tag === "button" && p.hosts().length ? { left: 700, right: 820, top: 500, bottom: 540 } : { left: 0, right: 0, top: 0, bottom: 0 }),
      set innerHTML(_) { throw new Error("HTML text"); },
    };
    return el;
  };
  const view = {
    navigator: { platform },
    CSSStyleSheet: class { replaceSync(text) { this.text = text; } },
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe() { p.watching.push(this.fn); } disconnect() { p.watching = p.watching.filter((f) => f !== this.fn); } },
    addEventListener(type, fn, capture) { assert(/^(?:click|keydown)$/.test(type) && capture === true, "listener on the window: " + type); (type === "click" ? p.clicks : p.keys).push(fn); },
    removeEventListener(type, fn, capture) { assert(capture === true, "listener off the window"); p.clicks = p.clicks.filter((f) => type !== "click" || f !== fn); p.keys = p.keys.filter((f) => type !== "keydown" || f !== fn); },
  };
  const body = node("body");
  // A modal dialog of the page: everything outside of it is out of reach.
  p.dialog = modal ? body.appendChild(node("dialog")) : null;
  const doc = {
    body, documentElement: { namespaceURI: "http://www.w3.org/1999/xhtml" }, defaultView: view,
    createElement: (tag) => node(tag), createElementNS: (ns, tag) => node(tag, ns),
    // What the browser finds at the button's place: the notice, or what covers it.
    elementFromPoint: () => p.over || p.hosts()[0] || body,
    querySelectorAll: (q) => { assert(q === "dialog:modal", "asked for: " + q); return p.dialog && p.dialog.isConnected && !p.dialog.closed ? [p.dialog] : []; },
  };
  const real = { now: Date.now, later: globalThis.setTimeout };
  const make = new Function(`${unwrapMain(source)}\nreturn clipboardGuardNotice;`);
  let block;
  Date.now = () => p.t;
  try { block = make()(doc, popover ? function () { p.raised.push(this); } : undefined, () => p.look); } finally { Date.now = real.now; }
  // The guard blocked a command, `after` ms after the last one.
  p.block = (after = 0) => {
    p.t += after;
    globalThis.setTimeout = () => { p.timers++; return 0; };
    try { block({}); } finally { globalThis.setTimeout = real.later; }
  };
  p.hosts = () => (p.dialog ? body.children.concat(p.dialog.children) : body.children).filter((el) => el.shadow);
  const all = (el) => [el, ...el.children.flatMap(all)];
  p.inside = (host = p.hosts()[0]) => all(host.shadow);
  p.find = (test) => p.inside().filter(test);
  p.words = () => p.find((el) => el.textContent).map((el) => el.textContent);
  p.button = () => p.find((el) => el.tag === "button")[0];
  // A click on the page as the window gets it first. `x`, `y` in the window.
  p.click = (x, y, more = {}) => {
    const e = { isTrusted: true, target: p.over || p.hosts()[0] || body, clientX: x, clientY: y, stopped: false, prevented: false, stopImmediatePropagation() { e.stopped = true; }, preventDefault() { e.prevented = true; }, ...more };
    for (const fn of [...p.clicks]) fn(e);
    return e;
  };
  p.key = (key, isTrusted = true) => { for (const fn of [...p.keys]) fn({ key, isTrusted }); };
  return p;
}

Deno.test("notice: the gecko, who blocked what, what to do now, the way out, and Close", () => {
  const p = page();
  p.block();
  assert(p.hosts().length === 1, "one notice");
  assert(JSON.stringify(p.words()) === JSON.stringify([
    "Adgecko blocked a copied command",
    "Don't paste anything this page tells you to run.",
    "Wanted it? Select the text and press Ctrl+C.",
    "Close",
  ]), "words: " + JSON.stringify(p.words()));
  // The same gecko as in the popup, for the eye only.
  const drawn = p.find((el) => el.tag === "path").map((el) => el.attrs.d);
  const popup = [...popupHtml.matchAll(/<path class="gk-(?:head|tongue|ad)"[^>]* d="([^"]+)"/g)].map((m) => m[1]);
  assert(popup.length === 3 && JSON.stringify(drawn) === JSON.stringify(popup), "the popup's gecko");
  const svg = p.find((el) => el.tag === "svg")[0];
  assert(svg.ns === "http://www.w3.org/2000/svg" && svg.attrs["aria-hidden"] === "true", "a drawing: " + svg.ns);
});

Deno.test("notice: a Mac gets its own keys", () => {
  const p = page({ platform: "MacIntel" });
  p.block();
  assert(p.words().includes("Wanted it? Select the text and press Cmd+C."), p.words().join(" | "));
});

Deno.test("notice: a screen reader hears the words and who speaks, and the page cannot read them", () => {
  const p = page();
  p.block();
  const host = p.hosts()[0];
  assert(host.shadow.mode === "closed" && !host.children.length && !host.textContent, "all of it is in a closed shadow root");
  assert(host.attrs.lang === "en", "the words are English on a page in any language");
  const alert = p.find((el) => el.attrs.role === "alert");
  assert(alert.length === 1 && alert[0].children.map((c) => c.textContent).length === 3, "the three lines are the alert");
  assert(!alert[0].children.includes(p.button()), "the button is not read out with them");
  assert(alert[0].parent.attrs.role === "group" && alert[0].parent.attrs["aria-label"] === "Adgecko", "Close belongs to Adgecko");
  assert(p.button().attrs.type === "button", "a plain button");
  assert(!/adgecko/i.test(JSON.stringify([host.attrs, host.style.cssText])), "no product name in the page's own tree");
});

Deno.test("notice: it stays until it is closed", () => {
  const p = page();
  p.block();
  assert(p.timers === 0 && p.hosts().length === 1, "no timer takes it away");
  assert((p.button().heard.click || []).length === 1, "Close listens");
  p.button().heard.click[0]({});
  assert(p.hosts().length === 0, "gone");
  p.block(1000);
  assert(p.hosts().length === 0, "a page that tries again at once does not bring it back at once");
  p.block(3000);
  assert(p.hosts().length === 1, "a later command does");
});

Deno.test("notice: a new one takes the place of the old one", () => {
  const p = page();
  p.block();
  const first = p.hosts()[0];
  p.block(500);
  assert(p.hosts()[0] === first, "the same one within 3 s");
  p.block(3000);
  assert(p.hosts().length === 1 && p.hosts()[0] !== first, "one notice");
  assert(p.raised.length === 2 && p.raised[1] === p.hosts()[0], "the new one is on top");
});

// A page covers itself with a modal <dialog> or a popover of its own (a fake
// "verify you are human" screen): the notice stands in the top layer above it.
Deno.test("notice: opened as a manual popover in the top layer, a plain fixed box without showPopover", () => {
  const top = page();
  top.block();
  const host = top.hosts()[0];
  assert(host.attrs.popover === "manual" && top.raised.length === 1 && top.raised[0] === host, "a manual popover, shown");
  const plain = page({ popover: false });
  plain.block();
  assert(plain.hosts().length === 1 && !("popover" in plain.hosts()[0].attrs) && !plain.raised.length, "no popover without showPopover");
  // The page's own styles stop at the host.
  for (const h of [host, plain.hosts()[0]]) {
    const css = h.style.cssText;
    assert(css.startsWith("all:initial!important;") && css.split(";").filter(Boolean).every((d) => d.endsWith("!important")), "host style: " + css);
    for (const part of ["position:fixed", "width:0", "height:0", "overflow:visible"]) assert(css.includes(part + "!important"), part);
  }
});

// The button stands after the whole page in the Tab order.
Deno.test("notice: Escape closes it, wherever the keyboard is", () => {
  const p = page();
  p.block();
  p.key("a");
  p.key("Escape", false);
  assert(p.hosts().length === 1, "another key, or a key that the page made up");
  p.key("Escape");
  assert(p.hosts().length === 0, "closed");
});

// A script of the page that swallows every click (pop-under scripts do) must not come first.
Deno.test("notice: it listens from the start of the page, before any script of the page can", () => {
  const p = page();
  assert(p.clicks.length === 1 && p.keys.length === 1, "one listener each, before anything was blocked");
  const quiet = p.click(760, 520);
  p.key("Escape");
  assert(!quiet.stopped && !quiet.prevented, "without a notice every click belongs to the page");
  p.block();
  p.block(5000);
  assert(p.clicks.length === 1 && p.keys.length === 1, "and no more for each notice");
});

// Outside of a modal dialog nothing takes the keyboard and nothing is read out.
Deno.test("notice: over a modal dialog of the page it stands inside of it, and stays when that closes", () => {
  const p = page({ modal: true });
  p.block();
  const host = p.hosts()[0];
  assert(host.parent === p.dialog && p.raised.length === 1, "inside the dialog, on top");
  p.dialog.closed = true;
  p.dialog.heard.close[0]({});
  assert(host.isConnected && host.parent !== p.dialog && p.raised.length === 2 && p.hosts().length === 1, "moved to the page and shown again");
  assert(!p.watching.length, "nothing is watched any more");
  p.key("Escape");
  assert(!p.hosts().length, "and closed as usual");
  // Many pages take the dialog out of the document, before or without closing it.
  for (const closes of [true, false]) {
    const away = page({ modal: true });
    away.block();
    const there = away.hosts()[0];
    away.dialog.remove();
    if (closes) away.dialog.heard.close[0]({});
    else away.watching[0]([]);
    assert(there.isConnected && away.raised.length === 2, "the dialog was removed" + (closes ? ", then said that it closed" : " without a word") + ": the notice stays");
  }
  const gone = page({ modal: true });
  gone.block();
  gone.button().heard.click[0]({});
  gone.dialog.heard.close[0]({});
  for (const fn of [...gone.watching]) fn([]);
  assert(!gone.hosts().length, "a closed notice does not come back with the dialog's end");
});

// A modal dialog in a shadow tree of the page is not found, so the notice stands
// outside of it. Then the browser gives the click at its place to that dialog.
Deno.test("notice: Close works over a dialog that is out of sight, and the page does not get that click", () => {
  const p = page();
  p.over = { tag: "my-dialog" };
  p.block();
  for (const [x, y, more] of [[690, 520], [760, 560], [760, 520, { isTrusted: false }]]) {
    const e = p.click(x, y, more);
    assert(p.hosts().length === 1 && !e.stopped && !e.prevented, "not a click on Close: " + x + "," + y);
  }
  const e = p.click(760, 520);
  assert(p.hosts().length === 0 && e.stopped && e.prevented, "closed");
  assert(!p.click(760, 520).stopped, "then the page has all clicks again");
  // A page that takes the notice away itself keeps its own clicks. One by the
  // keyboard has no place on the screen: the browser says 0, 0.
  p.over = null;
  p.block(5000);
  p.hosts()[0].remove();
  assert(!p.click(0, 0).stopped, "a click by the keyboard belongs to the page");
});

Deno.test("notice: what the page puts over it later gets its own clicks", () => {
  const p = page();
  p.block();
  p.over = { tag: "video-player" };
  const e = p.click(760, 520);
  assert(!e.stopped && !e.prevented && p.hosts().length === 1, "a click on the player, not on the hidden Close under it");
  p.over = null;
  p.click(760, 520);
  assert(!p.hosts().length, "once it can be seen again, Close closes");
});

// ---------- the look ----------
const sheetOf = (look) => { const p = page({ look }); p.block(); return p.hosts()[0].shadow.adoptedStyleSheets.map((s) => s.text).join("\n"); };
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const COLOUR = /#[0-9a-f]{6}/;

Deno.test("notice: the look comes from one constructed sheet, which a page's policy cannot refuse", () => {
  const p = page();
  p.block();
  assert(p.hosts()[0].shadow.adoptedStyleSheets.length === 1, "one sheet");
  assert(!p.find((el) => el.tag === "style" || el.tag === "link" || el.style.cssText).length, "no style element and no inline style inside");
  assert(!/animation|transition|@import|url\(|@font-face/.test(sheetOf()), "no motion, no file");
});

Deno.test("notice: the picked look, and enough contrast in both looks", () => {
  const look = sheet(sheetOf());
  const under = (...media) => (el, name) => look.value(el, name, media);
  const tree = () => {
    const box = element("div", { cls: "box" }), alert = element("div", { attrs: { role: "alert" }, parent: box });
    return { box, svg: element("svg", { parent: box }), title: element("p", { cls: "title", parent: alert }), text: element("p", { parent: alert }), way: element("p", { cls: "way", parent: alert }), button: element("button", { attrs: { type: "button" }, parent: box }) };
  };
  for (const [name, media] of [["purple", []], ["high contrast", ["(prefers-contrast: more)"]]]) {
    const get = under(...media), t = tree();
    const panel = COLOUR.exec(get(t.box, "background"))[0];
    const text = get(t.box, "color");
    assert(ratio(text, panel) >= 7, name + ": text " + ratio(text, panel).toFixed(1));
    assert(ratio(COLOUR.exec(get(t.way, "color") || text)[0], panel) >= 7, name + ": the last line");
    for (const [what, value] of [["frame", get(t.box, "border-color") || get(t.box, "border")], ["button edge", get(t.button, "border-color") || get(t.button, "border")], ["gecko", get(t.svg, "fill")]]) {
      assert(ratio(COLOUR.exec(value)[0], panel) >= 3, name + ": " + what + " " + value);
    }
    const focused = element("button", { parent: t.box, states: ["focus-visible"] });
    assert(ratio(COLOUR.exec(get(focused, "outline-color") || get(focused, "outline"))[0], panel) >= 3, name + ": focus ring");
  }
  const get = under(), t = tree();
  assert(get(t.box, "width") === "330px" && get(t.svg, "width") === "128px" && get(t.svg, "top") === "-44px", "the size the owner saw");
  assert(parseFloat(get(t.button, "min-height")) >= 40 && /\b120px/.test(get(t.button, "min-width")), "a button that is easy to hit");
  assert(get(t.box, "direction") === "ltr", "the words read from the left on a page in any direction");
  assert(/^min\(/.test(get(t.button, "min-width")), "the button stays inside a slim frame");
  // A white head over the edge of the frame cannot be seen on a white page.
  const bold = under("(prefers-contrast: more)");
  assert(parseFloat(bold(t.svg, "top")) >= 0 && parseFloat(bold(t.box, "padding-top")) >= parseFloat(bold(t.svg, "top")) + 104, "high contrast: the gecko stands inside the frame");
  // System colours: a drawing keeps its fill there, so it needs one; the line of the
  // frame would run through a head that leans over it.
  const system = under("(forced-colors: active)");
  assert(system(t.svg, "fill") === "CanvasText" && parseFloat(system(t.svg, "top")) >= 0 && parseFloat(system(t.box, "padding-top")) >= 118, "forced colours");
  // In a low frame the words come first: no gecko, and what does not fit scrolls.
  const low = under("(max-height: 300px)");
  assert(low(t.svg, "display") === "none" && low(t.box, "overflow") === "auto" && low(t.box, "top") === "8px" && low(t.box, "bottom") === "auto", "a low frame");
  assert(!look.unknown().length, "selectors that this test cannot read: " + look.unknown());
});

Deno.test("notice: a look that was picked in the settings wins over the system's", () => {
  const box = element("div", { cls: "box" });
  const panel = (look, ...media) => COLOUR.exec(sheet(sheetOf(look)).value(box, "background", media))[0];
  const MORE = "(prefers-contrast: more)";
  assert(panel("contrast") === "#000000", "High contrast, on a system without it: " + panel("contrast"));
  assert(panel("purple", MORE) === panel(""), "Purple, on a system with it");
  assert(panel("", MORE) === "#000000" && panel("") !== "#000000", "Automatic follows the system");
});

// The guard runs in the page's world and cannot read the settings: the private flag
// channel brings the look (src/settings/flags.js).
Deno.test({
  name: "notice: the picked look reaches the guard over the private channel, also when it changes",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const flags = Deno.readTextFileSync(new URL("../src/settings/flags.js", import.meta.url));
    const run = async (uiTheme) => {
      const store = { settings: { v: 2, enabled: true, features: {} }, ...(uiTheme ? { uiTheme } : {}) };
      const changed = [], got = [];
      const chrome = {
        runtime: { lastError: undefined, onMessage: { addListener() {} }, getManifest: () => ({ content_scripts: [] }), sendMessage() {} },
        storage: { local: { get(keys, cb) { cb(Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, structuredClone(store[k])]))); } }, onChanged: { addListener(f) { changed.push(f); } } },
      };
      const win = new EventTarget();
      win.top = win;
      let port = null;
      win.addEventListener("gk-p1", (e) => { port = port || e.ports[0]; }, true);
      new Function("chrome", "window", "location", "globalThis", flags)(chrome, win, { hostname: "news.example", origin: "https://news.example" }, globalThis);
      port.onmessage = (m) => got.push(m.data);
      const tick = () => new Promise((r) => setTimeout(r, 5));
      await tick();
      return { got, port, set: async (v) => { store.uiTheme = v; changed[0]({ uiTheme: { newValue: v } }, "local"); await tick(); } };
    };
    const picked = await run("contrast");
    assert(picked.got.at(-1).look === "contrast" && picked.got.at(-1).f.guardClipboard === true, JSON.stringify(picked.got));
    await picked.set("auto");
    assert(!("look" in picked.got.at(-1)), "Automatic: the system decides: " + JSON.stringify(picked.got.at(-1)));
    const none = await run("");
    assert(!("look" in none.got.at(-1)), "nothing picked");
    assert(/clipboardGuardNotice\(document, showPopoverFn, \(\) => look\)/.test(source) && /\["look"\]\) \? dataOf\(m\)\.look : "";/.test(source), "the guard gives it to the notice");
    picked.port.close();
    none.port.close();
  },
});
