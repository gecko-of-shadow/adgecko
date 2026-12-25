// Settings page of the script control (firefox/src/scripts-settings.html).
// No inline script, no innerHTML.
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const $ = (id) => document.getElementById(id);
  const send = (msg) => api.runtime.sendMessage(Object.assign({ source: "adgecko-fx" }, msg));
  const MODE_NAME = { off: "Off", balanced: "Balanced", strict: "Strict" };

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  async function change(c) {
    const res = await send({ type: "scripts-change", change: c });
    const saved = !!res && res.ok;
    $("status").textContent = saved ? "" : "Not saved: " + (res && res.error ? res.error : "no answer");
    if (!saved) return null;
    render(res.config);
    return res.config;
  }

  // A row: the name, what holds for it, and Remove when it can be removed (the
  // change that does it, and the heading for the keyboard after the last row).
  function line(name, what, remove, heading) {
    const li = el("li");
    li.appendChild(el("span", name, "name"));
    li.appendChild(el("span", what, "what"));
    if (!remove) return li;
    const b = el("button", "Remove", "secondary small");
    b.type = "button";
    b.setAttribute("aria-label", "Remove: " + name);
    b.addEventListener("click", async () => {
      const list = li.parentNode;
      const place = Array.from(list.children).indexOf(li);
      if (!await change(remove)) return;
      const next = list.children[Math.min(place, list.children.length - 1)];
      ((next && next.querySelector("button")) || $(heading)).focus();
    });
    li.appendChild(b);
    return li;
  }

  function render(cfg) {
    for (const r of document.querySelectorAll("input[name=mode]")) r.checked = r.value === cfg.mode;
    const sites = Object.entries(cfg.sites || {}).sort((a, b) => a[0].localeCompare(b[0]));
    $("sites").replaceChildren(...sites.map(([s, e]) => {
      const parts = [];
      if (e.mode) parts.push(MODE_NAME[e.mode] || e.mode);
      if (e.allow && e.allow.length) parts.push("Allowed: " + e.allow.join(", "));
      if (e.block && e.block.length) parts.push("Blocked: " + e.block.join(", "));
      return line(s, parts.join(". "), { op: "forget-site", site: s }, "sites-title");
    }));
    $("sites-empty").hidden = sites.length > 0;
    const every = (cfg.allowEverywhere || []).map((h) => [h, "Allowed"]).concat((cfg.blockEverywhere || []).map((h) => [h, "Blocked"]));
    $("everywhere").replaceChildren(...every.map(([h, what]) => line(h, what, { op: "forget", host: h, scope: "everywhere", exact: true }, "everywhere-title")));
    $("everywhere-empty").hidden = every.length > 0;
  }

  for (const r of document.querySelectorAll("input[name=mode]")) {
    r.addEventListener("change", () => { if (r.checked) change({ op: "default-mode", mode: r.value }); });
  }
  $("file").addEventListener("change", async () => {
    const f = $("file").files && $("file").files[0];
    if (f) $("paste").value = await f.text();
  });
  // The last import's additions, for "Undo this import".
  let lastImport = null;
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

  function showImport(r) {
    const allow = Array.isArray(r.addedAllow) ? r.addedAllow : [];
    const block = Array.isArray(r.addedBlock) ? r.addedBlock : [];
    const samples = Array.isArray(r.skippedSamples) ? r.skippedSamples : [];
    const from = r.format === "noscript" ? "From the NoScript backup: " : "From the list: ";
    const parts = [plural(allow.length, "site", "sites") + " now allowed everywhere", plural(block.length, "site", "sites") + " blocked everywhere"];
    let text = from + parts.join(", ") + ".";
    if (r.unchanged) text += " " + plural(r.unchanged, "site was", "sites were") + " in your lists already.";
    if (r.kept) text += " " + plural(r.kept, "site keeps", "sites keep") + " your own choice.";
    if (r.full) text += " " + plural(r.full, "site was", "sites were") + " not added: a list holds " + r.max + " sites at most.";
    if (r.skipped) text += " " + plural(r.skipped, "entry", "entries") + " skipped.";
    $("import-result").textContent = text;
    const rows = [];
    if (allow.length) rows.push(line("Allowed everywhere", allow.join(", ")));
    if (block.length) rows.push(line("Blocked everywhere", block.join(", ")));
    if (samples.length) {
      const more = r.skipped > samples.length ? " (and " + (r.skipped - samples.length) + " more)" : "";
      rows.push(line("Skipped", samples.map((x) => x.entry + " (" + x.why + ")").join(", ") + more));
    }
    $("import-list").replaceChildren(...rows);
    lastImport = allow.length || block.length ? { allow, block } : null;
    $("import-undo").hidden = !lastImport;
    $("import-details").hidden = rows.length === 0;
  }

  $("import").addEventListener("click", async () => {
    const text = $("paste").value.trim();
    if (!text) { $("import-result").textContent = "Choose a file or paste the text first."; return; }
    const res = await send({ type: "scripts-change", change: { op: "import-noscript", text } });
    if (!res || !res.ok) {
      $("import-result").textContent = "Not imported: " + (res && res.error ? res.error : "no answer");
      $("import-details").hidden = true;
      return;
    }
    showImport(res.config.importResult || {});
    render(res.config);
  });
  $("import-undo").addEventListener("click", async () => {
    if (!lastImport) return;
    const cfg = await change({ op: "undo-import", allow: lastImport.allow, block: lastImport.block });
    if (!cfg) return;
    lastImport = null;
    $("import-undo").hidden = true;
    $("import-list").replaceChildren();
    $("import-details").hidden = true;
    $("import-result").textContent = "The import is undone.";
  });
  $("forget-tabs").addEventListener("click", async () => {
    $("tabs-said").textContent = await change({ op: "forget-tab-rules" }) ? "Done. A tab follows once it is loaded again." : "";
  });
  send({ type: "scripts-config" }).then((res) => render(res.config), (e) => { $("status").textContent = "Error: " + e.message; });
})();
