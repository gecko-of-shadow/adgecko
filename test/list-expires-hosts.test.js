// The URLhaus hosts file states its refresh window as
// "# Expires: 12 hours (update frequency)". The list refresh read only
// "! Expires:", so that malware list waited the 1-day default.
// parseExpires now reads the "#" form when the "!" form is absent.
import "../src/general/never-block-captcha.js";
import source from "../src/general/update.js" with { type: "text" };
function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const HOUR = 3600000;

Deno.test("Expires in a hosts-file header ('# Expires: 12 hours') sets the list's refresh window", () => {
  const head = "# Title: Online Malicious Hosts Blocklist\n# Updated: 2026-12-06T12:10:18Z\n# Expires: 12 hours (update frequency)\n# Homepage: https://lists.example/urlhaus-filter\n0.0.0.0 bad.example\n";
  assert(U.parseExpires(head) === 12 * HOUR, "12 h: " + U.parseExpires(head));
  assert(U.parseExpires("# Expires: 2 days\n0.0.0.0 x.example") === 48 * HOUR, "2 days");
});

Deno.test("Expires: the Adblock Plus form, the floor, the cap and the default are unchanged", () => {
  assert(U.parseExpires("[Adblock Plus 2.0]\n! Expires: 4 days\n||a.example^") === 96 * HOUR, "4 days");
  assert(U.parseExpires("! Expires: 1 hours") === U.MIN_INTERVAL_MS, "floored");
  assert(U.parseExpires("# Expires: 30 days") === 7 * 24 * HOUR, "capped at 7 days");
  assert(U.parseExpires("0.0.0.0 a.example\n# no header here") === 24 * HOUR, "default 1 day");
  assert(U.parseExpires("0.0.0.0 a.example # Expires: 2 hours") === 24 * HOUR, "only a header line counts");
});

Deno.test("Expires: the '!' form wins over a '#' line, in each order", () => {
  assert(U.parseExpires("# Expires: 13 hours\n! Expires: 4 days\n||a.example^") === 96 * HOUR, "# line first");
  assert(U.parseExpires("! Expires: 4 days\n# Expires: 13 hours\n||a.example^") === 96 * HOUR, "! line first");
  assert(U.parseExpires("example.com##.Expires: 3 days") === 24 * HOUR, "a hide rule is not a header");
});
