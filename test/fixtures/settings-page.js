// Runs the real src/settings.js on a small model of its page: one element for each
// id of src/settings.html, elements that the script makes, a keyboard focus, and a
// chrome.storage.local that answers later, like Chrome. Shared by the tests of the
// settings page.
import "../../src/settings/features.js";
import "../../src/general/filter-options.js";
import "../../src/threat/psl.js";
import "../../src/general/never-block-captcha.js";
import "../../src/threat/protected-hosts.js";
import "../../src/threat/compile.js";
import settingsHtml from "../../src/settings.html" with { type: "text" };
import settingsSource from "../../src/settings.js" with { type: "text" };

const TC = globalThis.GeckoThreatCompile;
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export const settle = async (n = 8) => { for (let i = 0; i < n; i++) await wait(); };

export function element(tag, doc) {
  const listeners = {};
  let text = "";
  const e = {
    tag, id: "", className: "", type: "", value: "", checked: false, disabled: false, hidden: false, tabIndex: 0,
    dataset: {}, attrs: {}, children: [], parent: null, scrolled: 0,
    get parentNode() { return this.parent; },
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : text; },
    set textContent(v) { for (const c of [...this.children]) this.removeChild(c); text = String(v); },
    append(...nodes) { for (const n of nodes) { if (n.parent) n.parent.removeChild(n); this.children.push(n); n.parent = this; } },
    appendChild(n) { this.append(n); return n; },
    replaceChildren(...nodes) { this.textContent = ""; this.append(...nodes); },
    removeChild(n) {
      this.children.splice(this.children.indexOf(n), 1);
      n.parent = null;
      // The browser takes the focus from an element that leaves the page.
      for (let f = doc.activeElement; f; f = f.parent) if (f === n) { doc.activeElement = null; break; }
      return n;
    },
    remove() { if (this.parent) this.parent.removeChild(this); },
    // By tag name only.
    querySelector(tag) { for (const c of this.children) { const hit = c.tag === tag ? c : c.querySelector(tag); if (hit) return hit; } return null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    async fire(t, extra) { return (await Promise.all((listeners[t] || []).map((fn) => fn(Object.assign({ type: t, preventDefault() {} }, extra)))))[0]; },
    focus() { if (!this.disabled && !this.hidden) doc.activeElement = this; },
    scrollIntoView() { this.scrolled++; },
    click() { this.clicked = true; },
  };
  return e;
}

// setMs: how long one write takes (the worker writes big list data at the same
// time). fail.set = true: every write fails. answer(type): the worker's reply.
export async function openSettings(stored = {}, { hash = "", setMs = 0, firefox = false, answer = () => ({ ok: true }), extra = {} } = {}) {
  const storage = structuredClone(stored);
  const changed = [];
  const sent = [];
  const fail = { set: false };
  const runtime = {
    lastError: undefined,
    getURL: (p) => (firefox ? "moz-extension" : "chrome-extension") + "://x/" + p,
    sendMessage(m, cb) { sent.push(m.type); setTimeout(() => cb(answer(m.type, storage)), 0); },
  };
  const chrome = {
    runtime,
    storage: {
      local: {
        get(keys, cb) { setTimeout(() => cb(Object.fromEntries(keys.filter((k) => k in storage).map((k) => [k, structuredClone(storage[k])]))), 0); },
        set(patch, cb) {
          setTimeout(() => {
            if (fail.set) { runtime.lastError = { message: "quota exceeded" }; cb(); runtime.lastError = undefined; return; }
            Object.assign(storage, structuredClone(patch));
            cb();
            for (const fn of changed) fn(Object.fromEntries(Object.keys(patch).map((k) => [k, {}])), "local");
          }, setMs);
        },
      },
      onChanged: { addListener(fn) { changed.push(fn); } },
    },
  };
  const document = { activeElement: null, made: [], createElement: (tag) => { const e = element(tag, document); document.made.push(e); return e; } };
  const el = {};
  for (const m of settingsHtml.matchAll(/<([a-z0-9]+)\b[^>]*?\bid="([^"]+)"[^>]*>/g)) {
    const e = el[m[2]] = element(m[1], document);
    e.id = m[2];
    e.hidden = /\shidden[\s>]/.test(m[0]);
    e.checked = /\schecked[\s>]/.test(m[0]);
    e.type = (/\btype="([^"]+)"/.exec(m[0]) || [])[1] || "";
    e.value = (/\bvalue="([^"]+)"/.exec(m[0]) || [])[1] || "";
    e.dataset.lit = (/\bdata-lit="([^"]+)"/.exec(m[0]) || [])[1];
  }
  const rootAttrs = {};
  document.getElementById = (id) => el[id] || null;
  document.documentElement = { setAttribute: (k, v) => { rootAttrs[k] = v; }, removeAttribute: (k) => { delete rootAttrs[k]; } };
  globalThis.GeckoThreatCompile = TC;
  const names = Object.keys(extra);
  new Function("document", "chrome", "location", "addEventListener", ...names, settingsSource)(document, chrome, { hash }, () => {}, ...names.map((n) => extra[n]));
  await settle();
  return {
    el, storage, document, rootAttrs, sent, fail,
    // The switch of a feature, wherever it stands.
    box: (id) => document.made.find((e) => e.dataset.feature === id),
    boxes: () => document.made.filter((e) => e.dataset.feature),
    // The rows of "Your sites": [host, what it says, the button].
    rows: () => el["site-list"].children.filter((li) => li.children.length === 3).map((li) => ({ host: li.children[0].textContent, what: li.children[1].textContent, button: li.children[2] })),
    async press(button) { await button.fire("click"); await settle(); },
    async tick(box, on) { box.checked = on; await box.fire("change"); await settle(); },
    // A write from somewhere else: the popup, the worker, another settings tab.
    async write(patch) { chrome.storage.local.set(patch, () => {}); await wait(setMs); await settle(); },
  };
}
export { settingsHtml, settingsSource, wait };
