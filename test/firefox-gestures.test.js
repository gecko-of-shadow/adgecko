// The click reporter of the Firefox build (firefox/src/gestures.js, a content
// script): what it tells the background page about a click, and what it does
// not tell. Run here against a small model of a window; UNVERIFIED in a real
// Firefox here (scripts/firefox-smoke.mjs --popups asks there).
import source from "../firefox/src/gestures.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const PAGE = "https://news.example/story";

// One frame with the script loaded. clock.t is its time in milliseconds.
function frame(opts = {}) {
  const listeners = {};
  const sent = [];
  const clock = { t: 1000000 };
  const win = {
    addEventListener(type, fn, capture) { (listeners[type] = listeners[type] || []).push({ fn, capture }); },
  };
  const doc = { baseURI: opts.baseURI || PAGE };
  const api = {
    runtime: {
      sendMessage(m) {
        if (opts.sendThrows) throw new Error("Extension context invalidated.");
        sent.push(m);
        return opts.sendRejects ? Promise.reject(new Error("Could not establish connection.")) : Promise.resolve(undefined);
      },
    },
  };
  new Function("window", "document", "browser", "chrome", "Date", source)(win, doc, api, undefined, { now: () => clock.t });
  const fire = (type, path, extra) => {
    const e = Object.assign({ type, isTrusted: true, button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: path[0], composedPath: () => path.concat([doc, win]) }, extra);
    for (const l of listeners[type] || []) l.fn(e);
  };
  // A whole left click on the element at the start of `path`.
  const click = (path, extra) => { for (const t of ["pointerdown", "mousedown", "click"]) fire(t, path, extra); };
  return { listeners, sent, clock, fire, click };
}
const el = (localName, attrs = {}, more = {}) => Object.assign({ nodeType: 1, localName, getAttribute: (n) => (n in attrs ? attrs[n] : null) }, more);
const text = { nodeType: 3 };
const body = el("body");
const div = el("div");
const link = (href) => el("a", { href }, { href });
const last = (f) => f.sent[f.sent.length - 1];

Deno.test("firefox gestures: listens early and before the page, and one click is one report", () => {
  const f = frame();
  for (const t of ["pointerdown", "mousedown", "click", "auxclick", "contextmenu", "keydown"]) {
    assert(f.listeners[t] && f.listeners[t].length === 1 && f.listeners[t][0].capture === true, t + ": one capture listener on the window");
  }
  f.click([div, body]);
  assert(f.sent.length === 1, "pointerdown, mousedown and click of one click: " + f.sent.length + " reports");
  assert(JSON.stringify(f.sent[0]) === '{"source":"adgecko-fx","type":"gesture","kind":"plain","links":[]}', JSON.stringify(f.sent[0]));
});

Deno.test("firefox gestures: a click on a link reports the link's host name and nothing more of the address", () => {
  const f = frame();
  const a = link("https://casino.example/welcome?user=someone#part");
  f.click([text, el("span"), a, div, body]);
  assert(last(f).kind === "link" && JSON.stringify(last(f).links) === '["casino.example"]', JSON.stringify(last(f)));
  assert(!/welcome|someone|part/.test(JSON.stringify(f.sent)), "no path, no query: " + JSON.stringify(f.sent));
  // A relative address and an image map; an address with no host.
  const g = frame();
  g.click([el("area", { href: "/next" }, { href: "https://news.example/next" }), el("map"), body]);
  assert(last(g).kind === "link" && last(g).links.join() === "news.example", "area: " + JSON.stringify(last(g)));
  const h = frame();
  h.click([link("javascript:void(0)"), body]);
  assert(last(h).kind === "link" && last(h).links.length === 0, "javascript: link: " + JSON.stringify(last(h)));
  // A link in an SVG picture: its address is an object, and may be relative.
  const s = frame();
  s.click([el("rect"), el("a", {}, { href: { baseVal: "/svg-target" } }), el("svg"), body]);
  assert(last(s).kind === "link" && last(s).links.join() === "news.example", "svg link: " + JSON.stringify(last(s)));
  // An anchor with no address is not a link.
  const n = frame();
  n.click([el("a", {}, { href: "" }), body]);
  assert(last(n).kind === "plain", "a without href: " + JSON.stringify(last(n)));
});

Deno.test("firefox gestures: an address that the page rewrites between press and click is reported too", () => {
  const f = frame();
  const a = link("https://store.example/item");
  f.fire("pointerdown", [a, body]);
  f.fire("mousedown", [a, body]);
  a.href = "https://tracker.example/out?to=store";
  f.fire("click", [a, body]);
  assert(f.sent.length === 2, "the new address is a new report: " + f.sent.length);
  assert(last(f).links.slice().sort().join() === "store.example,tracker.example", "both hosts of this click: " + JSON.stringify(last(f)));
});

Deno.test("firefox gestures: buttons and their like are controls; a text field and plain text are page content", () => {
  const controls = [
    el("button"), el("input", { type: "submit" }), el("input", { type: "button" }), el("input", { type: "image" }),
    el("div", { role: "button" }), el("span", { role: "link" }), el("summary"), el("select"), el("label"),
  ];
  for (const c of controls) {
    const f = frame();
    f.click([el("span"), c, body]);
    assert(last(f).kind === "control", c.localName + " " + JSON.stringify(c.getAttribute("type") || c.getAttribute("role")) + ": " + last(f).kind);
  }
  for (const p of [el("input", { type: "text" }), el("input"), el("p"), el("img"), el("video"), body]) {
    const f = frame();
    f.click([p, body]);
    assert(last(f).kind === "plain", p.localName + ": " + last(f).kind);
  }
  // The role is read without regard to case and spaces.
  const f = frame();
  f.click([el("div", { role: " Button " }), body]);
  assert(last(f).kind === "control", "role with spaces");
});

Deno.test("firefox gestures: a middle click, a click with a key held, a right click and a key press are not plain left clicks", () => {
  const cases = [
    ["middle", (f, p) => { f.fire("pointerdown", p, { button: 1 }); f.fire("mousedown", p, { button: 1 }); f.fire("auxclick", p, { button: 1 }); }],
    ["ctrl", (f, p) => f.click(p, { ctrlKey: true })],
    ["meta", (f, p) => f.click(p, { metaKey: true })],
    ["shift", (f, p) => f.click(p, { shiftKey: true })],
    ["right", (f, p) => { f.fire("pointerdown", p, { button: 2 }); f.fire("mousedown", p, { button: 2 }); f.fire("contextmenu", p, { button: 2 }); }],
    ["key", (f, p) => f.fire("keydown", p, { key: "Enter" })],
  ];
  for (const [name, act] of cases) {
    const f = frame();
    act(f, [div, body]);
    assert(f.sent.length === 1 && last(f).kind === "other", name + " on page content: " + JSON.stringify(f.sent));
    const g = frame();
    act(g, [link("https://casino.example/"), body]);
    assert(last(g).kind === "link" && last(g).links.join() === "casino.example", name + " on a link: " + JSON.stringify(last(g)));
  }
});

Deno.test("firefox gestures: events that a script made are not clicks", () => {
  const f = frame();
  f.click([div, body], { isTrusted: false });
  f.fire("keydown", [body], { isTrusted: false });
  assert(f.sent.length === 0, "reports: " + f.sent.length);
});

Deno.test("firefox gestures: equal clicks in a row are one report a second; typing is one report in four seconds; a change is told at once", () => {
  const f = frame();
  f.click([div, body]);
  f.clock.t += 300;
  f.click([div, body]);
  assert(f.sent.length === 1, "a second equal click after 0.3 s: " + f.sent.length);
  f.clock.t += 800;
  f.click([div, body]);
  assert(f.sent.length === 2, "after more than a second: " + f.sent.length);
  f.clock.t += 100;
  f.click([el("button"), body]);
  assert(f.sent.length === 3 && last(f).kind === "control", "another kind at once");
  // Typing.
  const g = frame();
  for (let i = 0; i < 40; i++) { g.fire("keydown", [el("textarea"), body], { key: "a" }); g.clock.t += 90; }
  assert(g.sent.length === 1, "40 keys in 3.6 s: " + g.sent.length + " reports");
  g.clock.t += 500;
  g.fire("keydown", [el("textarea"), body], { key: "a" });
  assert(g.sent.length === 2, "after four seconds: " + g.sent.length);
});

Deno.test("firefox gestures: a background page that does not answer never breaks the page", async () => {
  const f = frame({ sendThrows: true });
  f.click([div, body]);
  const g = frame({ sendRejects: true });
  g.click([div, body]);
  await new Promise((r) => setTimeout(r, 5));
  assert(g.sent.length === 1, "sent once");
  // A broken event (no path, no target) is passed over.
  const h = frame();
  for (const l of h.listeners.click) l.fn({ type: "click", isTrusted: true, button: 0, composedPath() { throw new Error("no path"); }, target: null });
  for (const l of h.listeners.click) l.fn(null);
});

Deno.test("firefox gestures: the file stores nothing, reads no page text and builds no HTML", () => {
  const code = source.replace(/\/\/.*$/gm, "");
  assert(!/storage\b|localStorage|sessionStorage|indexedDB|cookie/.test(code), "no storage");
  assert(!/innerHTML|outerHTML|textContent|innerText|\.value\b|insertAdjacentHTML|document\.write/.test(code), "no page text");
  assert(!/\beval\s*\(|new Function\b|fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(code), "no code from text, no network");
  assert(!/https?:\/\/(?!\*)[a-z0-9.-]+\.[a-z]{2,}/i.test(code), "no web address in code");
});
