// Firefox build only: shows a page's <noscript> content when the script
// control of firefox/src/scripts.js stopped the page's scripts (strict mode).
// Firefox still counts such a page as "scripting on" (the scripts are stopped
// by a policy, not switched off), so it does not show <noscript> by itself.
// Runs at document_end in each frame; asks the background page about its own
// document only, and changes nothing when the answer is not a clear yes.
// The content is parsed as an inert document (DOMParser) and moved in as
// nodes. The background page says yes only for a document that got the
// policy header (script-src 'none'), which stops every script in it; on top
// of that, script elements, event attributes (onerror=...) and javascript:
// addresses are taken out before the nodes are moved in (audit of 0.3.28,
// MEDIUM-04). Only an HTML document: in XHTML the <noscript> holds elements,
// not markup text.
// <noscript> in <head> (a redirect or a style for no-script visitors) is left
// alone, and a redirect (<meta http-equiv="refresh">) in the content of a
// <noscript> in <body> is not moved in. UNVERIFIED in Firefox.
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  if (!api || !api.runtime || typeof api.runtime.sendMessage !== "function") return;
  if (document.contentType !== "text/html") return;
  if (!document.body || !document.body.querySelector("noscript")) return;
  let answer;
  try {
    answer = api.runtime.sendMessage({ source: "adgecko-fx", type: "scripts-noscript" });
  } catch {
    return;
  }
  const RUNNABLE_SEL = "script, object, embed, base, iframe[srcdoc], frame, frameset";
  const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|ico);/;
  const MAX_TEMPLATE_DEPTH = 32;
  function sanitizeRoot(container, depth = 0) {
    // A redirect for no-script visitors: taken out before the content is
    // moved in (a <meta http-equiv="refresh"> works wherever it is put).
    for (const m of Array.from(container.querySelectorAll("meta[http-equiv]"))) {
      if (/^\s*refresh\s*$/i.test(m.getAttribute("http-equiv") || "")) m.remove();
    }
    // Nothing that could run: script elements and the like, event
    // attributes, javascript: addresses, frames with their own text.
    for (const x of Array.from(container.querySelectorAll(RUNNABLE_SEL))) x.remove();
    for (const x of Array.from(container.querySelectorAll("*"))) {
      const tag = String(x.tagName || x.nodeName || "").toLowerCase();
      for (const a of Array.from(x.attributes)) {
        const name = a.name.toLowerCase();
        const value = String(a.value || "").replace(/[\u0000-\u0020]/g, "").toLowerCase();
        const safeDataImg = tag === "img" && name === "src" && SAFE_DATA_IMAGE_RE.test(value);
        if (name.startsWith("on") || name === "srcdoc" || (/^(?:javascript|vbscript|data):/.test(value) && !safeDataImg)) x.removeAttribute(a.name);
      }
      if (tag === "template" && x.content && typeof x.content.querySelectorAll === "function") {
        if (depth >= MAX_TEMPLATE_DEPTH) x.remove();
        else sanitizeRoot(x.content, depth + 1);
      }
    }
  }
  Promise.resolve(answer).then((res) => {
    if (!res || res.scriptsOff !== true) return;
    for (const el of Array.from(document.body.querySelectorAll("noscript"))) {
      const doc = new DOMParser().parseFromString("<!DOCTYPE html><body>" + el.textContent, "text/html");
      sanitizeRoot(doc.body, 0);
      const box = document.createElement("span");
      box.setAttribute("data-adgecko-noscript", "");
      for (const n of Array.from(doc.body.childNodes)) box.appendChild(document.importNode(n, true));
      el.replaceWith(box);
    }
  }, () => {});
})();
