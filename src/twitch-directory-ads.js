// Display ads on Twitch. Hides the browse banner slot and in-grid Ad cards,
// and, on a channel page, the separate ad video that Twitch shows beside the
// stream (a "stream display ad": the stream shrinks and a second <video> with
// a file from the Amazon ad host plays next to it). That ad is not part of
// the stream, so the vendored stream script does not see it.
// Does not rewrite playback requests or the player.
function installTwitchDirectoryAds(target) {
  const BANNER_SELECTOR = '[data-a-target="browse-banner-ad-slot"]';
  const FEEDBACK_SELECTOR = 'button[aria-label="Leave feedback for this Ad"]';
  const STYLE_ID = "gk-t1"; // neutral id (no product name in the page)
  const SDA_SELECTOR = '[data-test-selector="sda-wrapper"]';
  // While a stream display ad shows, Twitch adds a class of this family to
  // the box of the stream video and shrinks the box with inline styles.
  const SDA_SHRINK_SELECTOR = '.video-ref[class*="video-player--stream-display-ad"]';
  const AD_VIDEO_ATTR = "data-gk-av"; // neutral name (no product name in the page)
  const CSS = [
    BANNER_SELECTOR,
    '[aria-label="Advertisement"]',
    FEEDBACK_SELECTOR,
    SDA_SELECTOR,
    "[" + AD_VIDEO_ATTR + "]",
  ].join(",") + "{display:none!important;}" +
    // Give the stream its full box back.
    SDA_SHRINK_SELECTOR + "{width:100%!important;height:100%!important;inset:0!important;transform:none!important;}";

  // The host of a separate ad video, or "". The stream itself plays from a
  // blob: address (MediaSource), which never matches. Clips and replays play
  // from Twitch hosts, which never match either.
  function adVideoHost(video, base) {
    if (!video || typeof video.getAttribute !== "function") return "";
    const sources = [video.currentSrc, video.getAttribute("src")];
    if (!sources[0] && !sources[1] && typeof video.querySelectorAll === "function") {
      video.querySelectorAll("source").forEach((s) => sources.push(s.getAttribute("src")));
    }
    for (const src of sources) {
      if (typeof src !== "string" || !src || src.startsWith("blob:")) continue;
      let host = "";
      try {
        host = new URL(src, base || "https://www.twitch.tv/").hostname.toLowerCase();
      } catch {
        continue;
      }
      if (host === "media-amazon.com" || host.endsWith(".media-amazon.com")) return host;
    }
    return "";
  }

  // The box to hide for an ad video: the child of the player container that
  // holds the ad video and not the stream. null when the ad video is not in a
  // player container, or when no such box exists (then only the video is hidden).
  function adBoxFor(video) {
    let box = video;
    for (let i = 0; i < 8 && box && box.parentElement; i++) {
      const parent = box.parentElement;
      if (parent.matches && parent.matches(".video-player__container")) {
        if (box === video || (box.matches && box.matches(".video-ref"))) return null;
        const others = box.querySelectorAll ? box.querySelectorAll("video") : [];
        for (const v of others) if (v !== video && !adVideoHost(v)) return null;
        return box;
      }
      box = parent;
    }
    return null;
  }

  // Stop one separate ad video: no sound, no play, not shown. Returns true
  // when the video is an ad video. A video element that Twitch uses again for
  // other content gets its state back.
  const quieted = typeof WeakMap === "function" ? new WeakMap() : null;
  function quietAdVideo(video, base) {
    if (!video || String(video.tagName || "").toLowerCase() !== "video") return false;
    const isAd = !!adVideoHost(video, base);
    const marked = typeof video.hasAttribute === "function" && video.hasAttribute(AD_VIDEO_ATTR);
    if (!isAd) {
      if (marked) {
        video.removeAttribute(AD_VIDEO_ATTR);
        const was = quieted && quieted.get(video);
        if (was) {
          if (was.box && was.box.removeAttribute) was.box.removeAttribute(AD_VIDEO_ATTR);
          try { video.muted = was.muted; } catch { /* stays muted */ }
          quieted.delete(video);
        }
      }
      return false;
    }
    if (!marked) {
      const box = adBoxFor(video);
      if (quieted) quieted.set(video, { muted: !!video.muted, box });
      video.setAttribute(AD_VIDEO_ATTR, "");
      if (box && box.setAttribute) box.setAttribute(AD_VIDEO_ATTR, "");
    }
    try {
      video.muted = true;
      if (!video.paused && typeof video.pause === "function") video.pause();
    } catch {
      // hidden and muted is enough
    }
    return true;
  }

  // Take the marks off (switch off). The videos stay paused; Twitch removes
  // them at the end of the ad slot.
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
    return p === "/" || p === "/directory" || p.startsWith("/directory/");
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
  target.adBoxFor = adBoxFor;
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
  });
  // Separate ad videos: media events do not bubble, but a capture listener on
  // the document sees them. No timer and no scan of the page; the work is one
  // host check for each video that starts to load or play.
  const onMedia = (event) => {
    if (!on) return;
    const el = event && event.target;
    if (el && String(el.tagName || "").toLowerCase() === "video") api.quietAdVideo(el, location.href);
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
