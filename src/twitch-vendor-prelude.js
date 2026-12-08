// Twitch, MAIN world, document_start, all frames. Listed in manifest.json right
// before src/vendor/vaft.user.js, so it runs first.
//
// The vendored script reads its options from the page's localStorage. This file
// sets one option: no update check. Without it the vendored script asks
// raw.githubusercontent.com for a small version file, at most one time a day,
// and writes the answer to the console. Adgecko gets a new vendored script
// only with a new release, and on Twitch it sends no request to a host that
// Twitch does not use itself (docs/permissions-and-privacy.md).
//
// No global is added. If the page has no storage, the vendored script cannot
// read the option, and its update check then stops before the request.
(() => {
  try {
    if (localStorage.getItem("twitchAdSolutions_updateCheck") !== "false") {
      localStorage.setItem("twitchAdSolutions_updateCheck", "false");
    }
    localStorage.removeItem("twitchAdSolutions_updateCheckCache");
  } catch {
    // storage is blocked for this page
  }
})();
