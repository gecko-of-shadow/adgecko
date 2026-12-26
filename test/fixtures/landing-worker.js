// The worker's part of "a window that opens empty and gets its address later", for
// tests of the guard alone: judgeEmpty and landedIn in src/general-background.js. A
// window is closed when the guard asked for it and another site shows up in it, in
// either order. The real worker: test/popup-guard-landing.test.js.
import "../../src/threat/psl.js";
import "../../src/settings/features.js";

const site = (h) => globalThis.GeckoPublicSuffix.registrableDomain(h);
export function landingWorker({ page, allowed = [], blocked }) {
  const tabs = []; // { w, ask, host }
  const decide = (t) => {
    if (!t.ask || !t.host || t.done) return;
    t.done = true;
    if (site(t.host) === site(page) || allowed.includes(site(t.host)) || globalThis.GeckoFeatures.WINDOW_SITES.some((d) => t.host === d || t.host.endsWith("." + d))) return;
    t.w.close();
    blocked(t.host);
  };
  return {
    asks: 0,
    opened(w) { tabs.push({ w, ask: false, host: "", done: false }); },
    judgeEmpty() {
      this.asks++;
      const t = tabs.findLast((x) => !x.ask);
      if (!t) return;
      t.ask = true;
      decide(t);
    },
    // Another website shows up in the newest empty window, or in `w`.
    land(host, w) {
      const t = w ? tabs.find((x) => x.w === w) : tabs.at(-1);
      if (!t || t.w.closed) return;
      t.host = host;
      decide(t);
    },
  };
}
