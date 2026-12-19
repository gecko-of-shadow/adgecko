// Feature "adblockWalls" (the wall part of src/cosmetic.js): the text test,
// the page work on a small model of a page, and the wiring.
import source from "../src/cosmetic.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };
import "../src/settings/features.js";

function assert(condition, label) {
  if (!condition) throw new Error(label || "assertion failed");
}

const F = globalThis.GeckoFeatures;
const WALL_SOURCE = source.slice(source.indexOf("function installAdblockWalls("));
const api = {};
new Function(`${source}\nreturn installAdblockWalls;`)()(api);

// ---- a small model of a page ------------------------------------------------

const VIEW = { w: 1000, h: 800 };

function makeStyle() {
  const map = new Map();
  return {
    setProperty(prop, value, priority) {
      map.set(prop, { value: String(value), priority: priority || "" });
    },
    getPropertyValue(prop) {
      return map.has(prop) ? map.get(prop).value : "";
    },
    getPropertyPriority(prop) {
      return map.has(prop) ? map.get(prop).priority : "";
    },
    removeProperty(prop) {
      map.delete(prop);
    },
    _map: map,
  };
}

// el("div", { css: { position: "fixed" }, rect: [x, y, w, h], text: "..." }, [children])
function el(tag, opts, children) {
  opts = opts || {};
  const node = {
    nodeType: 1,
    localName: tag,
    css: Object.assign({ display: "block", visibility: "visible", opacity: "1", position: "static", zIndex: "auto", overflowY: "visible", filter: "none", pointerEvents: "auto" }, opts.css || {}),
    rect: opts.rect || [0, 0, 0, 0],
    style: makeStyle(),
    kids: [],
    parentElement: null,
    open: !!opts.open,
    closed: 0,
    contentWindow: opts.contentWindow || null,
    close() {
      this.open = false;
      this.closed++;
    },
    getBoundingClientRect() {
      const [x, y, w, h] = this.rect;
      return { left: x, top: y, right: x + w, bottom: y + h, width: w, height: h };
    },
    contains(other) {
      for (let a = other; a; a = a.parentElement) if (a === this) return true;
      return false;
    },
    get firstChild() {
      return this.kids[0] || null;
    },
    get children() {
      return this.kids.filter((k) => k.nodeType === 1);
    },
    getRootNode() {
      return {};
    },
    all() {
      const out = [];
      const walk = (n) => {
        for (const k of n.kids) {
          if (k.nodeType !== 1) continue;
          out.push(k);
          walk(k);
        }
      };
      walk(this);
      return out;
    },
    querySelectorAll(selector) {
      return this.all().filter((n) => matches(n, selector));
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
  };
  const add = (kid) => {
    kid.parentElement = node;
    const prev = node.kids[node.kids.length - 1];
    if (prev) prev.nextSibling = kid;
    kid.nextSibling = null;
    node.kids.push(kid);
  };
  if (opts.text) add({ nodeType: 3, nodeValue: opts.text, nextSibling: null });
  for (const kid of children || []) add(kid);
  return node;
}

// The few selector forms that the script uses.
function matches(node, selector) {
  return selector.split(",").some((part) => {
    const s = part.trim();
    if (s === "dialog[open]") return node.localName === "dialog" && node.open;
    if (s === "a[href]") return node.localName === "a";
    if (s === "*") return true;
    if (s.startsWith("[") || s.startsWith("#")) return false;
    return node.localName === s;
  });
}

// The computed style of a node: its css, with an inline style on top.
function computed(node) {
  const cs = Object.assign({}, node.css);
  const inline = node.style._map;
  const names = { display: "display", "overflow-y": "overflowY", position: "position", filter: "filter", "backdrop-filter": "backdropFilter", "pointer-events": "pointerEvents" };
  for (const [prop, key] of Object.entries(names)) if (inline.has(prop)) cs[key] = inline.get(prop).value;
  return cs;
}

function rendered(node) {
  for (let a = node; a; a = a.parentElement) if (computed(a).display === "none") return false;
  return true;
}

function page(bodyKids, opts) {
  opts = opts || {};
  const body = el("body", { css: opts.bodyCss, rect: [0, 0, VIEW.w, 3000] }, bodyKids);
  const html = el("html", { css: opts.htmlCss, rect: [0, 0, VIEW.w, 3000] }, [body]);
  // Front to back: a later and deeper node is in front (enough for these pages).
  const stackAt = (x, y) => {
    const hit = [html, ...html.all()].filter((n) => {
      if (!rendered(n)) return false;
      const r = n.getBoundingClientRect();
      return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    });
    return hit.reverse();
  };
  const document = {
    documentElement: html,
    body,
    querySelectorAll: (selector) => html.querySelectorAll(selector),
    elementsFromPoint: stackAt,
    elementFromPoint: (x, y) => stackAt(x, y)[0] || null,
  };
  const window = { innerWidth: VIEW.w, innerHeight: VIEW.h, getComputedStyle: computed };
  return { window, document, html, body, guard: api.makeGuard({ window, document }) };
}

const hidden = (node) => node.style.getPropertyValue("display") === "none" && node.style.getPropertyPriority("display") === "important";
const article = () => el("main", { rect: [100, 0, 800, 3000], text: "A long article. ".repeat(200) });
const WALL = "It looks like you're using an ad blocker. Please disable it or allow ads on our site to continue.";

// ---- the text test ----------------------------------------------------------

Deno.test("wall text: the walls seen on live sites match", () => {
  const walls = [
    "We noticed that ads aren't being displayed. Ads help keep content available for free. Adjusting your ad blocking settings helps sustain quality content.",
    "Ads help keep our content free to access. Please disable your ad blocker to continue.",
    "We see you're using an ad blocker. Most of our content is free and we rely on advertising to fund our work. Please consider turning it off.",
    "You're missing out! We get it, you want more news and you want it now. But we detected an ad blocker running.",
    "Looks like you're using an ad blocker. We get it. So please consider disabling your ad blocker.",
    "We noticed that you are using an ad-blocker. Support our efforts. Subscribe today for an ad free experience.",
    "Something went wrong. Disable your adblocker. It looks like your adblocker is attempting to interfere with this site.",
    "You are seeing this message because ad or script blocking software is interfering with this page. Disable any ad or script blocking software, then reload this page.",
    "Bitte deaktivieren Sie Ihren Werbeblocker.",
    "Veuillez désactiver votre bloqueur de publicités.",
    "Por favor, desactiva tu bloqueador de anuncios.",
    "Adblock detected!",
  ];
  for (const t of walls) assert(api.isWallText(t), "should match: " + t.slice(0, 50));
});

Deno.test("wall text: subscriber walls, consent boxes and plain page text do not match", () => {
  const others = [
    "Subscribe to continue reading. You have reached your limit of free articles this month.",
    "This article is for subscribers only. Log in or start your free trial.",
    "Already a subscriber? Sign in to read the full story without ads.",
    "We value your privacy. We and our partners use cookies to show you personalised ads. Allow ads personalisation or manage your consent.",
    "Sign up for our newsletter and never miss a story.",
    "The best ad blockers of 2026, tested and reviewed",
    "Sign in to your account",
    "Your browser is out of date. Please update it or disable compatibility mode.",
    "",
    "ad blocker",
  ];
  for (const t of others) assert(!api.isWallText(t), "should not match: " + t.slice(0, 50));
  // An ad blocker term with no request and no "found" word is not a wall.
  assert(!api.isWallText("Our review of every ad blocker for Chrome"), "term alone");
  // A long text that talks about ad blockers is page content.
  assert(!api.isWallText(("Please disable your ad blocker. " + "More article text follows here. ".repeat(60))), "over the length limit");
  assert(api.MAX_TEXT === 1500, "the length limit is 1,500 characters");
});

// ---- the page work ----------------------------------------------------------

Deno.test("a wall over the page is hidden, its empty cover too, and the scroll lock and blur are lifted", () => {
  const main = article();
  main.css.filter = "blur(6px)";
  const cover = el("div", { css: { position: "fixed", zIndex: "999" }, rect: [0, 0, 1000, 800] });
  const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL }, [el("button", { rect: [450, 560, 100, 40], text: "Allow ads" })]);
  const p = page([main, cover, wall], { bodyCss: { overflowY: "hidden" } });
  assert(p.guard.sweep() === 1, "one wall");
  assert(hidden(wall), "the wall is hidden");
  assert(hidden(cover), "the empty cover is hidden");
  assert(p.body.style.getPropertyValue("overflow-y") === "visible" && p.body.style.getPropertyPriority("overflow-y") === "important", "the page scrolls again");
  assert(main.style.getPropertyValue("filter") === "none", "the blur is off");
  assert(!hidden(main) && !hidden(p.body), "the page content stays");
  assert(p.guard.sweep() === 0, "a second pass finds nothing");
  p.guard.undoAll();
  assert(!hidden(wall) && !hidden(cover) && p.body.style.getPropertyValue("overflow-y") === "" && main.style.getPropertyValue("filter") === "", "switched off: each style is put back");
});

Deno.test("clearBlur reaches depth 4-5 and clears backdrop-filter blur", () => {
  const deep = el("div", { css: { filter: "blur(5px)", backdropFilter: "blur(8px)" }, rect: [0, 0, 1000, 800], text: "article" });
  const d3 = el("div", {}, [deep]);
  const d2 = el("div", {}, [d3]);
  const d1 = el("div", {}, [d2]);
  const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL });
  const p = page([d1, wall]);
  assert(p.guard.sweep() === 1, "wall hidden");
  assert(deep.style.getPropertyValue("filter") === "none", "depth-4 filter blur cleared");
  assert(deep.style.getPropertyValue("backdrop-filter") === "none", "depth-4 backdrop-filter blur cleared");
  p.guard.undoAll();
  assert(deep.style.getPropertyValue("filter") === "" && deep.style.getPropertyValue("backdrop-filter") === "", "undoAll restores both");
});

Deno.test("a modal dialog wall is closed and hidden", () => {
  const wall = el("dialog", { open: true, rect: [100, 150, 800, 450], text: WALL });
  const p = page([article(), wall], { bodyCss: { overflowY: "hidden" } });
  assert(p.guard.sweep() === 1 && hidden(wall) && wall.closed === 1 && wall.open === false, "closed and hidden");
});

Deno.test("a wall inside a dialog closes that dialog", () => {
  const inner = el("div", { css: { position: "absolute", zIndex: "20" }, rect: [150, 200, 700, 300], text: WALL });
  const dialog = el("dialog", { open: true, rect: [100, 150, 800, 450] }, [inner]);
  const p = page([article(), dialog]);
  assert(p.guard.sweep() === 1 && hidden(dialog) && dialog.closed === 1, "the dialog is the wall");
});

Deno.test("a subscriber wall is never touched, also with a scroll lock and a blur", () => {
  const main = article();
  main.css.filter = "blur(6px)";
  const cover = el("div", { css: { position: "fixed", zIndex: "999" }, rect: [0, 0, 1000, 800] });
  const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: "Subscribe to continue reading. You have reached your limit of free articles. Already a subscriber? Sign in." });
  const p = page([main, cover, wall], { bodyCss: { overflowY: "hidden", position: "fixed" }, htmlCss: { overflowY: "hidden" } });
  assert(p.guard.sweep() === 0, "no wall");
  assert(p.guard.edits.length === 0, "no style was changed");
  assert(!hidden(wall) && !hidden(cover) && main.style.getPropertyValue("filter") === "" && p.body.style.getPropertyValue("overflow-y") === "", "all as the site made it");
});

Deno.test("a consent box, a newsletter box and a login dialog are never touched", () => {
  for (const text of [
    "We value your privacy. We and our partners use cookies to show you personalised ads. Allow ads personalisation or manage your consent.",
    "Sign up for our newsletter. Enter your e-mail address.",
    "Sign in to your account to continue.",
  ]) {
    const box = el("dialog", { open: true, css: { position: "fixed" }, rect: [200, 150, 600, 500], text });
    const p = page([article(), box], { bodyCss: { overflowY: "hidden" } });
    assert(p.guard.sweep() === 0 && p.guard.edits.length === 0 && box.closed === 0, "untouched: " + text.slice(0, 30));
  }
});

Deno.test("an article that talks about ad blockers is never touched", () => {
  const main = el("main", { rect: [100, 0, 800, 3000], text: "How to disable your ad blocker on one site. " + "Step by step. ".repeat(10) });
  const header = el("header", { css: { position: "sticky", zIndex: "50" }, rect: [0, 0, 1000, 80], text: "News Sport Tech" });
  const p = page([header, main]);
  assert(p.guard.sweep() === 0 && p.guard.edits.length === 0, "text in the page flow is not a box over the page");
});

Deno.test("a small notice with a wall text stays, unless the page is scroll-locked", () => {
  const bar = () => el("div", { css: { position: "fixed", zIndex: "100" }, rect: [0, 360, 1000, 80], text: WALL });
  const free = page([article(), bar()]);
  assert(free.guard.sweep() === 0 && free.guard.edits.length === 0, "a bar over 10 % of the window is a notice");
  const locked = page([article(), bar()], { bodyCss: { overflowY: "hidden" } });
  assert(locked.guard.sweep() === 1, "the same bar with a locked page is a wall");
});

Deno.test("a page shell around a wall is never hidden: only the wall goes", () => {
  // A single-page app: one fixed root holds the article and the wall.
  const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL });
  const shell = el("div", { css: { position: "fixed" }, rect: [0, 0, 1000, 800] }, [article(), wall]);
  const p = page([shell]);
  assert(p.guard.sweep() === 1 && hidden(wall) && !hidden(shell), "long shell");
  // A short page: the shell text is short too, but much longer than the wall.
  const wall2 = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL });
  const shell2 = el("div", { css: { position: "fixed" }, rect: [0, 0, 1000, 800] }, [el("main", { rect: [0, 0, 1000, 800], text: "Short page text. ".repeat(25) }), wall2]);
  const p2 = page([shell2]);
  assert(p2.guard.sweep() === 1 && hidden(wall2) && !hidden(shell2), "short shell");
});

Deno.test("a short page in a fixed shell with a wall text in the page flow is never hidden", () => {
  // No box over the page: the notice is a plain block inside the app root.
  const note = el("div", { rect: [100, 300, 800, 100], text: WALL });
  const shell = el("div", { css: { position: "fixed" }, rect: [0, 0, 1000, 800] }, [el("nav", { rect: [0, 0, 1000, 60], text: "Home News" }), el("main", { rect: [0, 60, 1000, 700], text: "A short page." }, [note])]);
  const p = page([shell]);
  assert(p.guard.sweep() === 0 && p.guard.edits.length === 0, "a box that holds <main> or <nav> is a page shell");
});

Deno.test("a wall keeps its own frame: the outer box with the same text is the one hidden", () => {
  const inner = el("div", { css: { position: "absolute", zIndex: "10" }, rect: [200, 150, 600, 500], text: WALL });
  const outer = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [0, 0, 1000, 800] }, [inner]);
  const p = page([article(), outer]);
  assert(p.guard.sweep() === 1 && hidden(outer) && !hidden(inner), "outer box");
});

Deno.test("a cover with content is not an empty cover", () => {
  for (const tag of ["video", "iframe", "img", "canvas"]) {
    const cover = el("div", { css: { position: "fixed", zIndex: "999" }, rect: [0, 0, 1000, 800] }, [el(tag, { rect: [0, 0, 10, 10] })]);
    const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL });
    const p = page([article(), cover, wall]);
    assert(p.guard.sweep() === 1 && hidden(wall) && !hidden(cover), "cover with " + tag);
  }
  const frame = el("iframe", { css: { position: "fixed", zIndex: "999" }, rect: [0, 0, 1000, 800] });
  const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL });
  const p = page([article(), frame, wall]);
  assert(p.guard.sweep() === 1 && !hidden(frame), "a full-window frame is not a cover");
});

Deno.test("no cover, lock or blur is touched before a wall was hidden", () => {
  const main = article();
  main.css.filter = "blur(3px)";
  const cover = el("div", { css: { position: "fixed", zIndex: "999" }, rect: [0, 0, 1000, 800] });
  const p = page([main, cover], { bodyCss: { overflowY: "hidden" } });
  assert(p.guard.sweep() === 0 && p.guard.edits.length === 0, "nothing without a wall");
});

Deno.test("at most MAX_WALLS walls for each page", () => {
  assert(api.MAX_WALLS === 6, "limit");
  const p = page([article()]);
  let total = 0;
  for (let i = 0; i < 10; i++) {
    const wall = el("div", { css: { position: "fixed", zIndex: "1000" }, rect: [200, 150, 600, 500], text: WALL });
    wall.parentElement = p.body;
    p.body.kids.push(wall);
    total += p.guard.sweep();
  }
  assert(total === 6 && p.guard.done(), "stops at the limit: " + total);
});

Deno.test("a wall in a child frame: the box of that frame is hidden, by the same size rule", () => {
  const frame = el("iframe", { rect: [250, 200, 500, 400] });
  const box = el("div", { css: { position: "fixed", zIndex: "3000" }, rect: [0, 0, 1000, 800] }, [el("div", { rect: [250, 200, 500, 400], text: "Close" }, [frame])]);
  const p = page([article(), box], { bodyCss: { overflowY: "hidden" } });
  assert(p.guard.sweep() === 0, "the top frame cannot read the frame text");
  assert(p.guard.frameWall(frame) === true && hidden(box), "the box of the frame is hidden");
  assert(p.body.style.getPropertyValue("overflow-y") === "visible", "and the page scrolls again");
  // A frame in the page flow is not a box over the page.
  const inline = el("iframe", { rect: [100, 100, 600, 300] });
  const p2 = page([article(), inline]);
  assert(p2.guard.frameWall(inline) === false && p2.guard.edits.length === 0, "inline frame");
  // A box with much text of its own around the frame is not taken.
  const frame3 = el("iframe", { rect: [250, 200, 500, 400] });
  const shell = el("div", { css: { position: "fixed" }, rect: [0, 0, 1000, 800] }, [article(), frame3]);
  const p3 = page([shell]);
  assert(p3.guard.frameWall(frame3) === false && !hidden(shell), "page shell around a frame");
});

// ---- the wiring -------------------------------------------------------------

Deno.test("feature adblockWalls: on by default, per site, off with Allow this site and with the master switch", () => {
  const f = F.byId("adblockWalls");
  assert(f && f.default === true && f.perSite === true && f.apply === "live" && f.layer === "isolated" && !f.keepOnAllow, "registry entry");
  assert(f.sites.length === 1 && f.sites[0] === "ordinary" && f.scripts.join() === "src/cosmetic.js", "ordinary sites, in the cosmetic script");
  assert(F.resolve(undefined, undefined, "news.example").adblockWalls === true, "default on");
  assert(F.resolve({ v: 1, enabled: false, features: {} }, {}, "news.example").adblockWalls === false, "master switch off");
  assert(F.resolve({ v: 1, enabled: true, features: { adblockWalls: false } }, {}, "news.example").adblockWalls === false, "global switch off");
  assert(F.resolve({ v: 1, enabled: true, features: {} }, { "news.example": { enabled: false } }, "www.news.example").adblockWalls === false, "Allow this site");
  assert(F.resolve({ v: 1, enabled: true, features: {} }, { "news.example": { features: { adblockWalls: false } } }, "news.example").adblockWalls === false, "per-site switch");
  assert(F.resolve({ v: 1, enabled: true, features: {} }, { "other.example": { enabled: false } }, "news.example").adblockWalls === true, "another site's Allow does not count");
});

Deno.test("the wall part: off until storage says on, never on a stream site, and it adds nothing to the page", () => {
  assert(WALL_SOURCE.length > 2000 && WALL_SOURCE.includes("function startAdblockWalls()"), "the wall part is in src/cosmetic.js");
  assert(/let on = false;/.test(WALL_SOURCE) && WALL_SOURCE.includes(".adblockWalls === true"), "off until the switch reads true");
  assert(WALL_SOURCE.includes("F.isStreamHost(location.hostname)"), "stream sites are left out");
  assert(WALL_SOURCE.includes("guard.undoAll()"), "switch off puts the styles back");
  const code = WALL_SOURCE.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert(!/setAttribute|classList|className\s*=|createElement|appendChild|insertBefore|innerHTML|\.remove\(\)|removeChild/.test(code), "no attribute, class or element is added or removed");
  assert(!/fetch\(|XMLHttpRequest|sendMessage|localStorage|sessionStorage|document\.cookie/.test(code), "no network, no worker message, no page storage");
  assert((code.match(/postMessage\(/g) || []).length === 1 && code.includes('window.parent.postMessage({ [api.FRAME_MESSAGE]: 1 }, "*")'), "one message, from a child frame to its parent");
  assert(api.FRAME_MESSAGE === "gk-w1", "a neutral message name");
  const entry = manifest.content_scripts.find((e) => (e.js || []).includes("src/cosmetic.js"));
  assert(entry && !entry.world && entry.run_at === "document_start", "ISOLATED world, document_start");
  assert(entry.exclude_matches.includes("*://*.twitch.tv/*") && entry.exclude_matches.includes("*://*.youtube.com/*") && entry.exclude_matches.includes("*://*.kick.com/*"), "never on the stream sites");
});
