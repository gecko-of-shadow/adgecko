// The Twitch prelude (src/twitch-vendor-prelude.js) and the first reason it
// exists: the vendored stream script asks raw.githubusercontent.com for a
// version file unless the page's localStorage holds
// twitchAdSolutions_updateCheck=false. The vendored file is frozen and is not
// changed, so the option is set by a file that runs right before it.
// The second part of the prelude, the break pool, has its own tests in
// test/twitch-break-pool.test.js.
import manifest from "../manifest.json" with { type: "json" };
import prelude from "../src/twitch-vendor-prelude.js" with { type: "text" };
import vendor from "../src/vendor/vaft.user.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l || "assertion failed"); }

const KEY = "twitchAdSolutions_updateCheck";
const CACHE = "twitchAdSolutions_updateCheckCache";

function storage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}
const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };

Deno.test("prelude: it turns the update check of the vendored script off and removes an old answer", () => {
  const ls = storage({ [CACHE]: '{"checkedAt":1,"internal":999,"version":"x"}', other: "kept" });
  new Function("localStorage", prelude)(ls);
  assert(ls.map.get(KEY) === "false", "option set");
  assert(!ls.map.has(CACHE), "old answer removed");
  assert(ls.map.get("other") === "kept" && ls.map.size === 2, "no other key is touched");
  // A second run keeps the same value (a write of the same value fires no
  // storage event). Since 0.3.29 the prelude reads no key of the page's
  // storage: it has no option there (audit of 0.3.28, MEDIUM-02).
  let reads = 0;
  const again = { ...ls, getItem: (k) => { reads++; return ls.getItem(k); } };
  new Function("localStorage", prelude)(again);
  assert(reads === 0 && ls.map.get(KEY) === "false" && ls.map.size === 2, "same value, nothing read");
});

Deno.test("prelude: a page without storage gives no error; outside the worker part it asks only Twitch, without account, from one place, and changes only window.Worker", () => {
  new Function("localStorage", prelude)(broken);
  const code = prelude.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");
  // The worker part is the function `pool`. Its own rules are in test/twitch-break-pool.test.js.
  const start = code.indexOf("  function pool(self, tag, warm) {");
  const end = code.indexOf("\n  }\n", start);
  assert(start !== -1 && end > start && code.slice(end).includes("pool.toString()"), "the worker part is one function, used as text");
  const pagePart = code.slice(0, start) + code.slice(end + 5);
  assert(!pagePart.includes("self."), "the page part has nothing of the worker part");
  assert(!/\bglobalThis\.|\bself\./.test(pagePart), "no global");
  const sets = pagePart.match(/\bwindow\.[A-Za-z]+ =[^=]/g) || [];
  assert(sets.length === 1 && sets[0].startsWith("window.Worker ="), "the only change to the page: " + sets.join());
  assert(!/\bfetch\s*\(|sendBeacon|WebSocket|\bchrome\.|\bbrowser\./.test(pagePart), "no request past the one place below, and no extension API");
  // The channels in view (prepareSeen): one place that sends, with the fetch taken at the start, never with an account.
  assert((pagePart.match(/own\.apply\(request, win, /g) || []).length === 1 && pagePart.includes('own.apply(request, win, [url, { credentials: "omit", '), "one place that sends");
  assert(!/credentials: ?"(?:include|same-origin)"|Authorization|Device-Id|Client-Integrity|document\.cookie/.test(pagePart), "no account");
  const hosts = [...new Set([...pagePart.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]))].sort();
  assert(hosts.join() === "gql.twitch.tv,usher.ttvnw.net", "its addresses: " + hosts.join());
  assert(pagePart.includes("const PLAYLIST = /^https:\\/\\/[a-z0-9.-]+\\.(?:ttvnw\\.net|live-video\\.net)\\/[^?#\\s]+\\.m3u8$/;") && pagePart.includes("if (!PLAYLIST.test(url)) throw"), "a playlist is read from Twitch's hosts only");
  const poolPart = code.slice(start, end);
  for (const same of [/"([0-9a-f]{64})"/, /"([a-z0-9]{30})"/]) assert(same.exec(pagePart)[1] === same.exec(poolPart)[1], "the same public client id and query as the worker part");
  for (const mark of poolPart.match(/const MARKS = \[(.+)\];/)[1].split(", ")) assert(pagePart.includes(mark), "the same ad marker: " + mark);
  // One synchronous read, and only of a blob: address (a text the page made itself, no network).
  // The XMLHttpRequest it uses is the one taken at document_start.
  assert((pagePart.match(/XMLHttpRequest/g) || []).length === 1 && pagePart.includes("const XHR = window.XMLHttpRequest;"), "one XMLHttpRequest, taken at the start");
  assert((pagePart.match(/new own\.XHR\(\)/g) || []).length === 1, "one request object");
  const guard = pagePart.indexOf('if (!href || !apply(own.startsWith, href, ["blob:"])) return null;');
  assert(guard !== -1 && guard < pagePart.indexOf("new own.XHR()") && pagePart.includes('apply(own.open, request, ["GET", href, false]);'), "it reads blob: addresses only");
  assert(!/\beval\s*\(|new Function|innerHTML/.test(code), "no eval and no HTML");
  // Three DOM uses. The links to channels in view, read only: their address and their place.
  // The part for a stream that stops in the background is looked at on its own: it listens to
  // the page's video, reads Twitch's player object from #root, and writes to nothing in the page.
  const from = code.indexOf("function keepPlaying(win, name)"), to = code.indexOf("function prepareSeen(win, name)");
  assert(from > 0 && to > from, "the background part");
  // The part for the label of the vendored script is looked at on its own too: it listens to
  // the player's worker and writes to that label only.
  const label = code.indexOf("function quietLabel(win, worker)"), labelEnd = code.indexOf("\n  }\n", label);
  assert(label > to && labelEnd > label, "the label part");
  const quiet = code.slice(label, labelEnd);
  assert((quiet.match(/document\.\w+\([^)]*\)/g) || []).join() === 'document.querySelectorAll(".tas-adblock-overlay")', "it takes the label only");
  assert((quiet.match(/addEventListener\("\w+"/g) || []).join() === 'addEventListener("message"' && !/fetch|XMLHttpRequest|localStorage|BroadcastChannel|postMessage|Interval|Timeout/.test(quiet), "it listens to the worker, and asks, sends and stores nothing");
  const back = code.slice(from, to), rest = code.slice(0, from) + code.slice(to, label) + code.slice(labelEnd);
  assert((back.match(/\bdoc\.\w+/g) || []).every((x) => ["doc.hidden", "doc.addEventListener", "doc.querySelector"].includes(x)) && (back.match(/doc\.querySelector\("#root"\)/g) || []).length === 1, "the background part reads the videos and the player only");
  assert(!/fetch|XMLHttpRequest|localStorage/.test(back) && (back.match(/new win\.BroadcastChannel\(name\)/g) || []).length === 1, "it loads and stores nothing, and has the page's own channel only");
  assert((rest.match(/\bdoc\.(?!hidden|querySelectorAll)/g) || []).length === 0 && (rest.match(/doc\.querySelectorAll\(/g) || []).length === 2, "the links of the cards and of the sidebar");
  // And the catch-up after a covered break reads the page's <video> elements and whether the tab is hidden,
  // and only the video it speeds up gets a speed property, removed again at the end
  // (test/twitch-break-pool.test.js, "catch-up").
  assert((rest.match(/document\.(?!hidden\b)/g) || []).length === 1 && rest.includes('win.document.querySelectorAll("video")'), "the catch-up reads the video elements");
  const defines = code.match(/Object\.defineProperty\(([a-z]+), "([A-Za-z]+)"/g) || [];
  // The background part says "ended" for one call of the vendored script's reload, and takes it back.
  assert(defines.pop() === 'Object.defineProperty(video, "ended"' && back.includes("delete video.ended;"), "the other one, for one call");
  assert(defines.length === 1 && defines[0] === 'Object.defineProperty(v, "playbackRate"' && code.includes("delete v.playbackRate;"), "one property, on the video, removed again: " + defines.join());
  // It listens on one channel of its own, with a new random name for each page; never to the page's messages.
  assert(/const tag = "gk-twitch-" \+ Math\.random\(\)/.test(pagePart) && pagePart.includes("new win.BroadcastChannel(name)") && !/addEventListener\(|window\.onmessage/.test(rest), "its own channel only");
  assert((back.match(/addEventListener\(/g) || []).length === 2 && back.includes('doc.addEventListener("visibilitychange"') && back.includes('doc.addEventListener("playing"'), "the background part hears the tab, and that a video plays");
  assert(!/core\.\w+\s*=[^=]/.test(back), "and writes nothing to Twitch's player");
  assert((back.match(/\.postMessage\(/g) || []).length === 2 && back.includes('core.postMessage("play")') && back.includes("channel.postMessage({ watch: on })"), "and sends Twitch's player one word, and the worker part whether to wake it");
  assert((pagePart.match(/\.postMessage\(/g) || []).length === 3 && pagePart.includes("channel.postMessage({ seed: list })"), "one message, to the player's worker: the kept sessions");
});

// The vendored script's own code for its label, in a small model of the page. Its Worker class
// extends the page's one and listens in its constructor, so the prelude must come after it.
async function playerPage() {
  const start = vendor.indexOf("    function adblockBannerText(data) {");
  const end = vendor.indexOf("    // Traverse React's fiber tree", start);
  assert(start !== -1 && end > start, "vendor slice for the label");
  assert(vendor.includes("if (e.data.key == 'UpdateAdBlockBanner') {") && vendor.includes("allBackupsAdLaden: streamInfo.IsShowingAd && streamInfo.AllBackupsAdLaden === true"), "the message of the vendored worker");
  const boxes = [];
  const root = { isConnected: true, querySelector: () => boxes[0] || null, appendChild: (el) => { boxes.push(el); } };
  const make = () => { const p = { textContent: "" }; return { style: {}, querySelector: (q) => (q === "p" ? p : null) }; };
  const document = { createElement: make, addEventListener() {}, querySelector: (q) => (q === ".video-player" ? root : null), querySelectorAll: (q) => (q === ".tas-adblock-overlay" ? boxes : []) };
  const update = new Function("document", "playerBufferState", "hideTwitchAdOverlays",
    "let cachedPlayerRootDiv = null, isActivelyStrippingAds = false;\n" + vendor.slice(start, end) + "\nreturn updateAdblockBanner;")(document, { isLive: true }, () => {});
  class XMLHttpRequest { open() {} overrideMimeType() {} send() {} get status() { return 200; } get responseText() { return "function hookWorkerFetch() {}"; } }
  const win = {
    Worker: class { heard = []; addEventListener(type, fn) { if (type === "message") this.heard.push(fn); } },
    Blob: class { }, URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} }, XMLHttpRequest, document, setTimeout: () => 0,
  };
  new Function("localStorage", "window", prelude)(storage(), win);
  const worker = new (class extends win.Worker {
    constructor(url) {
      super(url);
      this.addEventListener("message", (e) => { if (e.data.key == "UpdateAdBlockBanner") update(e.data); });
    }
  })("blob:https://www.twitch.tv/1");
  await Promise.resolve();
  return { box: () => boxes[0], text: () => boxes[0].querySelector("p").textContent, say: (data) => { for (const fn of worker.heard) fn({ data }); } };
}

Deno.test("the label: while an ad is kept away nothing is said in the player", async () => {
  const p = await playerPage();
  for (const more of [{}, { isMidroll: true }, { isStrippingAdSegments: true }, { activeBackupPlayerType: "embed" }]) {
    p.say({ key: "UpdateAdBlockBanner", hasAds: true, allBackupsAdLaden: false, ...more });
    assert(p.box().style.display === "block", "the vendored script shows its box: " + JSON.stringify(more));
    assert(p.box().style.visibility === "hidden", "and nobody sees it: " + JSON.stringify(more));
  }
  p.say({ key: "UpdateAdBlockBanner", hasAds: false });
  assert(p.box().style.display === "none" && p.box().style.visibility === "hidden", "after the break");
});

Deno.test("the label: while Twitch has only ads the picture stays black, and the player says why in plain words", async () => {
  const p = await playerPage();
  p.say({ key: "UpdateAdBlockBanner", hasAds: true, allBackupsAdLaden: true, isMidroll: true });
  assert(p.box().style.display === "block" && !p.box().style.visibility, "visible");
  assert(p.text() === "Only ads from Twitch right now. The stream comes back on its own.", "the text: " + p.text());
  p.say({ key: "UpdateAdBlockBanner", hasAds: true, allBackupsAdLaden: false });
  assert(p.box().style.visibility === "hidden", "a clean stream was found: quiet again");
});

Deno.test("the label: other messages and a page without the box change nothing", async () => {
  const p = await playerPage();
  p.say({ key: "PauseResumePlayer" });
  p.say({});
  assert(!p.box(), "no box, no error");
});

Deno.test("manifest: the prelude is listed right before the vendored script, in the same entry", () => {
  const entry = manifest.content_scripts.find((c) => (c.js || []).includes("src/vendor/vaft.user.js"));
  assert(entry, "Twitch entry");
  assert(JSON.stringify(entry.js) === JSON.stringify(["src/twitch-vendor-prelude.js", "src/vendor/vaft.user.js"]), "order: " + entry.js);
  assert(entry.world === "MAIN" && entry.run_at === "document_start" && entry.all_frames === true, "same world, time and frames as the vendored script");
  const others = manifest.content_scripts.filter((c) => c !== entry && (c.js || []).includes("src/twitch-vendor-prelude.js"));
  assert(others.length === 0, "listed one time");
});

// checkForUpdate is cut out of the vendored text and run with stubs.
function updateCheck(localStorage) {
  const start = vendor.indexOf("    const UpdateCheckUrl = ");
  const end = vendor.indexOf("    checkForUpdate();", start);
  assert(start !== -1 && end > start, "vendor slice for the update check");
  const calls = [];
  const fetch = (url, init) => { calls.push({ url, init }); return Promise.resolve({ status: 200, json: () => Promise.resolve({ internal: 1, version: "1" }) }); };
  const quiet = { log() {} };
  const run = new Function("localStorage", "window", "fetch", "console", "ourTwitchAdSolutionsVersion", vendor.slice(start, end) + "\nreturn checkForUpdate();");
  return run(localStorage, {}, fetch, quiet, 123).then(() => calls);
}

Deno.test("vendored update check: with the option of the prelude no request is sent; without it one request goes to raw.githubusercontent.com", async () => {
  const off = storage();
  new Function("localStorage", prelude)(off);
  assert((await updateCheck(off)).length === 0, "option set: no request");
  assert((await updateCheck(broken)).length === 0, "no storage: no request");
  const on = await updateCheck(storage());
  assert(on.length === 1 && on[0].url === "https://raw.githubusercontent.com/Helli24/TwitchAdSolutions/master/vaft/version.json", "without the option the vendored script asks for the version file");
  assert(on[0].init && on[0].init.credentials === "omit", "that request carries no credentials");
});

Deno.test("vendored script: the update check is its only address outside Twitch", () => {
  const code = vendor.split("\n").filter((l) => !l.trimStart().startsWith("//"));
  const hosts = new Set();
  for (const l of code) for (const m of l.matchAll(/https?:\/\/([^\s"'`/]+)/g)) hosts.add(m[1].toLowerCase());
  const outside = [...hosts].filter((h) => !/(^|\.)(twitch\.tv|ttvnw\.net)$/.test(h)).sort();
  // github.com is in the text of the update notice only (a console line).
  assert(JSON.stringify(outside) === JSON.stringify(["github.com", "raw.githubusercontent.com"]), "hosts outside Twitch: " + outside.join(", "));
  assert(code.filter((l) => l.includes("raw.githubusercontent.com")).length === 1, "one line names raw.githubusercontent.com");
  const fetchLines = code.filter((l) => /UpdateCheckUrl/.test(l));
  assert(fetchLines.length === 2 && fetchLines.some((l) => l.includes("fetch)(UpdateCheckUrl")), "the address is used by the update check only");
  assert(vendor.includes("if (localStorage.getItem('" + KEY + "') === 'false') {"), "the option name is the one the prelude sets");
});
