// Strings in Spotify's public web-player code that Adgecko's Spotify part,
// and the planned ad-break mute (S2), depend on. Research 2026-12-06, quick win 7.
// If one disappears, the uBO filters or the page selectors may have drifted.
// The test ids are quoted so that "download-link" does not count as "ad-link".
export const MARKERS = [
  { id: "ad-link", text: "\"ad-link\"", why: "page selector [data-testid=ad-link] (S2)" },
  { id: "ad-subtitle", text: "\"context-item-info-ad-subtitle\"", why: "page selector during an ad (S2)" },
  { id: "ad-title", text: "\"context-item-info-ad-title\"", why: "ad item title next to the subtitle (S2)" },
  { id: "ad-countdown", text: "\"ad-countdown-timer\"", why: "rendered only during an ad break: the S2 trigger" },
  { id: "is_advertisement", text: "is_advertisement", why: "ad flag in player state (S5)" },
  { id: "content_type", text: "content_type", why: "metadata.content_type \"AD\" marker (T2/S5)" },
  { id: "AD", text: "\"AD\"", why: "the content_type value of an ad (T2/S5)" },
  { id: "storage-resolve", text: "@webgate/storage-resolve/", why: "the path the uBO cdnurl filter matches (S6)" },
  { id: "audio-interactive", text: "files/audio/interactive", why: "the storage-resolve path tail (S6)" },
  { id: "track-playback", text: "track-playback", why: "the reply the uBO state_machine filter edits" },
];

// texts: array of file contents. Returns { missing: [marker], found: [marker] }.
export function checkMarkers(texts) {
  const found = [], missing = [];
  for (const m of MARKERS) (texts.some((t) => t.includes(m.text)) ? found : missing).push(m);
  return { found, missing };
}

// The web-player bundle URLs named by the open.spotify.com page.
export function bundleUrls(html, base = "https://open.spotify.com/") {
  const out = [];
  for (const m of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) {
    const u = new URL(m[1], base);
    if (/\/cdn\/build\/web-player\/[^/]+\.js$/.test(u.pathname)) out.push(u.href);
  }
  return [...new Set(out)];
}
