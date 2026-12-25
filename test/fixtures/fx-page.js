// Runs a page of the Firefox build (firefox/src/) with its own script on a small
// model: one element for each id of its HTML, the radio buttons, the elements that
// the script makes, the keyboard focus, and a `browser` that answers as given.
import { element, settle } from "./settings-page.js";

const read = (name) => Deno.readTextFileSync(new URL("../../firefox/src/" + name, import.meta.url));

// answer(message): what the background page says. permissions: for access.html.
export async function openFxPage(html, script, { answer = () => undefined, tab = { id: 7, url: "https://news.example/" }, permissions = null } = {}) {
  const p = { sent: [], reloaded: [], opened: [], closed: 0, el: {} };
  const document = { activeElement: null, createElement: (tag) => element(tag, document) };
  const radios = [];
  const page = read(html);
  for (const m of page.matchAll(/<([a-z0-9]+)\b([^>]*)>([^<]*)/g)) {
    const attr = (name) => (new RegExp("\\b" + name + '="([^"]*)"').exec(m[2]) || [])[1];
    if (!attr("id") && m[1] !== "input") continue;
    const e = element(m[1], document);
    e.id = attr("id") || "";
    e.type = attr("type") || "";
    e.value = attr("value") || "";
    e.hidden = /\shidden\b/.test(m[2]);
    e.checked = /\schecked\b/.test(m[2]);
    e.textContent = m[3].trim();
    // As in the browser: a heading takes the focus only with a tabindex.
    if (!/^(?:button|input|summary|textarea|select|a)$/.test(m[1]) && attr("tabindex") === undefined) e.focus = () => {};
    if (attr("data-lit")) e.dataset.lit = attr("data-lit");
    if (attr("data-mark")) e.dataset.mark = attr("data-mark");
    if (e.id) p.el[e.id] = e;
    if (attr("name") === "mode") radios.push(e);
  }
  document.getElementById = (id) => p.el[id] || null;
  document.querySelectorAll = (q) => { if (q !== "input[name=mode]") throw new Error("not in the model: " + q); return radios; };
  const browser = {
    runtime: {
      getURL: (path) => "moz-extension://x/" + path,
      sendMessage(m) { p.sent.push(m); return new Promise((r) => setTimeout(() => r(structuredClone(answer(m))), 0)); },
    },
    tabs: { query: async () => (tab ? [tab] : []), reload(id) { p.reloaded.push(id); }, create({ url }) { p.opened.push(url); } },
    ...(permissions ? { permissions } : {}),
  };
  const window = { close() { p.closed++; } };
  new Function("document", "browser", "window", read(script))(document, browser, window);
  await settle();
  return Object.assign(p, {
    document, page,
    // The rows of a list: [name, what stands under it, the words on its buttons].
    rows: (id) => p.el[id].children.map((li) => {
      const parts = li.children;
      return { li, name: parts[0].textContent, what: parts.filter((c) => c.tag === "span").slice(1).map((c) => c.textContent).join(""), buttons: parts.filter((c) => c.tag === "button") };
    }),
    radio: (value) => radios.find((r) => r.value === value),
    async pick(value) { for (const r of radios) r.checked = r.value === value; await p.radio(value).fire("change"); await settle(); },
    async press(e) { e.focus(); await e.fire("click"); await settle(); },
    // Every word a person can see, without the closed folds' lists.
    shown: (id) => !p.el[id].hidden,
  });
}
