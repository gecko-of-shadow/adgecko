import source from "../src/twitch-directory-ads.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };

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

Deno.test("directory cosmetic targets the banner slot and grid Ad cards only", () => {
  assert(api.CSS.includes('[data-a-target="browse-banner-ad-slot"]'), "top banner slot");
  assert(api.CSS.includes("display:none!important") || api.CSS.includes("display: none !important"), "slot is hidden");
  assert(source.includes('Leave feedback for this Ad'), "grid Ad feedback control");
  assert(!source.includes("video-swap-new"), "does not edit the player script");
  assert(!source.includes("gql.twitch.tv"), "does not rewrite gql");
  // The one pause in the file stops a separate ad video (quietAdVideo). The
  // stream player is never paused, sought or reloaded.
  assert((source.match(/\.pause\(/g) || []).length === 1 && source.includes("if (!video.paused && typeof video.pause === \"function\") video.pause();"), "one pause, in quietAdVideo");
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
          if (selector === "video" && child.attrs.tag === "video") found.push(child);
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

// Stream display ads (2026-12-07): on a channel page Twitch shrinks the stream
// and plays a second <video> beside it, with a file from the Amazon ad host.
function fakeVideo(src, opts) {
  const o = opts || {};
  const attrs = {};
  if (src && !o.viaSource) attrs.src = src;
  const el = {
    tagName: "VIDEO", currentSrc: o.viaSource ? "" : (src || ""), muted: !!o.muted, paused: !!o.paused, pauses: 0, parentElement: null,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    hasAttribute: (k) => k in attrs,
    querySelectorAll: (s) => (s === "source" && o.viaSource ? [{ getAttribute: () => src }] : []),
    pause() { el.pauses++; el.paused = true; },
    matches: () => false,
  };
  return el;
}
function fakeBox(cls, children) {
  const attrs = {};
  const el = {
    tagName: "DIV", children, parentElement: null,
    matches: (s) => s === "." + cls,
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    hasAttribute: (k) => k in attrs,
    querySelectorAll(s) {
      const out = [];
      for (const c of children) {
        if (s === "video" && c.tagName === "VIDEO") out.push(c);
        if (s === "[" + api.AD_VIDEO_ATTR + "]" && c.hasAttribute(api.AD_VIDEO_ATTR)) out.push(c);
        if (c.children) out.push(...c.querySelectorAll(s));
      }
      return out;
    },
  };
  for (const c of children) c.parentElement = el;
  return el;
}
const AD_SRC = "https://m.media-amazon.com/images/S/redacted/ad.mp4";

Deno.test("stream display ad: the sheet hides the ad wrapper and marked nodes, and gives the stream its full box back", () => {
  assert(api.CSS.includes('[data-test-selector="sda-wrapper"]'), "ad wrapper");
  assert(api.CSS.includes("[" + api.AD_VIDEO_ATTR + "]"), "marked ad video and box");
  const shrink = api.CSS.slice(api.CSS.indexOf(api.SDA_SHRINK_SELECTOR));
  assert(api.SDA_SHRINK_SELECTOR === '.video-ref[class*="video-player--stream-display-ad"]', "shrink selector");
  for (const rule of ["width:100%!important", "height:100%!important", "inset:0!important", "transform:none!important"]) assert(shrink.includes(rule), rule);
  assert(!shrink.includes("display:none"), "the stream box is never hidden");
  assert(!/adgecko|gecko/i.test(api.CSS) && !/adgecko|gecko/i.test(api.AD_VIDEO_ATTR), "no product name in the page");
});

Deno.test("stream display ad: only a file from the Amazon ad host is an ad video", () => {
  assert(api.adVideoHost(fakeVideo(AD_SRC)) === "m.media-amazon.com", "ad host");
  assert(api.adVideoHost(fakeVideo("https://media-amazon.com/x.mp4")) === "media-amazon.com", "bare host");
  assert(api.adVideoHost(fakeVideo(AD_SRC, { viaSource: true })) === "m.media-amazon.com", "source child");
  for (const src of ["blob:https://www.twitch.tv/0f0f", "", "https://video.example/clip.mp4", "https://d.twitchcdn.example/a.mp4",
    "https://m.media-amazon.com.evil.example/a.mp4", "https://notmedia-amazon.com/a.mp4", "https://evil.example/?u=m.media-amazon.com", "not a url ://"]) {
    assert(api.adVideoHost(fakeVideo(src)) === "", "not an ad video: " + src);
  }
  assert(api.adVideoHost(null) === "" && api.adVideoHost({}) === "", "no element");
});

Deno.test("stream display ad: the ad video is muted, paused and marked with its box; the stream video is not touched", () => {
  const ad = fakeVideo(AD_SRC);
  const stream = fakeVideo("blob:https://www.twitch.tv/0f0f");
  const adBox = fakeBox("x", [fakeBox("y", [ad])]);
  const streamBox = fakeBox("video-ref", [stream]);
  fakeBox("video-player__container", [streamBox, adBox]);
  assert(api.adBoxFor(ad) === adBox, "the box beside the stream box");
  assert(api.quietAdVideo(ad) === true, "ad video");
  assert(ad.muted === true && ad.paused === true && ad.pauses === 1, "muted and paused");
  assert(ad.hasAttribute(api.AD_VIDEO_ATTR) && adBox.hasAttribute(api.AD_VIDEO_ATTR), "video and box marked");
  assert(api.quietAdVideo(ad) === true && ad.pauses === 1, "a second event does not pause a paused video again");
  ad.paused = false;
  api.quietAdVideo(ad);
  assert(ad.pauses === 2, "a video that plays again is paused again");
  assert(api.quietAdVideo(stream) === false, "the stream is not an ad");
  assert(stream.pauses === 0 && stream.muted === false && !stream.hasAttribute(api.AD_VIDEO_ATTR) && !streamBox.hasAttribute(api.AD_VIDEO_ATTR), "stream untouched");
  assert(api.quietAdVideo({ tagName: "DIV" }) === false && api.quietAdVideo(null) === false, "not a video");
});

Deno.test("stream display ad: no box is hidden when it would hide the stream", () => {
  const ad = fakeVideo(AD_SRC);
  const stream = fakeVideo("blob:https://www.twitch.tv/0f0f");
  fakeBox("video-player__container", [fakeBox("x", [ad, stream])]);
  assert(api.adBoxFor(ad) === null, "a box with the stream video in it");
  const ad2 = fakeVideo(AD_SRC);
  fakeBox("video-player__container", [fakeBox("video-ref", [ad2])]);
  assert(api.adBoxFor(ad2) === null, "the stream box itself");
  const ad3 = fakeVideo(AD_SRC);
  fakeBox("video-player__container", [ad3]);
  assert(api.adBoxFor(ad3) === null, "the video is a direct child: only the video is hidden");
  const ad4 = fakeVideo(AD_SRC);
  fakeBox("chat-room", [fakeBox("x", [ad4])]);
  assert(api.adBoxFor(ad4) === null, "outside a player container: only the video is hidden");
  assert(api.quietAdVideo(ad4) === true && ad4.hasAttribute(api.AD_VIDEO_ATTR) && ad4.muted && ad4.paused, "the video itself is still stopped");
});

Deno.test("stream display ad: a video element that Twitch uses again gets its state back; the switch-off takes the marks off", () => {
  const ad = fakeVideo(AD_SRC, { muted: false });
  const adBox = fakeBox("x", [fakeBox("y", [ad])]);
  const container = fakeBox("video-player__container", [fakeBox("video-ref", [fakeVideo("blob:https://www.twitch.tv/0f0f")]), adBox]);
  api.quietAdVideo(ad);
  ad.currentSrc = "https://video.example/clip.mp4";
  ad.setAttribute("src", "https://video.example/clip.mp4");
  assert(api.quietAdVideo(ad) === false, "no longer an ad");
  assert(!ad.hasAttribute(api.AD_VIDEO_ATTR) && !adBox.hasAttribute(api.AD_VIDEO_ATTR) && ad.muted === false, "marks off, sound state back");
  const ad2 = fakeVideo(AD_SRC);
  const box2 = fakeBox("z", [ad2]);
  container.children.push(box2);
  box2.parentElement = container;
  api.quietAdVideo(ad2);
  assert(ad2.hasAttribute(api.AD_VIDEO_ATTR), "marked");
  api.releaseAdVideos(container);
  assert(!ad2.hasAttribute(api.AD_VIDEO_ATTR), "released");
});

Deno.test("stream display ad: the content script listens for media events in the capture phase and obeys the switch", () => {
  assert(source.includes('for (const type of ["loadstart", "loadedmetadata", "play", "playing"])'), "media events");
  assert(source.includes("document.addEventListener(type, onMedia, true);"), "capture phase");
  assert(/const onMedia = \(event\) => \{\s*if \(!on\) return;/.test(source), "nothing happens while the switch is off");
  assert(source.includes("if (!on) api.releaseAdVideos(document);"), "switch off takes the marks off");
});