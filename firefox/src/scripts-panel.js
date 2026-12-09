// Panel of the address-bar button (firefox/src/scripts.html). Shows what the
// script control did on the page of the active tab and changes the rules of
// its site. No inline script, no innerHTML: every row is built as nodes.
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const $ = (id) => document.getElementById(id);
  const MODE_TEXT = {
    off: "Off: every script runs.",
    balanced: "Balanced: this site's own scripts run; scripts and frames of other sites need your allow.",
    strict: "Strict: no script runs until you allow it, also not this site's own.",
  };
  const WHY_TEXT = {
    page: "Script control works on websites only.",
    starting: "Adgecko is starting. Open this again in a moment.",
    stream: "Twitch, YouTube and Kick have their own handlers. Script control does not act here.",
    master: "Adgecko is switched off.",
    allowed: "You allowed this site in Adgecko, so script control does not act here.",
  };
  const REASON_TEXT = {
    own: "this site", owner: "same owner", service: "known service", rule: "your allow", tab: "allowed for this tab",
    everywhere: "allowed everywhere", "your-block": "your block", "strict-own": "this site (strict)", blocked: "another site", list: "filter lists",
  };
  let tab = null;
  let current = null;
  let changed = false;

  function send(msg) {
    return api.runtime.sendMessage(Object.assign({ source: "adgecko-fx" }, msg));
  }

  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function button(text, cls, onClick) {
    const b = el("button", text, cls);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  // Rows grouped by the site of the request (an allow is for a site).
  function groups(items) {
    const map = new Map();
    for (const it of items) {
      const key = it.site + (it.block ? " b" : " a");
      if (!map.has(key)) map.set(key, { site: it.site, block: it.block, reason: it.reason, group: it.group, hosts: new Set(), types: new Set(), docs: new Set(), n: 0 });
      const g = map.get(key);
      g.hosts.add(it.host);
      g.types.add(it.type === "sub_frame" ? "frame" : it.type === "inline" ? "the page's own scripts" : "script");
      if (it.doc && current && it.doc !== current.top) g.docs.add(it.doc);
      g.n += it.n;
    }
    return Array.from(map.values()).sort((a, b) => a.site.localeCompare(b.site));
  }

  function describe(g) {
    const parts = [Array.from(g.types).join(" and ") + (g.n > 1 ? ", " + g.n + " requests" : "")];
    if (g.hosts.size > 1 || !g.hosts.has(g.site)) parts.push(Array.from(g.hosts).join(", "));
    if (g.docs.size) parts.push("in a frame of " + Array.from(g.docs).join(", "));
    const reason = REASON_TEXT[g.reason] || g.reason;
    parts.push(g.reason === "service" && g.group ? reason + " (" + g.group + ")" : reason);
    return parts.join(" · ");
  }

  async function change(c) {
    const res = await send({ type: "scripts-change", change: c, tabId: tab.id, url: tab.url });
    if (!res || !res.ok) {
      $("status").textContent = "Not saved: " + (res && res.error ? res.error : "no answer");
      return;
    }
    changed = true;
    render(res.view);
  }

  function row(g) {
    const li = el("li");
    const what = el("span", g.site, "what");
    what.appendChild(el("span", describe(g), "why"));
    li.appendChild(what);
    const site = current.site;
    if (g.reason === "list") return li;
    if (g.block) {
      li.appendChild(button("Allow", "primary", () => change({ op: "allow", site, host: g.site })));
      li.appendChild(button("For this tab", "secondary", () => change({ op: "allow", scope: "tab", site, host: g.site, tabId: tab.id })));
      if (g.reason === "your-block") li.appendChild(button("Undo", "secondary", () => change({ op: "forget", site, host: g.site, scope: "everywhere" })));
    } else if (g.reason === "rule" || g.reason === "everywhere") {
      li.appendChild(button("Undo", "secondary", () => change({ op: "forget", site, host: g.site, scope: g.reason === "everywhere" ? "everywhere" : "site" })));
    } else if (g.reason !== "off" && g.reason !== "tab") {
      li.appendChild(button("Block", "secondary", () => change({ op: "block", site, host: g.site })));
    }
    return li;
  }

  function fill(listId, emptyId, list) {
    const ul = $(listId);
    ul.replaceChildren(...list.map(row));
    if (emptyId) $(emptyId).hidden = list.length > 0;
  }

  function render(v) {
    current = v;
    $("host").textContent = v.top || "";
    $("status").textContent = v.why ? WHY_TEXT[v.why] || "" : "";
    const off = !!v.why;
    $("modes").disabled = off || !v.site;
    $("default-label").textContent = "Default (" + v.defaultMode + ")";
    for (const r of document.querySelectorAll("input[name=mode]")) r.checked = r.value === (v.siteMode || "default");
    $("mode-note").textContent = off ? "" : MODE_TEXT[v.mode] || "";
    const items = v.items || [];
    const all = groups(items);
    fill("blocked", "blocked-empty", all.filter((g) => g.block && g.reason !== "list"));
    fill("allowed", "allowed-empty", all.filter((g) => !g.block && g.reason !== "own" && g.reason !== "off"));
    const lists = all.filter((g) => g.reason === "list");
    fill("lists", null, lists);
    $("lists-title").textContent = "Blocked by the filter lists (" + lists.length + ")";
    $("reload").hidden = !changed;
  }

  async function init() {
    const tabsFound = await api.tabs.query({ active: true, currentWindow: true });
    tab = tabsFound && tabsFound[0];
    if (!tab) return;
    render(await send({ type: "scripts-view", tabId: tab.id, url: tab.url }));
  }

  for (const r of document.querySelectorAll("input[name=mode]")) {
    r.addEventListener("change", () => {
      if (!r.checked || !current || !current.site) return;
      change({ op: "site-mode", site: current.site, mode: r.value === "default" ? null : r.value });
    });
  }
  $("reload").addEventListener("click", () => {
    if (tab) api.tabs.reload(tab.id);
    window.close();
  });
  $("settings").addEventListener("click", () => {
    api.tabs.create({ url: api.runtime.getURL("fx/scripts-settings.html") });
    window.close();
  });
  init().catch((e) => { $("status").textContent = "Error: " + (e && e.message ? e.message : String(e)); });
})();
