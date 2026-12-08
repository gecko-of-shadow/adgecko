// Live survey for the feature "adblockWalls". Not part of the extension and
// not in CI. It runs in a Playwright session (a visible Chrome, not signed
// in, no extension): the caller reads this file as text, evaluates it and
// calls the function with a Playwright `page` and options.
//   opts.sites    addresses to open (10 at most for each call is a good size)
//   opts.ref      git ref of this repository for the files under test
//   opts.walls    true: run the wall part of src/cosmetic.js in each page
//   opts.article  false: do not follow one article link from each page
//   opts.noBlock  true: no network blocks and no hide rules (a plain browser)
// It copies the packed network blocks (src/rules/general-network.json, as
// failed requests) and the generic hide rules (src/cosmetic-hide.css) into the
// pages. This is not an installed build. The wall script runs in the page
// world with a small stand-in for chrome.storage (default settings).
// Each page: load, wait, scroll, then report each box whose text names an ad
// blocker, the scroll lock, and what the wall script changed (inline
// "display: none !important" and friends).
(async (page, opts) => {
  opts = opts || {};
  const browser = page.context().browser();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const raw = "https://raw.githubusercontent.com/gecko-of-shadow/adgecko/" + (opts.ref || "main") + "/";
  const get = async (u) => {
    const r = await ctx.request.get(u);
    if (!r.ok()) throw new Error(u + " " + r.status());
    return await r.text();
  };
  const out = { nBlocked: 0, results: [] };
  try {
    const rules = JSON.parse(await get(raw + "src/rules/general-network.json"));
    const css = opts.noBlock ? "" : await get(raw + "src/cosmetic-hide.css");
    const byDom = new Map();
    for (const r of rules) {
      for (const d of (r.condition.requestDomains || [])) {
        let a = byDom.get(d);
        if (!a) byDom.set(d, a = []);
        a.push(r);
      }
    }
    const under = (h, d) => h === d || h.endsWith("." + d);
    const site = (h) => h.split(".").slice(-2).join(".");
    const TYPES = { document: "main_frame", stylesheet: "stylesheet", image: "image", media: "media", font: "font", script: "script", xhr: "xmlhttprequest", fetch: "xmlhttprequest", websocket: "websocket", ping: "ping", other: "other" };
    const blocked = (url, type, init) => {
      let h;
      try {
        h = new URL(url).hostname;
      } catch {
        return false;
      }
      let best = null;
      for (let d = h; d; d = d.includes(".") ? d.slice(d.indexOf(".") + 1) : "") {
        for (const r of (byDom.get(d) || [])) {
          const c = r.condition;
          if (c.excludedRequestDomains && c.excludedRequestDomains.some((x) => under(h, x))) continue;
          if (c.initiatorDomains && !(init && c.initiatorDomains.some((x) => under(init, x)))) continue;
          if (c.excludedInitiatorDomains && init && c.excludedInitiatorDomains.some((x) => under(init, x))) continue;
          if (c.resourceTypes ? !c.resourceTypes.includes(type) : (type === "main_frame" && !c.excludedResourceTypes)) continue;
          if (c.excludedResourceTypes && c.excludedResourceTypes.includes(type)) continue;
          if (c.domainType) {
            const third = !init || site(init) !== site(h);
            if ((c.domainType === "thirdParty") !== third) continue;
          }
          if (!best || r.priority > best.priority || (r.priority === best.priority && r.action.type !== "block")) best = r;
        }
      }
      return !!best && best.action.type === "block";
    };
    if (!opts.noBlock) {
      await ctx.route("**/*", (route) => {
        const req = route.request();
        let type = TYPES[req.resourceType()] || "other";
        let init = null;
        try {
          const f = req.frame();
          if (type === "main_frame" && f.parentFrame()) type = "sub_frame";
          const u = (type === "sub_frame" ? f.parentFrame() : f).url();
          init = /^https?:/.test(u) ? new URL(u).hostname : null;
        } catch {
          // a request with no frame
        }
        if (type !== "main_frame" && blocked(req.url(), type, init)) {
          out.nBlocked++;
          return route.abort("blockedbyclient");
        }
        return route.continue();
      });
    }
    // Sound off, and the generic hide rules.
    await ctx.addInitScript({ content: `(() => { try { const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { try { this.muted = true; } catch {} return p.apply(this, arguments); }; } catch {}
      const css = ${JSON.stringify(css)}; if (!css) return; const add = () => { if (!document.documentElement) return false; const s = document.createElement("style"); s.textContent = css; document.documentElement.appendChild(s); return true; };
      if (!add()) { const mo = new MutationObserver(() => { if (add()) mo.disconnect(); }); mo.observe(document, { childList: true }); } })();` });
    if (opts.walls) {
      const features = await get(raw + "src/settings/features.js");
      // The wall part of src/cosmetic.js (from its install function to the end).
      const cosmetic = await get(raw + "src/cosmetic.js");
      const at = cosmetic.indexOf("function installAdblockWalls(");
      if (at < 0) throw new Error("installAdblockWalls is not in src/cosmetic.js");
      const walls = cosmetic.slice(at);
      const shim = "const chrome = { storage: { local: { get: (k, cb) => setTimeout(() => cb({}), 0) }, onChanged: { addListener() {} } }, runtime: {} };";
      // The survey reads the script's own list of changes through this hook.
      const hooked = walls.replace("const guard = api.makeGuard(", "const guard = window.__wallGuard = api.makeGuard(");
      if (hooked === walls) throw new Error("the hook place in src/cosmetic.js is gone");
      await ctx.addInitScript({ content: `(() => { ${shim}\n${features}\n${hooked}\n})();` });
    }
    const scan = () => {
      const RE = /ad[\s-]?block|ads?[\s-]blocker|blocking ads|ads? (are|is|being) blocked|werbeblocker|blocking software|bloqueur|bloqueador/i;
      const hits = [];
      const seen = new Set();
      const walk = (root) => {
        const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        let n;
        while ((n = tw.nextNode())) {
          if (n.nodeType === 1) {
            if (n.shadowRoot) walk(n.shadowRoot);
            continue;
          }
          const t = n.nodeValue;
          if (!t || t.length < 8 || t.length > 2000 || !RE.test(t)) continue;
          const p = n.parentElement;
          if (!p || /^(script|style|noscript|template|textarea|title)$/i.test(p.localName)) continue;
          const r = p.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const cs = getComputedStyle(p);
          if (cs.visibility === "hidden" || cs.display === "none") continue;
          let a = p;
          let pos = null;
          while (a && a.nodeType === 1) {
            const c = getComputedStyle(a);
            if (c.position === "fixed" || c.position === "sticky" || (c.position === "absolute" && +c.zIndex > 100)) {
              pos = a;
              break;
            }
            a = a.parentElement || (a.getRootNode() && a.getRootNode().host);
          }
          const box = pos || p;
          if (seen.has(box)) continue;
          seen.add(box);
          const br = box.getBoundingClientRect();
          hits.push({ t: t.trim().slice(0, 140), el: box.localName + (box.id ? "#" + box.id : "") + "." + String(typeof box.className === "string" ? box.className : "").slice(0, 60), pos: pos ? getComputedStyle(pos).position : "", rect: [br.x | 0, br.y | 0, br.width | 0, br.height | 0], len: (box.innerText || "").length });
        }
      };
      walk(document.documentElement);
      // What the wall script changed (its own list; see the hook above).
      const changed = [];
      const g = window.__wallGuard;
      for (const c of (g ? g.edits : [])) {
        const e = c.el;
        if (changed.length < 8) changed.push(c.prop + " " + e.localName + "." + String(typeof e.className === "string" ? e.className : "").slice(0, 40) + ": " + (e.localName === "html" || e.localName === "body" ? "" : (e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160)));
      }
      const h = getComputedStyle(document.documentElement);
      const b = document.body ? getComputedStyle(document.body) : {};
      const res = { ov: [h.overflowY, b.overflowY, b.position].join("/"), sh: document.documentElement.scrollHeight, y: scrollY | 0 };
      if (hits.length) res.hits = hits.slice(0, 4);
      if (changed.length) res.changed = changed;
      return res;
    };
    const pickArticle = () => {
      let best = null;
      const own = location.hostname.split(".").slice(-2).join(".");
      for (const a of document.querySelectorAll("a[href]")) {
        let u;
        try {
          u = new URL(a.href);
        } catch {
          continue;
        }
        if (u.hostname.split(".").slice(-2).join(".") !== own) continue;
        const p = u.pathname;
        const dashes = (p.match(/-/g) || []).length;
        const score = dashes * 3 + p.length / 10 + (/\d{4,}/.test(p) ? 5 : 0);
        if (p.length > 30 && dashes >= 3 && (!best || score > best.s)) best = { s: score, h: u.href };
      }
      return best && best.h;
    };
    const visit = async (p, u, res) => {
      await p.goto(u, { waitUntil: "domcontentloaded", timeout: 30000 });
      await p.waitForTimeout(opts.wait || 9000);
      await p.mouse.wheel(0, 1600).catch(() => {});
      await p.waitForTimeout(2500);
      const fr = [];
      for (const f of p.frames()) {
        try {
          const s = await Promise.race([f.evaluate(scan), new Promise((r) => setTimeout(() => r(null), 5000))]);
          if (!s) continue;
          if (f === p.mainFrame()) Object.assign(res, s);
          else if (s.hits) fr.push({ f: f.url().slice(0, 60), hits: s.hits });
        } catch {
          // a frame that went away
        }
      }
      if (fr.length) res.frames = fr.slice(0, 3);
    };
    const one = async (u) => {
      const p = await ctx.newPage();
      const res = { u };
      try {
        await visit(p, u, res);
        if (opts.article !== false) {
          const a = await p.evaluate(pickArticle).catch(() => null);
          if (a) {
            res.art = { u: a.slice(0, 110) };
            await visit(p, a, res.art);
          }
        }
      } catch (e) {
        res.err = String(e.message || e).slice(0, 100);
      }
      await p.close().catch(() => {});
      out.results.push(res);
    };
    const queue = (opts.sites || []).slice();
    const worker = async () => {
      while (queue.length) await one(queue.shift());
    };
    await Promise.all(Array.from({ length: opts.workers || 5 }, worker));
  } catch (e) {
    out.err = String((e && e.stack) || e).slice(0, 300);
  }
  await ctx.close().catch(() => {});
  return JSON.stringify(out);
})
