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
function node(name, attrs = {}, children = []) {
  const n = {
    name, attrs, children, parent: null,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    remove() { if (n.parent) n.parent.children = n.parent.children.filter((c) => c !== n); },
  };
  for (const c of children) c.parent = n;
  return n;
}
const all = (n) => n.children.flatMap((c) => [c].concat(all(c)));

async function run(parsedBody, scriptsOff = true) {
  const shown = [];
  const noscript = { textContent: "<raw>", replaceWith(box) { shown.push(box); } };
  const body = { querySelector: (s) => (s === "noscript" ? noscript : null), querySelectorAll: (s) => (s === "noscript" ? [noscript] : []) };
  const document = {
    body,
    createElement: () => ({ attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(n) { this.kids.push(n); } }),
    importNode: (n) => n,
  };
  class DOMParser {
    parseFromString() {
      return {
        body: { get childNodes() { return parsedBody.children; } },
        querySelectorAll: (sel) => {
          assert(/^meta\b/.test(sel), "only meta elements are looked for: " + sel);
          return all(parsedBody).filter((n) => n.name === "meta" && (!/\[http-equiv\]/.test(sel) || n.getAttribute("http-equiv") !== null));
        },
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
