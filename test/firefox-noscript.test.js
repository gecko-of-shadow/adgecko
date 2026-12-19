// fx/noscript.js (firefox/src/noscript.js) shows a page's <noscript> content
// when strict script control stopped the page's scripts. A redirect for
// no-script visitors (<meta http-equiv="refresh">) must not come with it: the
// script leaves <noscript> in <head> alone for that reason, and some sites
// put the same redirect in <body>. Deno has no DOM, so the page and the
// parsed <noscript> content are small models. UNVERIFIED in a real Firefox.
import source from "../firefox/src/noscript.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// A parsed <noscript> content: the nodes in its body. A node can hold others.
function node(name, attrs = {}, children = [], contentChildren = null) {
  const n = {
    name, tagName: name.toUpperCase(), nodeName: name.toUpperCase(), attrs, children, parent: null,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    get attributes() { return Object.entries(attrs).map(([name, value]) => ({ name, value })); },
    removeAttribute(k) { delete attrs[k]; },
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((c) => c !== n); },
  };
  for (const c of children) c.parent = n;
  if (contentChildren !== null) {
    const fragRoot = { children: contentChildren };
    for (const c of contentChildren) c.parent = fragRoot;
    n.content = {
      get childNodes() { return fragRoot.children; },
      querySelectorAll: (sel) => query(fragRoot, sel),
    };
  }
  return n;
}
const all = (n) => n.children.flatMap((c) => [c].concat(all(c)));
const allWithTemplates = (n) => n.children.flatMap((c) => [c].concat(allWithTemplates(c), c.content ? c.content.childNodes.flatMap((t) => [t].concat(allWithTemplates(t))) : []));

// The selector of fx/noscript.js for elements that could run: "a, b[attr], c".
const RUNNABLE = "script, object, embed, base, iframe[srcdoc], frame, frameset";
const matchesList = (n, list) => list.split(",").map((x) => x.trim()).some((sel) => {
  const m = /^([a-z]+)(?:\[([a-z-]+)\])?$/.exec(sel);
  return m && n.name === m[1] && (!m[2] || n.getAttribute(m[2]) !== null);
});
function query(root, sel) {
  if (sel === "*") return all(root);
  if (sel === RUNNABLE) return all(root).filter((n) => matchesList(n, sel));
  assert(/^meta\b/.test(sel), "unexpected selector: " + sel);
  return all(root).filter((n) => n.name === "meta" && (!/\[http-equiv\]/.test(sel) || n.getAttribute("http-equiv") !== null));
}

async function run(parsedBody, scriptsOff = true, contentType = "text/html") {
  const shown = [];
  const noscript = { textContent: "<raw>", replaceWith(box) { shown.push(box); } };
  const body = { querySelector: (s) => (s === "noscript" ? noscript : null), querySelectorAll: (s) => (s === "noscript" ? [noscript] : []) };
  const document = {
    contentType,
    body,
    createElement: () => ({ attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(n) { this.kids.push(n); } }),
    importNode: (n) => n,
  };
  class DOMParser {
    parseFromString() {
      return {
        body: {
          get childNodes() { return parsedBody.children; },
          querySelectorAll: (sel) => query(parsedBody, sel),
        },
        querySelectorAll: (sel) => query(parsedBody, sel),
      };
    }
  }
  const browser = { runtime: { sendMessage: () => Promise.resolve({ scriptsOff }) } };
  new Function("browser", "chrome", "document", "DOMParser", source)(browser, browser, document, DOMParser);
  await tick(5);
  return shown.length ? shown[0].kids.flatMap((k) => [k].concat(all(k))).map((n) => n.name + (n.attrs["http-equiv"] ? ":" + n.attrs["http-equiv"] : "")) : null;
}

Deno.test("firefox noscript: the content is shown without a redirect (meta refresh), at any depth; other content stays", async () => {
  const content = () => node("body", {}, [
    node("meta", { "http-equiv": "refresh", content: "0; url=https://elsewhere.example/nojs" }),
    node("p"),
    node("div", {}, [node("meta", { "http-equiv": " Refresh ", content: "5" }), node("img")]),
    node("meta", { "http-equiv": "content-language", content: "en" }),
    node("meta", { name: "description" }),
  ]);
  const shown = await run(content());
  assert(shown, "the content is shown");
  assert(!shown.some((n) => /refresh/i.test(n)), "no redirect in it: " + shown.join());
  assert(shown.join() === "p,div,img,meta:content-language,meta", "the rest stays, in order: " + shown.join());
  assert((await run(content(), false)) === null, "nothing changes when the scripts were not stopped");
});

Deno.test("firefox noscript: nothing that could run is moved in: scripts, event attributes, javascript: addresses (audit 0.3.28 MEDIUM-04)", async () => {
  const img = node("img", { src: "https://cdn.example/pixel.gif", onerror: "alert(1)", ONLOAD: "x()" });
  const keepImg = node("img", { src: "data:image/png;base64,AAAA", alt: "logo" });
  const link = node("a", { href: " javascript:alert(1)", title: "t" });
  const fine = node("a", { href: "https://example.com/nojs" });
  const shown = await run(node("body", {}, [
    node("p", {}, [node("script", {}, []), img, link]),
    node("script"),
    node("iframe", { srcdoc: "<script>x()</script>" }),
    node("iframe", { src: "https://video.example/embed" }),
    node("object", { data: "x.swf" }),
    node("embed"),
    node("base", { href: "https://evil.example/" }),
    node("a", { href: "data:text/html,<script>x()</script>" }),
    keepImg,
    fine,
  ]));
  assert(shown.join() === "p,img,a,iframe,a,img,a", "kept, in order: " + shown.join());
  assert(JSON.stringify(img.attrs) === '{"src":"https://cdn.example/pixel.gif"}', "event attributes gone: " + JSON.stringify(img.attrs));
  assert(JSON.stringify(link.attrs) === '{"title":"t"}', "javascript: address gone: " + JSON.stringify(link.attrs));
  assert(keepImg.attrs.src.startsWith("data:image/") && fine.attrs.href === "https://example.com/nojs", "a data: image and a normal link stay");
});

Deno.test("firefox noscript: an XHTML document is left as it is (its <noscript> holds elements, not markup text)", async () => {
  assert((await run(node("body", {}, [node("p")]), true, "application/xhtml+xml")) === null, "nothing changes in XHTML");
});

Deno.test("firefox noscript: data:image/ is restricted to safe raster types on img[src] only", async () => {
  const svgImg = node("img", { src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" });
  const rawPngImg = node("img", { src: "data:image/png,raw" });
  const hrefImg = node("img", { href: "data:image/png;base64,AAAA" });
  const framePng = node("iframe", { src: "data:image/png;base64,AAAA" });
  const sourceWebp = node("source", { src: "data:image/webp;base64,AAAA" });
  const keepImgs = ["png", "jpeg", "jpg", "gif", "webp", "avif", "bmp", "ico"].map((t) =>
    node("img", { src: `data:image/${t};base64,AAAA` })
  );
  await run(node("body", {}, [svgImg, rawPngImg, hrefImg, framePng, sourceWebp, ...keepImgs]));
  assert(!("src" in svgImg.attrs), "data:image/svg+xml removed from img");
  assert(!("src" in rawPngImg.attrs), "data:image/png without semicolon removed");
  assert(!("href" in hrefImg.attrs), "data:image/png removed from non-src attribute");
  assert(!("src" in framePng.attrs), "data:image/png removed from iframe");
  assert(!("src" in sourceWebp.attrs), "data:image/webp removed from source");
  for (const el of keepImgs) assert("src" in el.attrs, "safe raster kept: " + el.attrs.src);
});

Deno.test("firefox noscript: template contents (including nested templates) are recursively sanitized", async () => {
  const innerSvg = node("img", { src: "data:image/svg+xml;base64,PHN2Zz4=" });
  const innerImg = node("img", { src: "data:image/png;base64,AAAA", onerror: "alert(1)" });
  const innerLink = node("a", { href: "javascript:alert(2)" });
  const innerMeta = node("meta", { "http-equiv": "refresh", content: "0;url=https://bad.example/" });
  const innerScript = node("script");
  const innerTpl = node("template", {}, [], [innerScript, innerMeta, innerSvg, innerImg, innerLink]);
  const outerScript = node("script");
  const outerLink = node("a", { href: "data:text/html,<script>1</script>" });
  const outerTpl = node("template", {}, [], [outerScript, outerLink, innerTpl]);
  const body = node("body", {}, [outerTpl]);
  await run(body);
  const remaining = allWithTemplates(body);
  assert(!remaining.some((n) => n.name === "script"), "scripts inside templates removed");
  assert(!remaining.some((n) => n.name === "meta"), "meta refresh inside template removed");
  assert(!("href" in outerLink.attrs), "data:text/html inside outer template removed");
  assert(!("src" in innerSvg.attrs), "svg data URL inside nested template removed");
  assert("src" in innerImg.attrs && !("onerror" in innerImg.attrs), "safe raster kept and onerror removed inside nested template");
  assert(!("href" in innerLink.attrs), "javascript: inside nested template removed");
});
