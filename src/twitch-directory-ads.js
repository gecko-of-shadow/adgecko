// Display ads on Twitch. Hides the browse banner slot and in-grid Ad cards,
// and, on a channel page, the separate ad video that Twitch shows beside the
// stream (a "stream display ad": the stream shrinks and a second <video> with
// an ad file plays next to it). That ad is not part of the stream, so the
// vendored stream script does not see it.
// The ad file comes from more than one host (seen on 2026-12-07: the Amazon
// ad host, a Google ad host, and a Twitch media proxy in front of one), so an
// ad video is known by its host or by its place: a file video in the player
// container, outside the box of the stream, while Twitch shows the stream in
// a display-ad layout.
// Does not rewrite playback requests and never pauses, mutes or hides the
// stream video. While an ad video is stopped, one sheet rule gives the box of
// the stream video its full size back.
function installTwitchDirectoryAds(target) {
  const BANNER_SELECTOR = '[data-a-target="browse-banner-ad-slot"]';
  const FEEDBACK_SELECTOR = 'button[aria-label="Leave feedback for this Ad"]';
  const STYLE_ID = "gk-t1"; // neutral id (no product name in the page)
  const SDA_SELECTOR = '[data-test-selector="sda-wrapper"]';
  const AD_VIDEO_ATTR = "data-gk-av"; // neutral name (no product name in the page)
  const AD_VIDEO_SELECTOR = "video[" + AD_VIDEO_ATTR + "]";
  // The box of a marked ad video: a child of the player container that is not
  // the stream box and holds no video but marked ones. The rule follows the
  // mark, so it ends when Twitch removes the ad video; no mark stays on a box.
  const AD_BOX_SELECTOR = ".video-player__container>:not(.video-ref):has(" + AD_VIDEO_SELECTOR + "):not(:has(video:not([" + AD_VIDEO_ATTR + "])))";
  // While a stream display ad shows, Twitch adds a class of this family to
  // the box of the stream video and shrinks the box with inline styles. The
  // box gets its full size back only while a marked ad video is in the same
  // player container. An ad that this script does not recognise keeps
  // Twitch's layout, so its box never covers the stream.
  const SDA_SHRINK_SELECTOR = ".video-player__container:has(" + AD_VIDEO_SELECTOR + ")>.video-ref[class*=\"video-player--stream-display-ad\"]";
  // The box of the stream video in a display-ad layout, as a child of the
  // player container (for querySelector on that container).
  const SDA_LAYOUT_SELECTOR = ":scope>.video-ref[class*=\"video-player--stream-display-ad\"]";
  const CSS = [
    BANNER_SELECTOR,
    '[aria-label="Advertisement"]',
    FEEDBACK_SELECTOR,
    SDA_SELECTOR,
    AD_VIDEO_SELECTOR,
    AD_BOX_SELECTOR,
  ].join(",") + "{display:none!important;}" +
    SDA_SHRINK_SELECTOR + "{width:100%!important;height:100%!important;inset:0!important;transform:none!important;}";

  // Hosts that serve ad media only. A video file from one of them is an ad
  // video anywhere on the page.
  const AD_MEDIA_HOSTS = ["media-amazon.com", "2mdn.net"];
  function isAdMediaHost(host) {
    return AD_MEDIA_HOSTS.some((d) => host === d || host.endsWith("." + d));
  }

  // The file addresses of a video. The stream itself plays from a blob:
  // address (MediaSource), which is never a file address.
  function fileSources(video) {
    const sources = [video.currentSrc, video.getAttribute("src")];
    if (!sources[0] && !sources[1] && typeof video.querySelectorAll === "function") {
      video.querySelectorAll("source").forEach((s) => sources.push(s.getAttribute("src")));
    }
    return sources.filter((src) => typeof src === "string" && src && !src.startsWith("blob:"));
  }

  function parseUrl(src, base) {
    try {
      const url = new URL(src, base || "https://www.twitch.tv/");
      return url.protocol === "https:" || url.protocol === "http:" ? url : null;
    } catch {
      return null;
    }
  }

  // Twitch also plays an ad file through a media proxy. The path of such an
  // address is "/m/" and the address of the file in base64. Returns the host
  // of the file, or "". The host stands at the start of the address, so only
  // the first path part is read, in whole groups of four characters, and the
  // host counts only when the "/" after it was read too.
  function proxiedHost(url) {
    const m = /^\/m\/(aHR0c[A-Za-z0-9+_-]{7,})/.exec(url.pathname);
    if (!m || typeof atob !== "function") return "";
    const text = m[1].slice(0, m[1].length - (m[1].length % 4)).replace(/-/g, "+").replace(/_/g, "/");
    try {
      const inner = /^https?:\/\/([^/?#@:\s]+)[/:]/.exec(atob(text));
      return inner ? inner[1].toLowerCase() : "";
    } catch {
      return "";
    }
  }

  // The ad host of a separate ad video, or "". Clips and replays play from
  // Twitch hosts, which never match.
  function adVideoHost(video, base) {
    if (!video || typeof video.getAttribute !== "function") return "";
    for (const src of fileSources(video)) {
      const url = parseUrl(src, base);
      if (!url) continue;
      const host = url.hostname.toLowerCase();
      if (isAdMediaHost(host)) return host;
      const inner = proxiedHost(url);
      if (inner && isAdMediaHost(inner)) return inner;
    }
    return "";
  }

  // An ad video from a host that is not in the list: a file video in the
  // player container, outside the box of the stream, while that box has a
  // display-ad layout class. Returns the host of the file, or "". A file from
  // a stream-site host (a clip, a preview) never matches. Without the host
  // list of src/settings/features.js this check is off.
  function adSlotVideoHost(video, base) {
    if (!video || typeof video.getAttribute !== "function" || typeof video.closest !== "function") return "";
    const F = typeof globalThis !== "undefined" ? globalThis.GeckoFeatures : null;
    if (!F || typeof F.isStreamHost !== "function") return "";
    if (video.closest(".video-ref")) return "";
    const container = video.closest(".video-player__container");
    if (!container || typeof container.querySelector !== "function") return "";
    if (!container.querySelector(SDA_LAYOUT_SELECTOR)) return "";
    for (const src of fileSources(video)) {
      const url = parseUrl(src, base);
      if (!url) continue;
      const host = proxiedHost(url) || url.hostname.toLowerCase();
      if (!F.isStreamHost(host)) return host;
    }
    return "";
  }

  function isAdVideo(video, base) {
    return !!(adVideoHost(video, base) || adSlotVideoHost(video, base));
  }

  // Stop one separate ad video: no sound, not shown, and paused one time for
  // each load (a player that answers a pause with play() must not make a
  // loop; the video then runs muted and hidden). Returns true when the video
  // is an ad video. `eventType` is the media event that led here, or "".
  // A video element that Twitch uses again for other content loses its mark.
  const quieted = typeof WeakMap === "function" ? new WeakMap() : null;
  function quietAdVideo(video, base, eventType) {
    if (!video || String(video.tagName || "").toLowerCase() !== "video") return false;
    const isAd = isAdVideo(video, base);
    const marked = typeof video.hasAttribute === "function" && video.hasAttribute(AD_VIDEO_ATTR);
    let state = quieted && quieted.get(video);
    if (!isAd) {
      if (marked) video.removeAttribute(AD_VIDEO_ATTR);
      if (state) {
        // Give the sound back only if the ad had sound and nothing changed it since.
        try { if (state.muted === false && video.muted === true) video.muted = false; } catch { /* stays muted */ }
        quieted.delete(video);
      }
      return false;
    }
    if (!state) {
      state = { muted: !!video.muted, paused: false };
      if (quieted) quieted.set(video, state);
    }
    if (eventType === "loadstart") state.paused = false;
    if (!marked) video.setAttribute(AD_VIDEO_ATTR, "");
    try {
      video.muted = true;
      if (!state.paused && !video.paused && typeof video.pause === "function") {
        state.paused = true;
        video.pause();
      }
    } catch {
      // hidden and muted is enough
    }
    return true;
  }

  // Look at each video one time (the switch goes on while an ad shows).
  function quietAdVideos(root, base) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll("video").forEach((v) => quietAdVideo(v, base, ""));
  }

  // Take the marks off (switch off). A video that was paused stays paused;
  // Twitch removes it at the end of the ad slot.
  function releaseAdVideos(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll("[" + AD_VIDEO_ATTR + "]").forEach((el) => el.removeAttribute(AD_VIDEO_ATTR));
  }
  // Climb from the feedback button to the ad card: stop at the first ancestor
  // whose parent holds a video or several preview cards. If no such boundary
  // is found (e.g. the ad video was blocked and the page uses category tiles,
  // as on /directory), return null instead of a page-wide container.
  function cardFor(node) {
    let current = node;
    for (let i = 0; i < 10 && current && current.parentElement; i++) {
      const parent = current.parentElement;
      if (parent.querySelector && parent.querySelector("video")) return current;
      const previews = parent.querySelectorAll
        ? parent.querySelectorAll('[data-a-target="preview-card-image-link"]')
        : [];
      if (previews.length > 1) return current;
      current = parent;
    }
    return null;
  }

  function isPageRoot(el) {
    const tag = String(el.tagName || "").toLowerCase();
    if (tag === "html" || tag === "body" || tag === "main") return true;
    return el.id === "root" || (el.matches && el.matches('[data-a-target="root-scroller"],.root-scrollable'));
  }

  function hide(element) {
    if (!element || isPageRoot(element) || !element.style || typeof element.style.setProperty !== "function") return;
    if (element.querySelector && element.querySelector("video")) return;
    element.style.setProperty("display", "none", "important");
  }

  function sweep(root) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll(BANNER_SELECTOR).forEach(hide);
    root.querySelectorAll('[aria-label="Advertisement"]').forEach(hide);
    root.querySelectorAll(FEEDBACK_SELECTOR).forEach((button) => hide(cardFor(button)));
  }

  // Directory and home grids are where the in-grid Ad cards live. Channel
  // pages (live chat mutates constantly) never run the sweep; the CSS rule
  // above still hides the banner slot everywhere.
  function isDirectoryPage(pathname) {
    const p = String(pathname || "/");
    return p === "/" || p === "/directory" || p.startsWith("/directory/") || p === "/search" || p.startsWith("/search/");
  }

  // Mutation-driven sweep, at most once per SWEEP_MS, only on directory
  // pages and only while the switch is on (M-5).
  const SWEEP_MS = 250;
  function makeScheduler(env) {
    let timer = 0;
    let last = -Infinity;
    return function schedule() {
      if (timer || !env.on() || !isDirectoryPage(env.pathname())) return;
      const wait = Math.max(0, SWEEP_MS - (env.now() - last));
      timer = env.setTimeout(() => {
        timer = 0;
        last = env.now();
        if (env.on() && isDirectoryPage(env.pathname())) sweep(env.root());
      }, wait);
    };
  }

  target.BANNER_SELECTOR = BANNER_SELECTOR;
  target.FEEDBACK_SELECTOR = FEEDBACK_SELECTOR;
  target.STYLE_ID = STYLE_ID;
  target.CSS = CSS;
  target.SWEEP_MS = SWEEP_MS;
  target.SDA_SELECTOR = SDA_SELECTOR;
  target.SDA_SHRINK_SELECTOR = SDA_SHRINK_SELECTOR;
  target.AD_VIDEO_ATTR = AD_VIDEO_ATTR;
  target.adVideoHost = adVideoHost;
  target.adSlotVideoHost = adSlotVideoHost;
  target.isAdVideo = isAdVideo;
  target.AD_MEDIA_HOSTS = AD_MEDIA_HOSTS;
  target.SDA_LAYOUT_SELECTOR = SDA_LAYOUT_SELECTOR;
  target.AD_VIDEO_SELECTOR = AD_VIDEO_SELECTOR;
  target.AD_BOX_SELECTOR = AD_BOX_SELECTOR;
  target.quietAdVideos = quietAdVideos;
  target.quietAdVideo = quietAdVideo;
  target.releaseAdVideos = releaseAdVideos;
  target.cardFor = cardFor;
  target.hideDirectoryAds = sweep;
  target.isDirectoryPage = isDirectoryPage;
  target.makeScheduler = makeScheduler;
}

function startTwitchDirectoryAds() {
  let host = "";
  try {
    host = location.hostname;
  } catch {
    return;
  }
  const name = String(host || "").toLowerCase();
  if (name !== "twitch.tv" && !name.endsWith(".twitch.tv")) return;
  const api = {};
  installTwitchDirectoryAds(api);
  const style = document.createElement("style");
  style.id = api.STYLE_ID;
  style.textContent = api.CSS;
  (document.documentElement || document.head || document).appendChild(style);
  if (api.isDirectoryPage(location.pathname)) api.hideDirectoryAds(document);
  // Feature switch "twitchDisplay" (src/settings/features.js): on until
  // storage says otherwise; live (storage.onChanged). Hidden cards stay hidden
  // until the next load; the sheet and the sweeps stop at once.
  let on = true;
  watchSwitch((next) => {
    on = next;
    if (!on && style.isConnected) style.remove();
    if (!on) api.releaseAdVideos(document);
    if (on && !style.isConnected) (document.documentElement || document.head || document).appendChild(style);
    if (on) api.quietAdVideos(document, location.href);
  });
  // Separate ad videos: media events do not bubble, but a capture listener on
  // the document sees them. No timer and no scan of the page for this; the work is one
  // host check for each video that starts to load or play.
  const onMedia = (event) => {
    if (!on) return;
    const el = event && event.target;
    if (el && String(el.tagName || "").toLowerCase() === "video") api.quietAdVideo(el, location.href, event.type);
  };
  for (const type of ["loadstart", "loadedmetadata", "play", "playing"]) {
    document.addEventListener(type, onMedia, true);
  }
  if (typeof MutationObserver !== "function") return;
  const schedule = api.makeScheduler({
    on: () => on,
    pathname: () => location.pathname,
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    root: () => document,
  });
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });
}

function watchSwitch(onChange) {
  const F = typeof globalThis !== "undefined" ? globalThis.GeckoFeatures : null;
  if (!F || typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
  const read = () => {
    try {
      chrome.storage.local.get(["settings", "siteOverrides"], (s) => {
        void chrome.runtime.lastError;
        try {
          onChange(F.resolve(s && s.settings, s && s.siteOverrides, location.hostname).twitchDisplay !== false);
        } catch {
          // stays on
        }
      });
    } catch {
      // stays on
    }
  };
  read();
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes && (changes.settings || changes.siteOverrides)) read();
    });
  } catch {
    // no live updates
  }
}

if (typeof document !== "undefined" && typeof location !== "undefined") {
  startTwitchDirectoryAds();
}
