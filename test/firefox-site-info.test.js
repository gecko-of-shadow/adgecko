// What the popup learns about a page (the worker's siteInfo) must be the same in
// Firefox and in Chrome. Firefox gives the script files of the manifest as full
// moz-extension:// addresses. The worker compared them with "src/...", found no
// page script, and so the popup greyed out "Fix this site" on every site, never
// showed the "Allow pop-ups" card, and called YouTube, Twitch and Kick a page
// without ad scripts (seen in Firefox 162, 2026-12-23).
import { loadFirefoxBackground, settle } from "./fixtures/fake-firefox.js";
import { loadWorker, settle as settleChrome } from "./fixtures/fake-chrome-worker.js";

function assert(c, l) { if (!c) throw new Error(l); }
const ask = (w, host) => w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://" + host });
const ids = (info) => info.features.map((f) => f.id);

Deno.test("firefox site info: the page features of an ordinary site are listed, so Fix this site can be pressed", async () => {
  const w = loadFirefoxBackground({});
  await settle();
  const info = await ask(w, "news.example");
  for (const id of ["cosmetic", "guardClipboard", "guardPopups"]) assert(ids(info).includes(id), id + " is missing: " + ids(info));
});

Deno.test("firefox site info: every kind of site gets the same answer as in Chrome", async () => {
  const firefox = loadFirefoxBackground({});
  const chrome = loadWorker({});
  await settle();
  await settleChrome();
  for (const host of ["news.example", "www.youtube.com", "studio.youtube.com", "music.youtube.com", "www.twitch.tv", "kick.com"]) {
    const [a, b] = [await ask(firefox, host), await ask(chrome, host)];
    assert(JSON.stringify(ids(a)) === JSON.stringify(ids(b)), host + ": Firefox " + ids(a) + " | Chrome " + ids(b));
    assert(a.limited === b.limited, host + ": limited " + a.limited + " | " + b.limited);
  }
});
