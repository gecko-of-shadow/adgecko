// Pure parts of scripts/stand-in-probe.mjs (PR 5 of docs/proposals/stand-ins.md).
// No file, network or Chrome access here, so test/stand-in-probe.test.js can
// load it. Nothing in this file is in the extension package.

// Section 3.4 of the plan: session rule id = 960,000 + the id in the packed file.
export const STAND_IN_ID_BASE = 960000;
export const STAND_IN_PRIORITY = 1000;
// The all-sites patterns of owner decision 33.
export const STAND_IN_ORIGINS = ["http://*/*", "https://*/*"];

// Synthetic page hosts (two origins, for U8) and the request host. The probe
// maps all three to its local server with --host-resolver-rules, so no
// request leaves the PC. REQUEST_HOST must sit under a whole-host block of
// the packed `general` ruleset; the probe checks that with wholeHostBlock().
export const PAGE_HOSTS = ["news.example", "other.example"];
export const REQUEST_HOST = "probe.omtrdc.net";

// One stand-in file for each resource type of the allow-list of control C11
// (stage 1: script, xmlhttprequest; later: image, media, stylesheet).
export const TYPE_FILES = {
  xmlhttprequest: "noop.json",
  script: "noop.js",
  stylesheet: "noop.css",
  image: "noop.gif",
  media: "noop.wav",
};
export const ALLOWED_TYPES = Object.keys(TYPE_FILES);
export const FORBIDDEN_TYPES = ["main_frame", "sub_frame", "other", "ping", "websocket", "object"];

// A 1x1 transparent GIF and 0.1 s of silent 8-bit mono WAV at 8 kHz.
const GIF_1X1 = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
function silentWav(samples = 800, rate = 8000) {
  const b = new Uint8Array(44 + samples);
  const dv = new DataView(b.buffer);
  const text = (off, s) => { for (let i = 0; i < s.length; i++) b[off + i] = s.charCodeAt(i); };
  text(0, "RIFF"); dv.setUint32(4, 36 + samples, true); text(8, "WAVE");
  text(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true);
  text(36, "data"); dv.setUint32(40, samples, true);
  b.fill(0x80, 44);
  return b;
}
function b64bytes(s) {
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// The stand-in files that the probe writes into its temporary copy only.
export function standInFiles() {
  const enc = new TextEncoder();
  return {
    "noop.json": enc.encode("{}"),
    "noop.js": enc.encode(""),
    "noop.css": enc.encode(""),
    "noop.gif": b64bytes(GIF_1X1),
    "noop.wav": silentWav(),
  };
}

// Manifest of one probe copy. variant:
//   hosts        extra host_permissions (fixed access), default none
//   optionalAll  add optional_host_permissions STAND_IN_ORIGINS
//   war          add the one web_accessible_resources entry (default true)
//   dynamicUrl   set use_dynamic_url on that entry
//   version      replace the version (an "update" of the copy)
// The input is not changed.
export function variantManifest(base, variant = {}) {
  const m = JSON.parse(JSON.stringify(base));
  if (variant.hosts && variant.hosts.length) {
    m.host_permissions = [...(m.host_permissions || []), ...variant.hosts];
  }
  if (variant.optionalAll) m.optional_host_permissions = [...STAND_IN_ORIGINS];
  if (variant.war !== false) {
    const entry = {
      resources: Object.values(TYPE_FILES).map((f) => "src/stand-ins/" + f),
      matches: ["<all_urls>"],
    };
    if (variant.dynamicUrl) entry.use_dynamic_url = true;
    m.web_accessible_resources = [entry];
  }
  if (variant.version) m.version = variant.version;
  return m;
}

// One stand-in session rule in the shape of controls C10 and C11.
export function standInRule(n, type, host = REQUEST_HOST) {
  if (!TYPE_FILES[type]) throw new Error("no stand-in file for type " + type);
  return {
    id: STAND_IN_ID_BASE + n,
    priority: STAND_IN_PRIORITY,
    action: { type: "redirect", redirect: { extensionPath: "/src/stand-ins/" + TYPE_FILES[type] } },
    condition: { requestDomains: [host], resourceTypes: [type] },
  };
}

// C10 and C11: a redirect to a fixed stand-in file, a request domain, and
// resource types from the allow-list only.
export function ruleShapeOk(rule) {
  if (!rule || typeof rule !== "object") return false;
  if (!Number.isInteger(rule.id) || rule.id <= STAND_IN_ID_BASE || rule.id > STAND_IN_ID_BASE + 999) return false;
  if (rule.priority !== STAND_IN_PRIORITY) return false;
  const a = rule.action;
  if (!a || a.type !== "redirect" || !a.redirect) return false;
  const keys = Object.keys(a.redirect);
  if (keys.length !== 1 || keys[0] !== "extensionPath") return false;
  const p = a.redirect.extensionPath;
  const name = typeof p === "string" && p.startsWith("/src/stand-ins/") ? p.slice("/src/stand-ins/".length) : "";
  if (!Object.values(TYPE_FILES).includes(name)) return false;
  const c = rule.condition || {};
  if (!Array.isArray(c.requestDomains) || !c.requestDomains.length) return false;
  if (!Array.isArray(c.resourceTypes) || !c.resourceTypes.length) return false;
  if (c.resourceTypes.some((t) => !ALLOWED_TYPES.includes(t))) return false;
  return true;
}

// The id of a block rule (priority 1) of a static ruleset that blocks every
// request to `host` and its subdomains with no other condition, or null.
export function wholeHostBlock(rules, host) {
  const h = String(host).toLowerCase();
  for (const r of rules || []) {
    if (!r || !r.action || r.action.type !== "block") continue;
    const c = r.condition || {};
    const other = Object.keys(c).filter((k) => k !== "requestDomains");
    if (other.length) continue;
    const doms = c.requestDomains || [];
    if (doms.some((d) => h === d || h.endsWith("." + d))) return r.id;
  }
  return null;
}

// Chrome --host-resolver-rules: the probe hosts go to the local server, every
// other name fails, so the browsers reach nothing on the internet.
export function hostResolverRules(port, hosts = [...PAGE_HOSTS, REQUEST_HOST]) {
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error("bad port " + port);
  return [...hosts.map((h) => `MAP ${h} 127.0.0.1:${port}`), "MAP * ~NOTFOUND"].join(", ");
}

// Result of one request from the page.
//   serverHits  requests with this tag that the local server received
//   finalUrl    address of the response, from the DevTools log ("" if none)
//   errorText   net error from the DevTools log ("" if none)
// "leaked" wins: one request that reached the server is a leak.
export function classify({ serverHits = 0, finalUrl = "", errorText = "" } = {}) {
  if (serverHits > 0) return "leaked";
  if (/^chrome-extension:\/\//.test(finalUrl)) return "served";
  if (/ERR_BLOCKED_BY_CLIENT/.test(errorText)) return "blocked";
  if (errorText) return "failed";
  return "no-request";
}

// The host part of a chrome-extension:// address: the extension id, or the
// per-session id of use_dynamic_url.
export function extensionHost(url) {
  const m = /^chrome-extension:\/\/([a-z0-9-]+)\//i.exec(String(url || ""));
  return m ? m[1] : "";
}

// Tags make each probe request unique, so the server log can count it.
export function tagUrl(kind, tag, host = REQUEST_HOST) {
  const file = TYPE_FILES[kind] || "x.bin";
  return `http://${host}/sa/${encodeURIComponent(tag)}/${file}`;
}
export function tagOfPath(path) {
  const m = /^\/sa\/([^/]+)\//.exec(String(path || ""));
  return m ? decodeURIComponent(m[1]) : "";
}
