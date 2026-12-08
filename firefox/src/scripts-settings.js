// Settings page of the script control (firefox/src/scripts-settings.html).
// No inline script, no innerHTML.
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const $ = (id) => document.getElementById(id);
  const send = (msg) => api.runtime.sendMessage(Object.assign({ source: "adgecko-fx" }, msg));

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function button(text, onClick) {
    const b = el("button", text, "secondary");
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  async function change(c) {
    const res = await send({ type: "scripts-change", change: c });
    if (!res || !res.ok) {
      $("status").textContent = "Not saved: " + (res && res.error ? res.error : "no answer");
      return null;
    }
    $("status").textContent = "Saved. Reload a page to apply it there.";
    render(res.config);
    return res.config;
  }

  function line(title, detail, buttons) {
    const li = el("li");
    const what = el("span", title, "what");
    if (detail) what.appendChild(el("span", detail, "why"));
    li.appendChild(what);
    for (const b of buttons) li.appendChild(b);
    return li;
  }

  function render(cfg) {
    for (const r of document.querySelectorAll("input[name=mode]")) r.checked = r.value === cfg.mode;
    const sites = Object.entries(cfg.sites || {}).sort((a, b) => a[0].localeCompare(b[0]));
    $("sites").replaceChildren(...sites.map(([s, e]) => {
      const parts = [];
      if (e.mode) parts.push("mode " + e.mode);
      if (e.allow && e.allow.length) parts.push("allowed: " + e.allow.join(", "));
      if (e.block && e.block.length) parts.push("blocked: " + e.block.join(", "));
      return line(s, parts.join(" · "), [button("Remove", () => change({ op: "forget-site", site: s }))]);
    }));
    $("sites-empty").hidden = sites.length > 0;
    const every = (cfg.allowEverywhere || []).map((h) => [h, "allowed"]).concat((cfg.blockEverywhere || []).map((h) => [h, "blocked"]));
    $("everywhere").replaceChildren(...every.map(([h, what]) => line(h, what, [button("Remove", () => change({ op: "forget", host: h, scope: "everywhere" }))])));
    $("everywhere-empty").hidden = every.length > 0;
  }

  for (const r of document.querySelectorAll("input[name=mode]")) {
    r.addEventListener("change", () => { if (r.checked) change({ op: "default-mode", mode: r.value }); });
  }
  $("file").addEventListener("change", async () => {
    const f = $("file").files && $("file").files[0];
    if (f) $("paste").value = await f.text();
  });
  $("import").addEventListener("click", async () => {
    const text = $("paste").value.trim();
    if (!text) { $("import-result").textContent = "Choose a file or paste the text first."; return; }
    const res = await send({ type: "scripts-change", change: { op: "import-noscript", text } });
    if (!res || !res.ok) { $("import-result").textContent = "Not imported: " + (res && res.error ? res.error : "no answer"); return; }
    const r = res.config.importResult || {};
    $("import-result").textContent = "Imported: " + (r.added || 0) + " new entries (" + (r.allow || 0) + " trusted, " + (r.block || 0) + " untrusted in the file, " + (r.skipped || 0) + " skipped).";
    render(res.config);
  });
  $("forget-tabs").addEventListener("click", () => change({ op: "forget-tab-rules" }));
  send({ type: "scripts-config" }).then((res) => render(res.config), (e) => { $("status").textContent = "Error: " + e.message; });
})();
