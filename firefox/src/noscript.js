// Firefox build only: shows a page's <noscript> content when the script
// control of firefox/src/scripts.js stopped the page's scripts (strict mode).
// Firefox still counts such a page as "scripting on" (the scripts are stopped
// by a policy, not switched off), so it does not show <noscript> by itself.
// Runs at document_end in each frame; asks the background page about its own
// document only, and changes nothing when the answer is not a clear yes.
// The content is parsed as an inert document (DOMParser) and moved in as
// nodes; the page's policy (script-src 'none') still stops every script in it.
// <noscript> in <head> (a redirect or a style for no-script visitors) is left
// alone, and a redirect (<meta http-equiv="refresh">) in the content of a
// <noscript> in <body> is not moved in. UNVERIFIED in Firefox.
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  if (!api || !api.runtime || typeof api.runtime.sendMessage !== "function") return;
  if (!document.body || !document.body.querySelector("noscript")) return;
  let answer;
  try {
    answer = api.runtime.sendMessage({ source: "adgecko-fx", type: "scripts-noscript" });
  } catch {
    return;
  }
  Promise.resolve(answer).then((res) => {
    if (!res || res.scriptsOff !== true) return;
    for (const el of Array.from(document.body.querySelectorAll("noscript"))) {
      const doc = new DOMParser().parseFromString("<!DOCTYPE html><body>" + el.textContent, "text/html");
      // A redirect for no-script visitors: taken out before the content is
      // moved in (a <meta http-equiv="refresh"> works wherever it is put).
      for (const m of Array.from(doc.querySelectorAll("meta[http-equiv]"))) {
        if (/^\s*refresh\s*$/i.test(m.getAttribute("http-equiv") || "")) m.remove();
      }
      const box = document.createElement("span");
      box.setAttribute("data-adgecko-noscript", "");
      for (const n of Array.from(doc.body.childNodes)) box.appendChild(document.importNode(n, true));
      el.replaceWith(box);
    }
  }, () => {});
})();
