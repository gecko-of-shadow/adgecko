// Model of the toolbar button (chrome.action), with what matters to the worker:
//   - a call with a tabId changes that tab only. A tab's own icon, title and badge
//     go away when the tab goes to another page, also on a reload; a move inside
//     the page (history.pushState) keeps them. Seen in Chromium 159, 2026-12-23.
//     leave(tabId) models that.
//   - an icon is a set of files, or pictures that the worker drew on a canvas. The
//     model canvas writes down what was drawn, so a test can say "the grey gecko
//     with a dot".
export function fakeButton({ title = "Adgecko", later = (fn) => setTimeout(fn, 1) } = {}) {
  const all = { icon: null, title, badge: "" };
  const tabs = new Map();
  const calls = [];
  const of = (o) => {
    if (o.tabId === undefined) return all;
    if (!tabs.has(o.tabId)) tabs.set(o.tabId, {});
    return tabs.get(o.tabId);
  };
  const answer = (cb, value) => (typeof cb === "function" ? void later(() => cb(value)) : Promise.resolve(value));
  const read = (key) => (o, cb) => {
    const own = tabs.get(o && o.tabId);
    return answer(cb, own && own[key] !== undefined ? own[key] : all[key]);
  };
  const write = (key, take) => (o, cb) => {
    calls.push([key, o.tabId, take(o)]);
    of(o)[key] = take(o);
    return answer(cb);
  };
  const action = {
    setIcon: write("icon", (o) => o.imageData || o.path),
    setTitle: write("title", (o) => o.title),
    getTitle: read("title"),
    setBadgeText: write("badge", (o) => o.text),
    getBadgeText: read("badge"),
    setBadgeBackgroundColor: (_o, cb) => answer(cb),
  };

  // "working", "off", "working+dot", "off+dot": what the button of a tab shows.
  function look(icon) {
    if (!icon) return "none";
    const kinds = Object.values(icon).map((v) => {
      const file = typeof v === "string" ? v : v.drawn[0] && v.drawn[0].image;
      const kind = /icon\d+-(\w+)\.png$/.exec(file || "");
      return (kind ? kind[1] : "plain") + (typeof v === "string" ? "" : v.drawn.some((d) => d.circle && d.fill) ? "+dot" : "+nothing");
    });
    return kinds.every((k) => k === kinds[0]) ? kinds[0] : kinds.join(" and ");
  }
  const own = (tabId) => tabs.get(tabId) || {};
  return {
    action,
    calls,
    leave: (tabId) => { tabs.delete(tabId); },
    look: (tabId) => look(own(tabId).icon || all.icon),
    title: (tabId) => own(tabId).title ?? all.title,
    badge: (tabId) => own(tabId).badge ?? all.badge,
    hasOwn: (tabId) => tabs.has(tabId),
  };
}

// createImageBitmap and OffscreenCanvas for the worker. The model's fetch answers
// an icon file with its own path, so a bitmap knows which file it is.
export const canvas = {
  createImageBitmap: async (blob) => ({ file: await blob.text() }),
  OffscreenCanvas: class {
    constructor(width, height) { Object.assign(this, { width, height }); }
    getContext(kind) {
      const { width, height } = this;
      const drawn = [];
      let circle = null;
      const g = {
        fillStyle: "#000000", globalCompositeOperation: "source-over", globalAlpha: 1,
        // The soft light behind the gecko: written down with its strength.
        createRadialGradient: () => ({ addColorStop() {}, light: true }),
        fillRect: () => { drawn.push({ light: g.globalAlpha }); },
        drawImage: (b) => { drawn.push({ image: b.file }); },
        beginPath: () => { circle = null; },
        arc: (x, y, r, from, to) => { circle = to - from >= 2 * Math.PI ? { x, y, r } : null; },
        fill: () => { drawn.push({ circle, fill: g.globalCompositeOperation === "destination-out" ? null : g.fillStyle }); },
        getImageData: () => ({ width, height, drawn }),
      };
      return kind === "2d" ? g : null;
    }
  },
};
