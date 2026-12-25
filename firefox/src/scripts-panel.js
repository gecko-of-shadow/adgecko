// Panel of the address-bar button (firefox/src/scripts.html). Shows what the
// script control did on the page of the active tab and changes the rules of
// its site. No inline script, no innerHTML: every row is built as nodes.
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const $ = (id) => document.getElementById(id);
  const MODE_TEXT = {
    off: "All scripts run, except ads and known bad sites.",
    balanced: "This site's own scripts run. Others need your OK.",
    strict: "No script runs until you allow it.",
  };
  const WHY_TEXT = {
    page: "Scripts are controlled on websites only.",
    starting: "Adgecko is starting. Open this again in a moment.",
    stream: "Scripts are not controlled on Twitch, YouTube and Kick.",
    master: "Ad blocking is off, so all scripts run.",
    allowed: "You allowed this site, so all scripts run.",
  };
  const ALLOWED_TEXT = {
    owner: "Same owner as this site", service: "Known service", rule: "Allowed by you", tab: "Allowed for this tab", everywhere: "Allowed by you on every site",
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

  // Rows grouped by the site of the request (an allow is for a site).
  function groups(items) {
    const map = new Map();
    for (const it of items) {
      const key = it.site + (it.block ? " b" : " a");
      if (!map.has(key)) map.set(key, { site: it.site, block: it.block, reason: it.reason, group: it.group, hosts: new Set(), docs: new Set(), scripts: 0, frames: 0 });
      const g = map.get(key);
      g.hosts.add(it.host);
      if (it.type === "sub_frame") g.frames += it.n;
      else if (it.type !== "inline") g.scripts += it.n;
      if (it.doc && current && it.doc !== current.top) g.docs.add(it.doc);
    }
    return Array.from(map.values()).sort((a, b) => a.site.localeCompare(b.site));
  }

  // The line under the name: what of the site is on the page, or why it runs.
  function describe(g) {
    if (!g.block) return (ALLOWED_TEXT[g.reason] || "Allowed") + (g.reason === "service" && g.group ? ": " + g.group : "");
    if (g.reason === "strict-own") return "This site's own scripts";
    const count = (n, what) => (n ? [n + " " + what + (n === 1 ? "" : "s")] : []);
    return count(g.scripts, "script").concat(count(g.frames, "embedded frame")).join(" and ") + (g.reason === "your-block" ? ", blocked by you" : "");
  }

  // Seen with the mouse on the row: the single hosts, and the frame they are in.
  function detail(g) {
    const hosts = Array.from(g.hosts);
    const parts = hosts.length > 1 || hosts[0] !== g.site ? [hosts.join(", ")] : [];
    if (g.docs.size) parts.push("in a frame of " + Array.from(g.docs).join(", "));
    return parts.join(" ");
  }

  async function change(c, said, li) {
    const list = li && li.parentNode;
    const place = list ? Array.from(list.children).indexOf(li) : -1;
    const res = await send({ type: "scripts-change", change: c, tabId: tab.id, url: tab.url });
    if (!res || !res.ok) {
      $("status").textContent = "Not saved: " + (res && res.error ? res.error : "no answer");
      return;
    }
    changed = true;
    render(res.view);
    if (!li) return;
    $("said").textContent = said + " Reload the page to use it.";
    // The row left its list, and the keyboard with it: on to the next row, then to the reload.
    const next = list.children[Math.min(place, list.children.length - 1)];
    ((next && next.querySelector("button")) || $("reload")).focus();
  }

  function row(g) {
    const li = el("li");
    li.title = detail(g);
    li.appendChild(el("span", g.site, "name"));
    if (g.reason === "list") return li;
    li.appendChild(el("span", describe(g), "what"));
    const site = current.site;
    const add = (text, c, said) => {
      const b = el("button", text, "secondary small");
      b.type = "button";
      b.setAttribute("aria-label", text + ": " + g.site);
      b.addEventListener("click", () => change(Object.assign({}, c, { site, host: g.site }), g.site + " " + said, li));
      li.appendChild(b);
    };
    const undo = (scope) => add("Undo", Object.assign({ op: "forget", scope }, scope === "tab" ? { tabId: tab.id } : {}), "is back to the rule of this site.");
    if (g.block) {
      add("Allow", { op: "allow" }, "is allowed.");
      add("This tab", { op: "allow", scope: "tab", tabId: tab.id }, "is allowed for this tab.");
      if (g.reason === "your-block") undo("everywhere");
    } else if (g.reason === "rule") {
      undo("site");
    } else if (g.reason === "everywhere" || g.reason === "tab") {
      undo(g.reason);
    } else {
      add("Block", { op: "block" }, "is blocked.");
    }
    return li;
  }

  function fill(listId, titleId, title, list) {
    $(listId).replaceChildren(...list.map(row));
    $(titleId).textContent = title + " (" + list.length + ")";
  }

  function render(v) {
    current = v;
    $("host").textContent = v.top || "";
    $("host").hidden = !v.top;
    $("status").textContent = v.why ? WHY_TEXT[v.why] || "" : "";
    $("control").hidden = !!v.why || !v.site;
    $("default-label").textContent = "Default (" + v.defaultMode + ")";
    for (const r of document.querySelectorAll("input[name=mode]")) r.checked = r.value === (v.siteMode || "default");
    $("mode-note").textContent = MODE_TEXT[v.mode] || "";
    const all = groups(v.items || []);
    const blocked = all.filter((g) => g.block && g.reason !== "list");
    const allowed = all.filter((g) => !g.block && g.reason !== "own" && g.reason !== "off");
    const lists = all.filter((g) => g.reason === "list");
    fill("blocked", "blocked-title", "Blocked", blocked);
    fill("allowed", "allowed-title", "Allowed", allowed);
    fill("lists", "lists-title", "Blocked by the filter lists", lists);
    $("blocked-empty").hidden = blocked.length > 0;
    // With "off" there is nothing to allow here, whatever this load of the page did.
    $("blocked-card").hidden = v.mode === "off";
    $("allowed-fold").hidden = v.mode === "off" || !allowed.length;
    $("lists-fold").hidden = !lists.length;
    $("reload").hidden = !changed && !v.stale;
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
