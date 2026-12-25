import source from "../src/twitch-directory-ads.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };
import "../src/settings/features.js";

function assert(condition, label) {
  if (!condition) throw new Error(label || "assertion failed");
}

function assertEquals(actual, expected, label) {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  if (left !== right) throw new Error(`${label || "expected equal"}\n${left}\n${right}`);
}

const api = {};
const install = new Function(`${source}\nreturn installTwitchDirectoryAds;`)();
install(api);

Deno.test("display ads: the sheet targets the banner slot and grid Ad cards, and the script does not drive the stream player", () => {
  assert(api.CSS.includes('[data-a-target="browse-banner-ad-slot"]'), "top banner slot");
  assert(api.CSS.includes("display:none!important") || api.CSS.includes("display: none !important"), "slot is hidden");
  assert(source.includes('Leave feedback for this Ad'), "grid Ad feedback control");
  assert(!source.includes("vaft.user") && !source.includes("twitchAdSolutions"), "does not edit the player script");
  assert(!source.includes("gql.twitch.tv"), "does not rewrite gql");
  // The one pause in the file stops a separate ad video (quietAdVideo). The
  // stream player is never paused, sought or reloaded.
  assert((source.match(/\.pause\(/g) || []).length === 1 && /function quietAdVideo\([\s\S]*?video\.pause\(\);[\s\S]*?\n  \}\n/.test(source), "one pause, in quietAdVideo");
  assert(!/currentTime|\.play\(|\.load\(|\.src\s*=/.test(source), "does not drive the player");
});

Deno.test("a grid Ad card is the node above the shared stream grid", () => {
  function node(attrs, children) {
    const el = {
      attrs,
      children,
      parentElement: null,
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
      },
      querySelectorAll(selector) {
        const found = [];
        for (const child of this.children) {
          if (selector === '[data-a-target="preview-card-image-link"]' && child.attrs.target === "preview-card-image-link") {
            found.push(child);
          }
          if (selector.startsWith("video") && child.attrs.tag === "video") found.push(child); // no small player here
          found.push(...child.querySelectorAll(selector));
        }
        return found;
      },
    };
    for (const child of children) child.parentElement = el;
    return el;
  }
  const adCard = node({ target: "ad-card" }, [node({ target: "ad-label" }, [])]);
  const stream = node({ target: "stream" }, [node({ target: "preview-card-image-link" }, [])]);
  const other = node({ target: "stream-2" }, [node({ target: "preview-card-image-link" }, [])]);
  const grid = node({ target: "grid" }, [adCard, stream, other]);
  const label = adCard.children[0];
  assert(api.cardFor(label) === adCard, "grid Ad card");
  const player = node({ tag: "video" }, []);
  const watch = node({ target: "player" }, [player, node({ target: "ad-label" }, [])]);
  assert(api.cardFor(watch.children[1]) === watch.children[1], "do not climb into the player");
});

Deno.test("manifest runs directory cosmetic on Twitch pages only", () => {
  const script = manifest.content_scripts.find((entry) => (entry.js || []).includes("src/twitch-directory-ads.js"));
  assert(script, "directory content script");
  assertEquals(script.matches.slice().sort(), ["*://*.twitch.tv/*", "*://twitch.tv/*"]);
  assertEquals(script.run_at, "document_start");
  assert(script.world !== "MAIN", "stay out of the player world");
  const general = manifest.content_scripts.find((entry) => (entry.js || []).includes("src/cosmetic.js"));
  assert((general.exclude_matches || []).includes("*://twitch.tv/*"), "full EasyList sheet stays off Twitch");
});

Deno.test("directory page: a feedback button with no card boundary never hides the page", () => {
  function node(tagName, children, id) {
    const el = { tagName, id: id || "", children, parentElement: null, hidden: false,
      style: { setProperty(k, v) { if (k === "display" && v === "none") el.hidden = true; } },
      matches() { return false; },
      querySelector(s) { return this.querySelectorAll(s)[0] || null; },
      querySelectorAll(s) {
        const out = [];
        for (const c of this.children) {
          if (s === 'button[aria-label="Leave feedback for this Ad"]' && c.tagName === "BUTTON") out.push(c);
          out.push(...c.querySelectorAll(s));
        }
        return out;
      } };
    for (const c of children) c.parentElement = el;
    return el;
  }
  const button = node("BUTTON", []);
  const tiles = node("DIV", [node("DIV", [button]), node("DIV", [])]);
  const root = node("DIV", [tiles], "root");
  const body = node("BODY", [root]);
  const html = node("HTML", [body]);
  assert(api.cardFor(button) === null, "no boundary -> no card");
  api.hideDirectoryAds(html);
  for (const el of [html, body, root, tiles]) assert(!el.hidden, `${el.tagName} must stay visible`);
});

// The page as Twitch builds it (read 2026-12-24): after a click from a channel to the
// directory the small player goes on inside the page, beside the box with the page's
// content. That box has the ad banner at once and the categories a moment later.
function pageNode(tagName, attrs, children) {
  const el = { tagName, id: attrs.id || "", attrs, children, parentElement: null, hidden: false,
    style: { setProperty(k, v) { if (k === "display" && v === "none") el.hidden = true; }, removeProperty(k) { if (k === "display") el.hidden = false; } },
    matches: () => attrs.scroller === true,
    querySelector(s) { return this.querySelectorAll(s)[0] || null; },
    querySelectorAll(s, mini = false) {
      const within = mini || attrs.mini === true;
      const is = (c) => (s === "video" ? c.tagName === "VIDEO"
        : s === "video:not(.persistent-player *)" ? c.tagName === "VIDEO" && !within
        : s === api.FEEDBACK_SELECTOR ? c.tagName === "BUTTON"
        : s === '[data-a-target="preview-card-image-link"]' ? c.attrs.preview === true
        : s === 'a[href^="/directory/category/"]' ? c.attrs.category === true : false);
      return this.children.flatMap((c) => [...(is(c) ? [c] : []), ...c.querySelectorAll(s, within)]);
    } };
  for (const c of children) c.parentElement = el;
  return el;
}
const box = (...children) => pageNode("DIV", {}, children);
const button = () => pageNode("BUTTON", {}, []);
const video = () => pageNode("VIDEO", {}, []);
const categories = () => box(...[1, 2, 3].map(() => box(pageNode("A", { category: true }, []))));
const pageOf = (...inside) => pageNode("DIV", { id: "root" }, [box(pageNode("MAIN", {}, [pageNode("DIV", { scroller: true }, [box(...inside)])]))]);
const hiddenIn = (el) => [...(el.hidden ? [el] : []), ...el.children.flatMap(hiddenIn)];

for (const [when, tiles] of [["before its categories are there", () => []], ["with its categories", () => [categories()]]]) {
  Deno.test("directory page " + when + ": the small player that goes on in the page is no card boundary", () => {
    const small = pageNode("DIV", { mini: true }, [box(box(video()))]);
    const root = pageOf(box(box(box(box(button())), ...tiles())), small);
    api.hideDirectoryAds(root);
    assertEquals(hiddenIn(root).length, 0, "the page stays visible");
  });
}

Deno.test("directory page: the small player does not stop an ad card in the grid from being hidden", () => {
  const card = box(box(button()));
  const stream = () => box(pageNode("A", { preview: true }, []));
  const root = pageOf(box(box(card, stream(), stream())), pageNode("DIV", { mini: true }, [box(video())]));
  api.hideDirectoryAds(root);
  assert(card.hidden && hiddenIn(root).length === 1, "the card, and only the card");
});

Deno.test("home page: a box with several categories is no ad card, also beside the video of the page", () => {
  const root = pageOf(box(video()), box(box(box(button())), categories()));
  api.hideDirectoryAds(root);
  assertEquals(hiddenIn(root).length, 0, "the shelves stay");
});

Deno.test("home page: a box that was taken for an ad card before its categories came is shown again", () => {
  const shelves = box(box(box(button())));
  const root = pageOf(box(video()), shelves);
  api.hideDirectoryAds(root);
  assert(shelves.hidden, "nothing tells it from a card yet");
  const late = categories();
  shelves.children.push(late);
  late.parentElement = shelves;
  api.hideDirectoryAds(root);
  assertEquals(hiddenIn(root).length, 0, "the shelves are back");
});

Deno.test("directory page: the climb ends at the page, also when a player stands outside of it", () => {
  const main = pageNode("MAIN", {}, [pageNode("DIV", { scroller: true }, [box(box(button()))])]);
  const root = pageNode("DIV", { id: "root" }, [box(box(main), box(video()))]);
  api.hideDirectoryAds(root);
  assertEquals(hiddenIn(root).length, 0, "nothing around the page is hidden");
});

// Stream display ads (2026-12-07): on a channel page Twitch shrinks the stream
// and plays a second <video> beside it, with a file from an ad host.
// `opts.container` is the player container of the video ({ layout: true }
// while the box of the stream has a display-ad layout class), and
// `opts.inStreamBox` puts the video in the box of the stream.
function fakeVideo(src, opts) {
  const o = opts || {};
  const attrs = {};
  if (src && !o.viaSource) attrs.src = src;
  const el = {
    tagName: "VIDEO", currentSrc: o.viaSource ? "" : (src || ""), muted: !!o.muted, paused: !!o.paused, pauses: 0,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    hasAttribute: (k) => k in attrs,
    querySelectorAll: (s) => (s === "source" && o.viaSource ? [{ getAttribute: () => src }] : []),
    closest: (s) => (s === ".video-ref" ? (o.inStreamBox ? {} : null) : s === ".video-player__container" ? (o.container || null) : null),
    pause() { el.pauses++; el.paused = true; },
  };
  return el;
}
const fakeContainer = (layout) => ({
  layout,
  querySelector(s) { return s === api.SDA_LAYOUT_SELECTOR && this.layout ? {} : null; },
});
const fakeRoot = (videos) => ({
  querySelectorAll: (s) => (s === "video" ? videos : s === "[" + api.AD_VIDEO_ATTR + "]" ? videos.filter((v) => v.hasAttribute(api.AD_VIDEO_ATTR)) : []),
});
const AD_SRC = "https://m.media-amazon.com/images/S/redacted/ad.mp4";
const STREAM_SRC = "blob:https://www.twitch.tv/0f0f";

Deno.test("stream display ad: the sheet hides the ad wrapper, a marked video and its box", () => {
  const hide = api.CSS.slice(0, api.CSS.indexOf("{display:none!important;}"));
  assert(hide.split(",").includes('[data-test-selector="sda-wrapper"]'), "ad wrapper");
  assert(api.AD_VIDEO_SELECTOR === "video[data-gk-av]" && hide.includes("," + api.AD_VIDEO_SELECTOR + ","), "marked ad video");
  // The box rule: a child of the player container, never the stream box, with a
  // marked video in it and no video that is not marked. It follows the mark.
  assert(api.AD_BOX_SELECTOR === ".video-player__container>:not(.video-ref):has(video[data-gk-av]):not(:has(video:not([data-gk-av])))", "box rule: " + api.AD_BOX_SELECTOR);
  assert(hide.endsWith("," + api.AD_BOX_SELECTOR), "box rule in the hide list");
  assert(!/adgecko|gecko/i.test(api.CSS) && !/adgecko|gecko/i.test(api.AD_VIDEO_ATTR), "no product name in the page");
  assert(!source.includes(".setAttribute(AD_VIDEO_ATTR, \"\");\n      if (box"), "no mark is put on a box");
});

Deno.test("stream display ad: the stream box gets its full size back only while a marked ad video is in the same player container", () => {
  assert(api.SDA_SHRINK_SELECTOR === '.video-player__container:has(video[data-gk-av])>.video-ref[class*="video-player--stream-display-ad"]', "shrink rule: " + api.SDA_SHRINK_SELECTOR);
  const rule = api.CSS.slice(api.CSS.indexOf("{display:none!important;}") + "{display:none!important;}".length);
  assert(rule.startsWith(api.SDA_SHRINK_SELECTOR + "," + api.SDA_IMAGE_SELECTOR + "{"), "one rule after the hide list");
  // An ad of pictures has no ad video: the hidden wrapper is the sign. Not beside a video this script does not know.
  assert(api.SDA_IMAGE_SELECTOR === '.video-player__container:has([data-test-selector="sda-wrapper"]):not(:has(>:not(.video-ref) video:not([data-gk-av])))>.video-ref[class*="video-player--stream-display-ad"]', "image ad rule: " + api.SDA_IMAGE_SELECTOR);
  for (const part of ["width:100%!important", "height:100%!important", "inset:0!important", "transform:none!important"]) assert(rule.includes(part), part);
  assert(!/display\s*:/.test(rule), "the stream box is never hidden");
  assert((api.CSS.match(/\.video-ref/g) || []).length === 4, "the stream box is named four times: not hidden as a box, and in the two resize rules");
});

Deno.test("stream display ad: a file from an ad media host is an ad video", () => {
  assertEquals(api.AD_MEDIA_HOSTS, ["media-amazon.com", "2mdn.net"], "the ad media hosts");
  assert(api.adVideoHost(fakeVideo(AD_SRC)) === "m.media-amazon.com", "ad host");
  assert(api.adVideoHost(fakeVideo("https://media-amazon.com/x.mp4")) === "media-amazon.com", "bare host");
  assert(api.adVideoHost(fakeVideo(AD_SRC, { viaSource: true })) === "m.media-amazon.com", "source child");
  // Seen on a channel page on 2026-12-07 (a portrait ad video, 16 s).
  assert(api.adVideoHost(fakeVideo("https://gcdn.2mdn.net/videoplayback/id/0f0f/file.mp4")) === "gcdn.2mdn.net", "Google ad host");
  assert(api.adVideoHost(fakeVideo("https://rr3---sn-example.c.2mdn.net/videoplayback/id/0f0f/file.mp4")) === "rr3---sn-example.c.2mdn.net", "Google ad host, media node");
  for (const src of [STREAM_SRC, "", "https://video.example/clip.mp4", "https://d.twitchcdn.example/a.mp4",
    "https://m.media-amazon.com.evil.example/a.mp4", "https://notmedia-amazon.com/a.mp4", "https://evil.example/?u=m.media-amazon.com",
    "https://2mdn.net.evil.example/a.mp4", "https://not2mdn.net/a.mp4", "https://evil.example/gcdn.2mdn.net/a.mp4", "not a url ://"]) {
    assert(api.adVideoHost(fakeVideo(src)) === "", "not an ad video: " + src);
  }
  assert(api.adVideoHost(null) === "" && api.adVideoHost({}) === "", "no element");
});

Deno.test("stream display ad: a file behind the media proxy is known by the address in its path", () => {
  const b64 = (text) => btoa(text);
  const b64url = (text) => btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const PROXY = "https://d0f0f0f0f0f0f0.cloudfront.net/m/";
  const inner = "https://gcdn.2mdn.net/videoplayback/id/0f0f/file.mp4";
  // The form seen on 2026-12-07 was read only at its start. Each of these
  // forms gives the same host.
  for (const [label, src] of [
    ["one path part", PROXY + b64(inner)],
    ["no padding, URL alphabet", PROXY + b64url(inner)],
    ["a file name after it", PROXY + b64(inner) + "/x.mp4"],
    ["an extension after it", PROXY + b64url(inner) + ".mp4"],
    ["a query after it", PROXY + b64url(inner) + "?t=1"],
    ["with a query in the inner address", PROXY + b64(inner + "?a=1&b=??>") + "/x.mp4"],
    ["Amazon ad host", PROXY + b64("https://m.media-amazon.com/images/S/redacted/ad.mp4")],
    ["http inner address", PROXY + b64("http://gcdn.2mdn.net/videoplayback/a.mp4")],
  ]) {
    const host = api.adVideoHost(fakeVideo(src));
    assert(host === "gcdn.2mdn.net" || (label === "Amazon ad host" && host === "m.media-amazon.com"), label + ": " + host);
  }
  for (const [label, src] of [
    ["inner host is not an ad host", PROXY + b64("https://video.example/clips/a.mp4")],
    ["inner host only looks like one", PROXY + b64("https://gcdn.2mdn.net.evil.example/a.mp4")],
    ["ad host only in the inner path", PROXY + b64("https://video.example/gcdn.2mdn.net/a.mp4")],
    ["ad host only as inner user name", PROXY + b64("https://gcdn.2mdn.net@video.example/a.mp4")],
    ["inner address ends in the host", PROXY + b64("https://gcdn.2mdn.ne")],
    ["not base64", PROXY + "aHR0c!!!!!!!!!!!!"],
    ["not an address in base64", PROXY + b64("hello, this is no address")],
    ["other path", "https://d0f0f0f0f0f0f0.cloudfront.net/x/" + b64(inner)],
    ["address in the query, not in the path", "https://video.example/a.mp4?m=" + b64(inner)],
  ]) {
    assert(api.adVideoHost(fakeVideo(src)) === "", label);
  }
});

Deno.test("stream display ad: a file video outside the stream box is an ad video while the stream has a display-ad layout", () => {
  assert(api.SDA_LAYOUT_SELECTOR === ':scope>.video-ref[class*="video-player--stream-display-ad"]', "layout rule: " + api.SDA_LAYOUT_SELECTOR);
  const OTHER = "https://cdn.adhost.example/creative/0f0f.mp4";
  const shown = fakeContainer(true);
  assert(api.adVideoHost(fakeVideo(OTHER, { container: shown })) === "", "the host is not in the list");
  assert(api.adSlotVideoHost(fakeVideo(OTHER, { container: shown })) === "cdn.adhost.example", "known by its place");
  assert(api.isAdVideo(fakeVideo(OTHER, { container: shown })) === true, "an ad video");
  assert(api.adSlotVideoHost(fakeVideo(OTHER, { container: shown, viaSource: true })) === "cdn.adhost.example", "source child");
  // Twitch-proxied /m/<base64> ad video on a stream-site host is caught via proxiedHost(url).
  const proxiedAd = "https://video-weaver.twitch.tv/m/" + btoa("https://cdn.adhost.example/creative/0f0f.mp4");
  const proxiedClip = "https://video-weaver.twitch.tv/m/" + btoa("https://clips.twitch.tv/clip.mp4");
  assert(api.adSlotVideoHost(fakeVideo(proxiedAd, { container: shown })) === "cdn.adhost.example", "proxied ad video caught");
  assert(api.adSlotVideoHost(fakeVideo(proxiedClip, { container: shown })) === "", "proxied stream clip allowed");
  assert(api.isDirectoryPage("/search") === true && api.isDirectoryPage("/search/results") === true && api.isDirectoryPage("/searchx") === false, "/search directory page");
  // Each condition is necessary.
  assert(api.adSlotVideoHost(fakeVideo(OTHER, { container: fakeContainer(false) })) === "", "no display-ad layout: not an ad");
  assert(api.adSlotVideoHost(fakeVideo(OTHER)) === "", "not in a player container");
  assert(api.adSlotVideoHost(fakeVideo(OTHER, { container: shown, inStreamBox: true })) === "", "a video in the box of the stream is never an ad");
  assert(api.adSlotVideoHost(fakeVideo(STREAM_SRC, { container: shown })) === "", "a blob: video (MediaSource) is never an ad");
  assert(api.adSlotVideoHost(fakeVideo("", { container: shown })) === "", "no file address");
  for (const src of ["https://clips.twitch.tv/a.mp4", "https://twitchcdn.net/a.mp4", "https://video-edge-o2q4s6.pop01.abs.hls.ttvnw.net/a.ts", "https://static-cdn.jtvnw.net/a.mp4"]) {
    assert(api.adSlotVideoHost(fakeVideo(src, { container: shown })) === "", "a file from a stream-site host is never an ad: " + src);
    assert(api.isAdVideo(fakeVideo(src, { container: shown })) === false, "not an ad video: " + src);
  }
  assert(api.adSlotVideoHost(null) === "" && api.adSlotVideoHost({}) === "", "no element");
  // The mark follows the layout: a video that is found by its place loses the
  // mark at the next media event after the layout ends.
  const ad = fakeVideo(OTHER, { container: shown, muted: false });
  assert(api.quietAdVideo(ad, "", "playing") === true && ad.hasAttribute(api.AD_VIDEO_ATTR) && ad.muted === true && ad.pauses === 1, "stopped");
  shown.layout = false;
  assert(api.quietAdVideo(ad, "", "playing") === false && !ad.hasAttribute(api.AD_VIDEO_ATTR) && ad.muted === false, "released when the layout ends");
});

Deno.test("stream display ad: the place check uses the one stream-host list and is off without it", () => {
  assert(source.includes("globalThis.GeckoFeatures") && source.includes("F.isStreamHost(host)"), "the list of src/settings/features.js (L-6)");
  // The one address of a Twitch host here is the preview picture.
  assert(!/ttvnw|jtvnw|twitchcdn/.test(source.replace('const PREVIEW = "https://static-cdn.jtvnw.net/previews-ttv/live_user_";', "")), "no second list of stream hosts in this file");
  const entry = manifest.content_scripts.find((e) => (e.js || []).includes("src/twitch-directory-ads.js"));
  assert(entry.js.indexOf("src/settings/features.js") === 0, "features.js is loaded first");
  const kept = globalThis.GeckoFeatures;
  const video = fakeVideo("https://cdn.adhost.example/creative/0f0f.mp4", { container: fakeContainer(true) });
  try {
    globalThis.GeckoFeatures = undefined;
    assert(api.adSlotVideoHost(video) === "" && api.isAdVideo(video) === false, "off without the list");
    assert(api.isAdVideo(fakeVideo(AD_SRC)) === true, "the host list still works");
  } finally {
    globalThis.GeckoFeatures = kept;
  }
  assert(api.adSlotVideoHost(video) === "cdn.adhost.example", "on with the list");
});

Deno.test("stream display ad: the ad video is muted, marked and paused one time for each load; the stream video is not touched", () => {
  const ad = fakeVideo(AD_SRC, { paused: true });
  assert(api.quietAdVideo(ad, "", "loadstart") === true, "ad video");
  assert(ad.muted === true && ad.hasAttribute(api.AD_VIDEO_ATTR), "muted and marked at loadstart");
  assert(ad.pauses === 0, "a video that does not play is not paused");
  ad.paused = false;
  api.quietAdVideo(ad, "", "play");
  assert(ad.pauses === 1 && ad.paused === true, "paused when it starts to play");
  // The page plays it again: no second pause (no play and pause loop). It
  // stays muted and marked, thus hidden.
  ad.paused = false;
  ad.muted = false;
  api.quietAdVideo(ad, "", "play");
  api.quietAdVideo(ad, "", "playing");
  assert(ad.pauses === 1 && ad.muted === true && ad.hasAttribute(api.AD_VIDEO_ATTR), "one pause for each load; still muted and marked");
  api.quietAdVideo(ad, "", "loadstart");
  assert(ad.pauses === 2, "a new load can be paused one time again");
  const stream = fakeVideo(STREAM_SRC);
  for (const type of ["loadstart", "loadedmetadata", "play", "playing"]) assert(api.quietAdVideo(stream, "", type) === false, "the stream is not an ad");
  assert(stream.pauses === 0 && stream.muted === false && !stream.hasAttribute(api.AD_VIDEO_ATTR), "stream untouched");
  assert(api.quietAdVideo({ tagName: "DIV" }) === false && api.quietAdVideo(null) === false, "not a video");
});

Deno.test("stream display ad: a video element that Twitch uses again loses its mark", () => {
  const ad = fakeVideo(AD_SRC, { muted: false });
  api.quietAdVideo(ad, "", "loadstart");
  ad.currentSrc = "https://video.example/clip.mp4";
  ad.setAttribute("src", "https://video.example/clip.mp4");
  assert(api.quietAdVideo(ad, "", "loadstart") === false, "no longer an ad");
  assert(!ad.hasAttribute(api.AD_VIDEO_ATTR) && ad.muted === false, "mark off; the sound that the ad had comes back");
  // An ad that was muted by the page stays as the page has it.
  const quiet = fakeVideo(AD_SRC, { muted: true });
  api.quietAdVideo(quiet, "", "loadstart");
  quiet.currentSrc = STREAM_SRC;
  quiet.removeAttribute("src");
  api.quietAdVideo(quiet, "", "loadstart");
  assert(quiet.muted === true && !quiet.hasAttribute(api.AD_VIDEO_ATTR), "muted is not changed for a video that was muted before");
  // The page already gave the element its sound back: it is not changed again.
  const reused = fakeVideo(AD_SRC, { muted: false });
  api.quietAdVideo(reused, "", "loadstart");
  reused.muted = false;
  reused.currentSrc = STREAM_SRC;
  reused.removeAttribute("src");
  api.quietAdVideo(reused, "", "loadstart");
  assert(reused.muted === false, "left as the page set it");
});

Deno.test("stream display ad: the switch-off takes the marks off, and the switch-on looks at each video one time", () => {
  const ad = fakeVideo(AD_SRC);
  const stream = fakeVideo(STREAM_SRC);
  const root = fakeRoot([stream, ad]);
  api.quietAdVideos(root, "");
  assert(ad.hasAttribute(api.AD_VIDEO_ATTR) && ad.muted && ad.pauses === 1, "the ad video is stopped");
  assert(!stream.hasAttribute(api.AD_VIDEO_ATTR) && stream.pauses === 0 && !stream.muted, "the stream is not touched");
  api.releaseAdVideos(root);
  assert(!ad.hasAttribute(api.AD_VIDEO_ATTR), "released");
  api.quietAdVideos(root, "");
  assert(ad.hasAttribute(api.AD_VIDEO_ATTR) && ad.pauses === 1, "marked again; no second pause in the same load");
  api.quietAdVideos(null, "");
  api.releaseAdVideos(null);
});

Deno.test("stream display ad: the content script listens for media events in the capture phase and obeys the switch", () => {
  assert(source.includes('for (const type of ["loadstart", "loadedmetadata", "play", "playing", "emptied", "loadeddata"])'), "media events");
  assert(source.includes("document.addEventListener(type, onMedia, true);"), "capture phase");
  assert(/if \(on && [^)]*\) api\.quietAdVideo\(el/.test(source), "no ad video is touched while the switch is off");
  assert(source.includes("api.quietAdVideo(el, location.href, event.type);"), "the event type goes to quietAdVideo");
  assert(source.includes("if (!on) api.releaseAdVideos(document);"), "switch off takes the marks off");
  assert(source.includes("if (on) api.quietAdVideos(document, location.href);"), "switch on looks at the videos on the page");
});
// The preview picture behind the player until the first frame.
function previewStage(path = "/streamer") {
  const env = { path, on: true, css: "", sets: 0 };
  env.preview = api.makePreview({ on: () => env.on, pathname: () => env.path, setCss: (css) => { env.css = css; env.sets++; } });
  return env;
}
const FRAME = { readyState: 4, videoWidth: 1920 };

Deno.test("preview: a channel page has Twitch's picture of the channel behind the player until the first frame", () => {
  const e = previewStage();
  e.preview.page();
  assert(e.css.includes("https://static-cdn.jtvnw.net/previews-ttv/live_user_streamer-1280x720.jpg") && e.css.includes("live_user_streamer-440x248.jpg"), "both sizes: " + e.css);
  assert(e.css.includes("background:") && !/position|z-index|display|::/.test(e.css), "a background only: nothing lies over the player");
  e.preview.media("loadstart", { readyState: 0, videoWidth: 0 });
  e.preview.media("play", { readyState: 0, videoWidth: 0 });
  assert(e.css.includes("live_user_streamer-"), "still there without a frame");
  e.preview.media("loadeddata", FRAME);
  assert(e.css === "", "gone with the first frame");
  const sets = e.sets;
  e.preview.media("playing", FRAME);
  e.preview.page();
  assert(e.css === "" && e.sets === sets, "it does not come back while the stream plays");
});

Deno.test("preview: the next channel in the same player gets its own picture, by the page change or by the new stream", () => {
  const e = previewStage();
  e.preview.page();
  e.preview.media("loadeddata", FRAME);
  e.path = "/other";
  e.preview.page();
  assert(e.css.includes("live_user_other-") && !e.css.includes("streamer"), "by the page change");
  e.preview.media("loadeddata", FRAME);
  e.path = "/third";
  e.preview.media("emptied", { readyState: 0, videoWidth: 0 });
  assert(e.css.includes("live_user_third-"), "by the stream");
});

Deno.test("preview: a stream in the small player on another page keeps playing without a picture behind it", () => {
  const e = previewStage();
  e.preview.page();
  e.preview.media("loadeddata", FRAME);
  e.path = "/directory";
  e.preview.page();
  assert(e.css === "", "none on a directory page");
  e.path = "/streamer";
  e.preview.page();
  assert(e.css === "", "none when the viewer comes back to the stream that plays");
});

Deno.test("preview: no picture on pages that are no channel, with the switch off, or for a strange name", () => {
  for (const path of ["/", "/directory", "/directory/category/rust", "/videos/123", "/settings/profile", "/search", "/streamer/clips", "/a%22b", "/" + "a".repeat(41)]) {
    const e = previewStage(path);
    e.preview.page();
    e.preview.media("loadstart", { readyState: 0, videoWidth: 0 });
    assert(e.css === "", path);
  }
  const e = previewStage();
  e.on = false;
  e.preview.page();
  assert(e.css === "", "switch off");
  e.on = true;
  e.preview.page();
  e.on = false;
  e.preview.off();
  assert(e.css === "", "switched off later");
  assert(api.previewCss('x");}*{display:none}') === "", "a name is only letters, digits and _");
});

Deno.test("preview: not behind Twitch's question about the content, and the sheet has a neutral name", () => {
  assert(api.previewCss("streamer").startsWith('.video-player__container:not(:has([data-a-target^="content-classification-gate"])){'), "the question");
  assert(!/adgecko|gecko/i.test(api.PREVIEW_ID + api.previewCss("streamer")), "no product name in the page");
  assert(/closest\("\.video-ref"\)\) preview\.media\(/.test(source), "only the stream's own video counts, not an ad video or a card's");
});

Deno.test("preview: it does not come back behind a stream that plays on", () => {
  // An event of the small player on another page, then back.
  let e = previewStage();
  e.preview.page();
  e.preview.media("loadeddata", FRAME);
  e.path = "/directory";
  e.preview.page();
  e.preview.media("playing", FRAME);
  e.path = "/streamer";
  e.preview.page();
  assert(e.css === "", "after the small player");
  // The player was loaded on a page below the channel.
  e = previewStage("/streamer/about");
  e.preview.page();
  e.preview.media("loadeddata", FRAME);
  e.path = "/streamer";
  e.preview.page();
  assert(e.css === "", "after a page below the channel");
  // The stream started while the switch was off.
  e = previewStage();
  e.on = false;
  e.preview.page();
  e.preview.media("loadeddata", FRAME);
  e.on = true;
  e.preview.page();
  assert(e.css === "", "after the switch");
  // The small player was closed: the next channel starts black, so it gets its picture.
  e = previewStage();
  const video = { ...FRAME, isConnected: true };
  e.preview.media("loadeddata", video);
  e.path = "/directory";
  e.preview.page();
  video.isConnected = false;
  e.path = "/streamer";
  e.preview.page();
  assert(e.css.includes("live_user_streamer-"), "a video that is gone does not count");
});
