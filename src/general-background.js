/**
 * General-list UI worker: icon glow, DNR enable/allow sync, manual Update signal.
 * Does not touch Twitch / YouTube / Kick playback scripts.
 * Filter lists: refreshed from the "gecko-refresh" alarm (every 3 h, at most
 * one real run per 12 h, per-list expiry respected) and on popup Update.
 */
importScripts("settings/features.js", "general-settings.js", "general/filter-options.js", "general/never-block-captcha.js", "threat/psl.js", "threat/protected-hosts.js", "threat/compile.js", "general/update.js", "general/cosmetic-parse.js", "general/list-store.js",
  "feed/config.js", "feed/keys.js", "feed/canonical.js", "feed/schema.js", "feed/verify.js", "feed/compile.js", "feed/client.js");
const TC = self.GeckoThreatCompile;
const FC = self.GeckoFeedClient;
const CP = self.GeneralCosmeticParse;
const GU = self.GeneralAdblockUpdate;

const GS = self.GeneralSettings;
const KEYS = GS.STORAGE_KEYS;

// Relative to this worker (src/). Bare "icons/..." fails in Chrome with "Failed
// to fetch"; a leading "/" works but the packager only follows relative paths.
const ICON_WORKING = {
  16: "../icons/icon16-working.png",
  48: "../icons/icon48-working.png",
  128: "../icons/icon128-working.png",
};
const ICON_OFF = {
  16: "../icons/icon16-off.png",
  48: "../icons/icon48-off.png",
  128: "../icons/icon128-off.png",
};

// Security review L-5: every DNR write (dynamic rules, enabled rulesets,
// session rules) goes through this one queue, one section at a time. Two
// writers that read the rules and then write the same id range (a list
// rebuild and the lists switch, two threat rebuilds, two "Never block"
// syncs) used to interleave; the second write failed on duplicate ids and the
// refreshed lists fell back to the packed ones. Sections are short and local:
// list downloads and feed fetches run outside them.
// Not reentrant: code inside a section must never wait for another
// dnrExclusive() call (it would wait for itself). Engine calls made inside a
// section get listDeps() without `exclusive`; only refreshLists() passes it.
// Backstop: a section that has not settled DNR_SECTION_MAX_MS after it
// STARTED (a lost callback) stops holding the queue, so one stuck run cannot
// block every later DNR write until the worker restarts. The timer starts
// with the section, not when it is queued: sections queued together must
// still run one after another. Real sections take seconds. The caller then
// gets DNR_TIMED_OUT ({ok:false, reason, timedOut}), so its own chain
// (settings sync, refresh, revert) moves on too. A stuck section that wakes
// up after the backstop can still write next to the next one; no backstop
// can prevent that.
const DNR_SECTION_MAX_MS = 120000;
const DNR_TIMED_OUT = Object.freeze({ ok: false, reason: "DNR update timed out", error: "DNR update timed out", timedOut: true });
let dnrQueue = Promise.resolve();
function dnrExclusive(op) {
  let release;
  const slot = new Promise((resolve) => {
    release = resolve;
  });
  const prev = dnrQueue;
  dnrQueue = slot;
  return prev.then(() => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      console.warn("adgecko: a DNR update took over " + DNR_SECTION_MAX_MS / 1000 + " s; not waiting for it any longer");
      release();
      resolve(DNR_TIMED_OUT);
    }, DNR_SECTION_MAX_MS);
    let run;
    try {
      run = Promise.resolve(op());
    } catch (e) {
      run = Promise.reject(e);
    }
    run.then((value) => {
      clearTimeout(timer);
      release();
      resolve(value);
    }, (e) => {
      clearTimeout(timer);
      release();
      reject(e);
    });
  }));
}

// What the lists switch and the per-site allow rules follow: `settings` and
// `siteOverrides`, through legacyMirror (the same derivation that writes the
// generalEnabled / generalAllowedOrigins mirrors). The mirror values are not
// read, so a stale mirror cannot give wrong rules (CONCERNS M3). The rule
// update starts from the mirror write (storage.onChanged); when that write
// fails, syncFromSettings starts it itself (audit of 0.3.28, MEDIUM-05).
// Before the first migration (no `settings` key) the old keys decide, as
// before.
function readListsState() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["settings", "siteOverrides", KEYS.enabled, KEYS.allowedOrigins], (got) => {
      void chrome.runtime.lastError;
      const s = got || {};
      if (s.settings && typeof s.settings === "object") {
        const m = self.GeckoFeatures.legacyMirror(s.settings, s.siteOverrides);
        resolve({ enabled: m.generalEnabled, allowedOrigins: m.generalAllowedOrigins });
        return;
      }
      resolve({ enabled: s[KEYS.enabled] !== false, allowedOrigins: Array.isArray(s[KEYS.allowedOrigins]) ? s[KEYS.allowedOrigins] : [] });
    });
  });
}

// The icon for all tabs. A tab can have its own (paintTab).
function setIcon(enabled) {
  const path = enabled ? ICON_WORKING : ICON_OFF;
  try {
    chrome.action.setIcon({ path }, () => {
      const err = chrome.runtime.lastError;
      if (err) console.warn("adgecko: toolbar icon not set:", err.message);
    });
    chrome.action.setTitle({ title: enabled ? TITLE_ON : TITLE_OFF });
  } catch {
    /* action API unavailable in tests */
  }
  repaintTabs(enabled);
}

// Called inside a DNR queue section only (applyGeneralStateNow).
function enableRuleset(enabled) {
  if (!chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateEnabledRulesets) {
    return Promise.resolve({ ok: false, error: "dnr-missing" });
  }
  const update = enabled
    ? { enableRulesetIds: [GS.RULESET_ID], disableRulesetIds: [] }
    : { enableRulesetIds: [], disableRulesetIds: [GS.RULESET_ID] };
  return new Promise((resolve) => {
    try {
      chrome.declarativeNetRequest.updateEnabledRulesets(update, () => {
        const err = chrome.runtime.lastError;
        if (err) resolve({ ok: false, error: err.message || String(err) });
        else resolve({ ok: true });
      });
    } catch (e) {
      resolve({ ok: false, error: String(e && e.message || e) });
    }
  });
}

// syncAllowRules removes only ids in [ALLOW_RULE_ID_BASE, + ALLOW_RULE_MAX):
// build at most that many rules so an id is never left behind and re-added.
const ALLOW_RULE_MAX = 10000;

function buildAllowRules(origins) {
  const rules = [];
  const seen = new Set();
  let id = GS.ALLOW_RULE_ID_BASE;
  for (const origin of origins || []) {
    if (rules.length >= ALLOW_RULE_MAX) break;
    if (!origin || GS.isHardExcludedOrigin(origin)) continue;
    let host;
    try {
      host = new URL(origin).hostname;
    } catch {
      continue;
    }
    if (!host || GS.isHardExcludedHost(host)) continue;
    // http:// and https:// origins of one host share one initiatorDomains rule.
    if (seen.has(host)) continue;
    seen.add(host);
    rules.push({
      id: id++,
      priority: 10000,
      action: { type: "allow" },
      condition: {
        initiatorDomains: [host],
        resourceTypes: [
          "main_frame",
          "sub_frame",
          "stylesheet",
          "script",
          "image",
          "font",
          "object",
          "xmlhttprequest",
          "ping",
          "media",
          "websocket",
          "other",
        ],
      },
    });
  }
  return rules;
}

// Called inside a DNR queue section only (applyGeneralStateNow).
function syncAllowRules(origins) {
  if (!chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateDynamicRules) {
    return Promise.resolve({ ok: false, error: "dnr-missing" });
  }
  return new Promise((resolve) => {
    // Every path resolves (also a throw inside a callback): this runs in a
    // DNR queue section, and a promise that never settles would hold it.
    const fail = (e) => resolve({ ok: false, error: String(e && e.message || e) });
    try {
      chrome.declarativeNetRequest.getDynamicRules((existing) => {
        try {
          void chrome.runtime.lastError;
          const removeRuleIds = (existing || [])
            .filter((r) => r.id >= GS.ALLOW_RULE_ID_BASE && r.id < GS.ALLOW_RULE_ID_BASE + ALLOW_RULE_MAX)
            .map((r) => r.id);
          const addRules = buildAllowRules(origins);
          chrome.declarativeNetRequest.updateDynamicRules(
            { removeRuleIds, addRules },
            () => {
              const err = chrome.runtime.lastError;
              if (err) resolve({ ok: false, error: err.message || String(err) });
              else resolve({ ok: true, count: addRules.length });
            },
          );
        } catch (e) {
          fail(e);
        }
      });
    } catch (e) {
      fail(e);
    }
  });
}

// User "Never block" override (priority 2,000,020, all resource types
// incl. main_frame): beats the threat tier and the priority-1 list rules, so it
// also opens a page the filter lists block from opening. Domains in storage key
// `threatAllowDomains`; the text box comes with the settings page.
const THREAT_ALLOW_KEY = "threatAllowDomains";
const THREAT_ALLOW_ID_BASE = 950000;
const THREAT_ALLOW_MAX = 1000;
// Install, startup and every change of the key each start one: queued, so
// two quick changes never both add the same ids. Each run reads the key when
// its turn comes, so the last run always writes the newest list.
function syncThreatAllowRules() {
  return dnrExclusive(syncThreatAllowRulesNow);
}

function syncThreatAllowRulesNow() {
  if (!TC || !chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateDynamicRules) {
    return Promise.resolve({ ok: false, error: "dnr-missing" });
  }
  return new Promise((resolve) => {
    // Every path resolves (see syncAllowRules).
    const fail = (e) => resolve({ ok: false, error: String(e && e.message || e) });
    try {
      chrome.storage.local.get([THREAT_ALLOW_KEY], (s) => {
        try {
          void chrome.runtime.lastError;
          const domains = Array.isArray(s && s[THREAT_ALLOW_KEY]) ? s[THREAT_ALLOW_KEY] : [];
          chrome.declarativeNetRequest.getDynamicRules((existing) => {
            try {
              void chrome.runtime.lastError;
              const removeRuleIds = (existing || [])
                .filter((r) => r.id >= THREAT_ALLOW_ID_BASE && r.id < THREAT_ALLOW_ID_BASE + THREAT_ALLOW_MAX)
                .map((r) => r.id);
              const addRules = TC.buildUserAllowRules(domains, THREAT_ALLOW_ID_BASE, THREAT_ALLOW_MAX);
              chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules }, () => {
                const err = chrome.runtime.lastError;
                resolve(err ? { ok: false, error: err.message || String(err) } : { ok: true, count: addRules.length });
              });
            } catch (e) {
              fail(e);
            }
          });
        } catch (e) {
          fail(e);
        }
      });
    } catch (e) {
      fail(e);
    }
  });
}

// ---- feature switches (src/settings/features.js) ----
// `settings` / `siteOverrides` are the source of truth (popup, settings page).
// The worker migrates the old keys once and keeps generalEnabled /
// generalAllowedOrigins as derived mirrors (their change starts
// applyGeneralState, which reads the settings: readListsState), the `threat`
// ruleset on/off, and feedPaused.
const FEAT = self.GeckoFeatures;
let threatOn = null; // unknown until the first sync at worker start

// Migration, added in 0.3.0: delete the old-key part when upgrades from
// 0.2.21 or older are no longer supported. The write of default settings on
// a fresh install (no `settings` key) stays.
async function migrateSettings() {
  const stored = await localGet(["settings", "siteOverrides", "generalEnabled", "generalAllowedOrigins"]).catch(() => ({}));
  const migrated = FEAT.migrateLegacy(stored);
  if (migrated) await localSet({ settings: migrated.settings, siteOverrides: migrated.siteOverrides }).catch(() => {});
}

// Called inside a DNR queue section only (syncFromSettings).
function setThreatRuleset(on) {
  return new Promise((resolve) => {
    try {
      chrome.declarativeNetRequest.updateEnabledRulesets(on ? { enableRulesetIds: ["threat"], disableRulesetIds: [] } : { enableRulesetIds: [], disableRulesetIds: ["threat"] }, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

// Owner decision 3, Option A (2026-11-27): the static `ubo-youtube` ruleset
// follows the master switch (settings.enabled) only. The lists switch and a
// per-site Allow leave it on. The uBO YouTube scriptlets and the two YouTube
// hide sheets are content scripts and keep running (D-3). null = not written
// by this worker yet, so each worker start writes it once. Chrome can put a
// static ruleset back to its manifest default (enabled) on an update; the
// first sync of the new worker and onInstalled / onStartup write it again.
let uboYoutubeOn = null;
// Counts the "write it again" requests (install, update, browser start). A
// sync that was between its DNR call and its result when such a request came
// must not record its result: the request asks for one more write.
let uboYoutubeAgain = 0;
// Called inside a DNR queue section only (syncFromSettings). Fail-open: on an
// error the ruleset stays as it was, the value stays unknown and the next sync
// tries again.
function setUboYoutubeRuleset(on) {
  return new Promise((resolve) => {
    try {
      chrome.declarativeNetRequest.updateEnabledRulesets(on ? { enableRulesetIds: ["ubo-youtube"], disableRulesetIds: [] } : { enableRulesetIds: [], disableRulesetIds: ["ubo-youtube"] }, () => {
        const err = chrome.runtime.lastError;
        if (err) {
          console.warn("adgecko: ubo-youtube ruleset not switched:", err.message || String(err));
          resolve(false);
        } else resolve(true);
      });
    } catch (e) {
      console.warn("adgecko: ubo-youtube ruleset not switched:", e && e.message);
      resolve(false);
    }
  });
}

// The last rebuild installed refreshed threat rules (listState.threatRules,
// which switching the tier off leaves as it was) but none is installed now.
// Called inside a DNR queue section only (syncFromSettings).
async function threatRulesMissing() {
  try {
    const deps = listDeps();
    if (!((((await deps.getState()) || {}).threatRules) > 0)) return false;
    return !(await deps.getDynamicRules()).some((r) => GU.isThreatRule(r.id));
  } catch {
    return false;
  }
}

let settingsQueue = Promise.resolve();
function syncFromSettings() {
  const run = settingsQueue.then(async () => {
    await settingsReady;
    const stored = await localGet(["settings", "siteOverrides", "generalEnabled", "generalAllowedOrigins", "feedPaused"]).catch(() => ({}));
    if (!stored.settings) return;
    const s = FEAT.normalizeSettings(stored.settings);
    const mirror = FEAT.legacyMirror(stored.settings, stored.siteOverrides);
    const patch = {};
    if (stored.generalEnabled !== mirror.generalEnabled) patch.generalEnabled = mirror.generalEnabled;
    if (JSON.stringify(stored.generalAllowedOrigins || []) !== JSON.stringify(mirror.generalAllowedOrigins)) patch.generalAllowedOrigins = mirror.generalAllowedOrigins;
    const paused = !(s.enabled && s.features.threatFeed);
    if ((stored.feedPaused === true) !== paused) patch.feedPaused = paused;
    if (Object.keys(patch).length) {
      // The mirror write starts the rule update (storage.onChanged). When it
      // fails (a full storage.local), the update runs from here: it reads
      // `settings` itself, so the rules follow the new choice anyway (audit
      // of 0.3.28, MEDIUM-05). localSet records the error for the popup.
      const wrote = await localSet(patch).then(() => true, () => false);
      if (!wrote) {
        console.warn("adgecko: mirror sync failed, applying from settings:", Object.keys(patch).join(", "));
        if ("generalEnabled" in patch || "generalAllowedOrigins" in patch) applyGeneralState();
        if ("feedPaused" in patch) applyCachedFeed();
      }
    }
    // No mirror write means no rule update, but the rules can still be wrong:
    // an update that ran between two quick changes used the value in between.
    if (!("generalEnabled" in patch || "generalAllowedOrigins" in patch)) catchUpGeneralState().catch(() => {});
    const nextThreat = s.enabled && s.features.threatTier;
    if (nextThreat !== threatOn) {
      // One DNR queue section: a list swap running now finishes first (and
      // used the old value); the next one sees the new value. The storage
      // patch above stays outside: it starts applyGeneralState, which queues.
      await dnrExclusive(async () => {
        const firstSync = threatOn === null;
        threatOn = nextThreat;
        await setThreatRuleset(nextThreat);
        // A real switch rebuilds or removes the refreshed rules. At worker
        // start they are normally in place already, but the switch itself may
        // have woken this worker: "off" in the previous worker removed them
        // and this first sync already reads "on". So look instead of assuming.
        if (!nextThreat) await GU.removeThreatRules(listDeps()).catch(() => {});
        else if (!firstSync || await threatRulesMissing()) await GU.rebuildThreatRules(listDeps()).catch(() => {});
      });
      // The feed's snapshot fallback follows the threat tier (review
      // 2026-11-16 WP-20). Not awaited: the feed queues its own DNR write.
      applyCachedFeed();
    }
    const nextUbo = s.enabled;
    if (nextUbo !== uboYoutubeOn) {
      const again = uboYoutubeAgain;
      const done = await dnrExclusive(() => setUboYoutubeRuleset(nextUbo));
      // false, or DNR_TIMED_OUT: unknown, so the next sync writes again. The
      // same when a "write it again" request came during this call.
      uboYoutubeOn = done === true && again === uboYoutubeAgain ? nextUbo : null;
    }
  });
  settingsQueue = run.catch(() => {});
  return run;
}

// Every worker start: migrate once, then line the derived state up.
const settingsReady = migrateSettings().catch(() => {});
syncFromSettings();

// ---- signed threat feed (dormant until configured; src/feed/) ----
function feedDeps() {
  const dnr = chrome.declarativeNetRequest;
  const getKey = (key) => new Promise((resolve) => chrome.storage.local.get([key], (s) => {
    void chrome.runtime.lastError;
    resolve(s ? s[key] : undefined);
  }));
  const manifest = () => {
    try {
      return chrome.runtime.getManifest() || {};
    } catch {
      return {};
    }
  };
  return {
    config: self.GeckoFeedConfig,
    keys: { feedKeys: self.GeckoFeedKeys.FEED_KEYS, killKeys: self.GeckoFeedKeys.KILL_KEYS },
    manifest,
    extensionVersion: manifest().version,
    protectedReason: self.GeckoProtectedHosts.protectedReason,
    fetch: (url, init) => {
      const origin = self.GeckoFeedConfig.FEED_ORIGIN;
      if (!origin || !url.startsWith(origin + "/")) return Promise.reject(new Error("not the feed host"));
      return fetch(url, init);
    },
    now: () => Date.now(),
    getState: async () => (await getKey(FC.STATE_KEY)) || {},
    setState: async (patch) => {
      const cur = (await getKey(FC.STATE_KEY)) || {};
      const next = Object.assign({}, cur, patch);
      next.text = FC.statusText(next, false);
      await localSet({ [FC.STATE_KEY]: next });
    },
    getCache: async () => (await getKey(FC.CACHE_KEY)) || {},
    setCache: (cache) => localSet({ [FC.CACHE_KEY]: cache }),
    // From `settings` (the source of the feedPaused mirror), so a failed
    // mirror write cannot leave the feed in the old state (audit of 0.3.28,
    // MEDIUM-05). Before the first migration the old key decides.
    getPaused: async () => {
      const set = await getKey("settings");
      if (set && typeof set === "object") {
        const s = FEAT.normalizeSettings(set);
        return !(s.enabled && s.features.threatFeed);
      }
      return (await getKey(FC.PAUSE_KEY)) === true;
    },
    // The packed snapshot is the packed threat set: not used with the threat
    // tier off (review 2026-11-16 WP-20).
    // Since 0.3.29 the snapshot file is not in the package while the feed is
    // dormant (owner decision 48; scripts/lib/package_files.py NOT_PACKED).
    // A build without the file has no fallback: not allowed, so the feed
    // installs no rules from it and says "none".
    snapshotAllowed: async () => {
      const s = FEAT.normalizeSettings(await getKey("settings"));
      return !!(s.enabled && s.features.threatTier) && await snapshotPacked();
    },
    getSessionRules: () => new Promise((resolve) => dnr.getSessionRules((r) => {
      void chrome.runtime.lastError;
      resolve(r || []);
    })),
    // The write goes through the DNR queue like every other DNR write. The
    // read before it (feed rule ids) needs no lock: the feed is the only
    // writer of session rules and feedRun() runs one feed operation at a time.
    updateSessionRules: (opts) => dnrExclusive(() => cb((done) => dnr.updateSessionRules(opts, done))).then((r) => {
      if (r === DNR_TIMED_OUT) throw new Error(r.reason);
      return r;
    }),
    loadSnapshot: async () => {
      const res = await fetch(chrome.runtime.getURL(SNAPSHOT_PATH));
      if (!res.ok) throw new Error("no packed snapshot in this build");
      return res.json();
    },
  };
}

// Is the snapshot file in this build? Asked one time for each worker start,
// and only by a feed that is set up. The body is not kept (0.5 MB).
const SNAPSHOT_PATH = "src/rules/threat-snapshot.json";
let snapshotHere = null;
function snapshotPacked() {
  if (!snapshotHere) {
    snapshotHere = fetch(chrome.runtime.getURL(SNAPSHOT_PATH)).then((res) => {
      try { if (res.body && typeof res.body.cancel === "function") res.body.cancel().catch(() => {}); } catch { /* not a stream */ }
      return res.ok === true;
    }, () => false);
  }
  return snapshotHere;
}

// One feed operation at a time (alarm check, startup re-apply, pause switch).
let feedQueue = Promise.resolve();
function feedRun(op) {
  if (!FC || !chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateSessionRules) return Promise.resolve({ ok: false, reason: "unavailable" });
  const run = feedQueue.then(() => op(feedDeps())).catch((e) => ({ ok: false, reason: String(e && e.message || e) }));
  feedQueue = run.catch(() => {});
  return run;
}
const applyCachedFeed = () => feedRun((d) => FC.applyCached(d));
const checkFeedNow = () => feedRun((d) => FC.checkFeed(d));

// Called inside a DNR queue section only (applyGeneralStateNow). Never rejects.
function ensureListAllowRule() {
  return new Promise((resolve) => {
    try {
      const feed = FC && FC.configured(feedDeps());
      const rule = GU.listAllowRule(chrome.runtime.id, feed && feed.ok ? [new URL(feed.origin).hostname] : []);
      chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [rule.id], addRules: [rule] }, () => {
        const err = chrome.runtime.lastError;
        if (err) console.warn("adgecko: list allow rule:", err.message);
        resolve();
      });
    } catch (e) {
      console.warn("adgecko: list allow rule:", e && e.message);
      resolve();
    }
  });
}

// The popup's switch and "Allow this page" both write storage (storage.onChanged)
// and message the worker, so each click starts two runs. Each run is one DNR
// queue section: two overlapping runs read the same rules and the second
// rebuild failed on duplicate rule ids, dropping refreshed lists back to the
// packed ones.
function applyGeneralState() {
  return dnrExclusive(applyGeneralStateNow);
}

// What the last rule update of this worker read (readListsState), as text.
// null: none ran yet.
let listsApplied = null;
// Runs a rule update only when the last one used other settings than the
// stored ones. It looks inside the queue, so after every update that is under way.
function catchUpGeneralState() {
  return dnrExclusive(async () => {
    if (listsApplied === null || JSON.stringify(await readListsState()) === listsApplied) return;
    await applyGeneralStateNow();
  });
}

async function applyGeneralStateNow() {
  await ensureListAllowRule();
  // The user's "Never block" override first: the lists work below can
  // load the 5 MB packed ruleset (syncPackedAllows), and the override must not
  // wait for that. Independent of the lists switch. Never rejects.
  await syncThreatAllowRulesNow();
  const lists = await readListsState();
  listsApplied = JSON.stringify(lists);
  const enabled = lists.enabled;
  currentEnabled = enabled;
  setIcon(enabled);
  let ruleset;
  try {
    ruleset = await GU.applyEnabled(listDeps(), enabled);
  } catch (e) {
    ruleset = await enableRuleset(enabled);
  }
  const allows = enabled
    ? await syncAllowRules(lists.allowedOrigins)
    : await syncAllowRules([]);
  return { ok: true, enabled, ruleset, allows };
}

// Storage layout (worker only; the popup and content scripts never read these):
//   listState            small run metadata (see general/update.js), < a few KB
//   listData:<list name> one list's parsed payload {domains, cosmetic?}, plain
//   listData:z:<list name> the same payload gzip-compressed: { z: "gzip-b64", d }
//                        (read by this build, written only by a later one;
//                        see LIST_DATA_PACKED_WRITES)
// Before this split everything sat in one ~6 MB "generalListRefresh" key that
// was re-read and rewritten 4 times per refresh, and write errors were dropped.
const LIST_STATE_KEY = "listState";
const LIST_DATA_PREFIX = "listData:";
const LIST_DATA_Z_PREFIX = "listData:z:";
const OLD_LIST_STATE_KEY = "generalListRefresh";

function cb(fn) {
  return new Promise((resolve, reject) => {
    fn(() => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message || String(err)));
      else resolve();
    });
  });
}

function localGet(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (s) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message || String(err)));
      else resolve(s || {});
    });
  });
}

// Every storage.local write in the worker goes through here: a failure (quota,
// I/O) is remembered and shown in the popup's list status instead of vanishing.
let lastWriteError = null;
async function localSet(items) {
  try {
    await cb((done) => chrome.storage.local.set(items, done));
  } catch (e) {
    recordWriteError(e, Object.keys(items));
    throw e;
  }
}
async function localRemove(keys) {
  try {
    await cb((done) => chrome.storage.local.remove(keys, done));
  } catch (e) {
    recordWriteError(e, keys);
    throw e;
  }
}
function recordWriteError(e, keys) {
  const record = { message: String(e && e.message || e), keys: [].concat(keys || []).slice(0, 3), at: Date.now() };
  lastWriteError = record;
  console.warn("adgecko: storage write failed:", record.message);
  // Small key, so this usually still fits when a big payload write did not.
  // Raw set (no recursion into recordWriteError); same queue as setListState.
  const run = stateQueue.then(async () => {
    const cur = (await localGet([LIST_STATE_KEY]).catch(() => ({})))[LIST_STATE_KEY] || {};
    await new Promise((resolve) => {
      chrome.storage.local.set({ [LIST_STATE_KEY]: Object.assign({}, cur, { lastError: record }) }, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  });
  stateQueue = run.catch(() => {});
}

// One-time move from the old single key. One list at a time, so peak storage
// is the old blob plus one list (the whole copy would not fit next to it):
// write the list's payload key, read it back and check it, then drop that
// list's arrays from the old blob. Resumable after a crash at any point; the
// old key is removed only once the new state key reads back.
// Migration, added in 0.3.0: delete when upgrades from 0.2.21 or older are
// no longer supported.
async function migrateListStorage() {
  const s = await localGet([OLD_LIST_STATE_KEY]);
  const old = s[OLD_LIST_STATE_KEY];
  if (!old || typeof old !== "object") return { migrated: false };
  const lists = Object.assign({}, old.lists || {});
  for (const name of Object.keys(lists)) {
    const entry = lists[name];
    if (!entry || !Array.isArray(entry.domains)) continue; // moved already
    const payload = { domains: entry.domains };
    if (entry.cosmetic) payload.cosmetic = entry.cosmetic;
    const key = LIST_DATA_PREFIX + name;
    await localSet({ [key]: payload });
    const back = (await localGet([key]))[key];
    if (!back || !Array.isArray(back.domains) || back.domains.length !== entry.domains.length) {
      throw new Error("list storage migration: " + name + " did not read back");
    }
    lists[name] = Object.assign(GU.listMeta(entry), { count: entry.domains.length, cosmetic: !!entry.cosmetic });
    old.lists = lists;
    await localSet({ [OLD_LIST_STATE_KEY]: old });
  }
  const next = Object.assign({}, old, { lists, schema: 2 });
  await localSet({ [LIST_STATE_KEY]: next });
  const back = (await localGet([LIST_STATE_KEY]))[LIST_STATE_KEY];
  if (!back || back.schema !== 2) throw new Error("list storage migration: state did not read back");
  await localRemove([OLD_LIST_STATE_KEY]);
  return { migrated: true, lists: Object.keys(lists).length };
}

let migrationReady = null;
function storageReady() {
  if (!migrationReady) {
    migrationReady = migrateListStorage().catch((e) => {
      recordWriteError(e, [OLD_LIST_STATE_KEY]);
      return { migrated: false, error: String(e && e.message || e) };
    });
  }
  return migrationReady;
}

async function getListState() {
  await storageReady();
  return (await localGet([LIST_STATE_KEY]))[LIST_STATE_KEY] || {};
}

// Serialized so two patches never read the same old state.
let stateQueue = Promise.resolve();
function setListState(patch) {
  const run = stateQueue.then(async () => {
    await storageReady();
    const cur = (await localGet([LIST_STATE_KEY]))[LIST_STATE_KEY] || {};
    await localSet({ [LIST_STATE_KEY]: Object.assign({}, cur, patch, { schema: 2 }) });
  });
  stateQueue = run.catch(() => {});
  return run;
}

// List payloads can be stored gzip-compressed as base64 text under
// listData:z:<name> ({ z: "gzip-b64", d }); chrome.storage keeps strings, not
// bytes. The packed copy has its own key, so an older build never reads a
// payload shape it does not know: it finds listData:<name> missing and
// downloads the list again.
//
// The change comes in two releases, so that a step back to the release before
// stays safe:
//   phase 1 (LIST_DATA_PACKED_WRITES = false): the worker READS a packed copy
//     but still WRITES the plain copy. It also cleans up: when both keys
//     exist the plain copy wins and the packed key is removed (an older build
//     wrote the plain copy later, so it is the newer one); a packed copy that
//     cannot be read is removed alone; a packed key of a list with no entry in
//     listState, or with a plain copy next to it, is removed before each
//     refresh (dropStalePackedListData).
//   phase 2 (LIST_DATA_PACKED_WRITES = true, a later release): the worker
//     writes the packed copy. A step back to a phase 1 build then reads it.
// Do not turn the constant on in the same release that first reads the packed
// key: a build older than phase 1 leaves packed keys in storage for ever and
// writes plain copies next to them (10 MB quota).
const LIST_DATA_PACKED_WRITES = false;
const LIST_PACK = "gzip-b64";
// gzip of the text "ok": tells "this payload is bad" from "this worker cannot
// decompress right now" (see unpackListData).
const GZIP_PROBE = "H4sIAAAAAAAC/8vPBgBH3dx5AgAAAA==";
async function streamBytes(bytes, stream) {
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(out);
}
function toB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}
// null when this worker cannot compress (no CompressionStream) or it fails.
async function packListData(payload) {
  if (typeof CompressionStream !== "function" || !payload || typeof payload !== "object") return null;
  try {
    const json = new TextEncoder().encode(JSON.stringify(payload));
    return { z: LIST_PACK, d: toB64(await streamBytes(json, new CompressionStream("gzip"))) };
  } catch {
    return null;
  }
}
async function gunzipWorks() {
  try {
    const raw = await streamBytes(fromB64(GZIP_PROBE), new DecompressionStream("gzip"));
    return new TextDecoder().decode(raw) === "ok";
  } catch {
    return false;
  }
}
// One of:
//   { payload }     the unpacked payload
//   { bad: true }   the stored value is not a packed payload this build can
//                   read, now or later: the caller removes the packed key
//   { skip: true }  this worker cannot decompress (no DecompressionStream, or
//                   it fails also for a known good input): the caller deletes
//                   nothing
async function unpackListData(stored) {
  if (!stored || stored.z !== LIST_PACK || typeof stored.d !== "string") return { bad: true };
  if (typeof DecompressionStream !== "function") return { skip: true };
  let bytes;
  try {
    bytes = fromB64(stored.d);
  } catch {
    return { bad: true };
  }
  let text;
  try {
    text = new TextDecoder().decode(await streamBytes(bytes, new DecompressionStream("gzip")));
  } catch {
    return (await gunzipWorks()) ? { bad: true } : { skip: true };
  }
  try {
    const p = JSON.parse(text);
    return p && typeof p === "object" ? { payload: p } : { bad: true };
  } catch (e) {
    return e instanceof SyntaxError ? { bad: true } : { skip: true };
  }
}
const listDataKeys = (n) => [LIST_DATA_Z_PREFIX + n, LIST_DATA_PREFIX + n];
// A build can keep the list payloads in a store of its own: an object
// GeckoListStore with get(names), set(name, payload), remove(names) and
// present(names), each a promise. The Firefox build has one
// (firefox/src/platform.js, IndexedDB of the background page): Firefox sends
// each storage.local change, with the old and the new value, to every open
// document where a content script listens, so megabytes written there cost
// every tab. The Chrome build makes its store here, from
// src/general/list-store.js (IndexedDB of the extension, since 0.3.29): the
// payloads are megabytes, and chrome.storage.local holds 10 MB. That store
// also moves what an older version left in storage.local. Only a worker with
// no IndexedDB, or whose database does not open (usable() false), keeps the
// payloads in chrome.storage.local, as before.
function makeListStore() {
  if (typeof globalThis !== "undefined" && globalThis.GeckoListStore) return globalThis.GeckoListStore;
  const L = typeof self !== "undefined" ? self.GeneralListStore : null;
  if (!L || typeof indexedDB === "undefined" || !indexedDB) return null;
  const local = chrome.storage.local;
  return L.create({
    indexedDB,
    oldNames: () => GU.SOURCES.map((s) => s.name).concat(GU.RETIRED_LISTS),
    oldBytes: (keys) => new Promise((resolve) => {
      // No size call: say "something is there", so the move looks itself.
      if (typeof local.getBytesInUse !== "function") return resolve(1);
      return local.getBytesInUse(keys, (b) => {
        void chrome.runtime.lastError;
        resolve(b || 0);
      });
    }),
    oldGet: (keys) => localGet(keys),
    oldRemove: (keys) => cb((done) => local.remove(keys, done)),
    warn: (text) => console.warn("adgecko: " + text),
  });
}
const LIST_STORE_MADE = makeListStore();
// The store to use now, or null for chrome.storage.local.
async function listStore() {
  const s = LIST_STORE_MADE;
  if (!s) return null;
  if (typeof s.usable !== "function") return s;
  try {
    return (await s.usable()) ? s : null;
  } catch {
    return null;
  }
}
// The move of an older version's lists starts with the worker. It must not
// wait for the first read of a list: a worker that gets no message and whose
// refresh finds every list unchanged never reads one (seen in Chromium with
// scripts/chrome-storage-probe.mjs).
listStore();
const isQuotaError = (e) => /quota/i.test(String(e && e.message || e));
// One read, write or clean-up of list payloads at a time. A write has both
// keys of a list in storage for a moment (new copy written, other copy not
// yet removed). A read in that moment would take the plain copy and remove
// the packed key; with packed writes on, that is the new copy, and the write
// then removes the plain one: no copy left.
let listDataQueue = Promise.resolve();
function listDataExclusive(fn) {
  const run = listDataQueue.then(fn);
  listDataQueue = run.catch(() => {});
  return run;
}

// Removes the listData:z:<name> keys that nothing needs:
//   - the list is not in `keep` (a Set of list names). Such a key is left
//     behind when a build that does not know the packed key ran in between
//     and reverted or dropped the list;
//   - the list is in `keep`, but a plain copy is stored too. That build then
//     downloaded the list again, so the plain copy is the newer one.
// Both would fill the 10 MB quota for nothing. With storage.local.getKeys
// (Chrome 130 and later; UNVERIFIED in Chrome) all packed keys are checked;
// without it only the keys of the list names this build knows. Sizes only: it
// never reads a payload.
const dropStalePackedListData = (keep) => listDataExclusive(() => dropStalePackedNow(keep));
async function dropStalePackedNow(keep) {
  await storageReady();
  const local = chrome.storage.local;
  const bytes = (key) => new Promise((resolve) => {
    if (typeof local.getBytesInUse !== "function") return resolve(0);
    local.getBytesInUse([key], (b) => {
      void chrome.runtime.lastError;
      resolve(b || 0);
    });
  });
  let keys = null;
  if (typeof local.getKeys === "function") {
    try {
      const all = await new Promise((resolve, reject) => local.getKeys((k) => {
        const err = chrome.runtime.lastError;
        if (err || !Array.isArray(k)) reject(new Error("getKeys failed"));
        else resolve(k);
      }));
      keys = all.filter((k) => typeof k === "string" && k.startsWith(LIST_DATA_Z_PREFIX));
    } catch {
      keys = null;
    }
  }
  if (!keys) keys = GU.SOURCES.map((s) => s.name).concat(GU.RETIRED_LISTS).map((n) => LIST_DATA_Z_PREFIX + n);
  const stale = [];
  for (const k of keys) {
    const name = k.slice(LIST_DATA_Z_PREFIX.length);
    if (!keep.has(name)) stale.push(k);
    else if ((await bytes(k)) > 0 && (await bytes(LIST_DATA_PREFIX + name)) > 0) stale.push(k);
  }
  if (stale.length) await localRemove(stale);
  return stale;
}
function listDeps() {
  const dnr = chrome.declarativeNetRequest;
  return {
    fetch: (url, init) => {
      if (!GU.isListUrl(url)) return Promise.reject(new Error("not a list host"));
      return fetch(url, init);
    },
    now: () => Date.now(),
    getState: getListState,
    setState: setListState,
    getListData: (names) => listDataExclusive(async () => {
      await storageReady();
      const LIST_STORE = await listStore();
      if (LIST_STORE) return (await LIST_STORE.get(names)) || {};
      const got = await localGet([].concat(...names.map(listDataKeys)));
      const out = {};
      const drop = [];
      const bad = [];
      const skipped = [];
      for (const n of names) {
        const plain = got[LIST_DATA_PREFIX + n];
        const packed = got[LIST_DATA_Z_PREFIX + n];
        if (plain) {
          // Both keys: the plain copy wins. They exist together only when a
          // build that does not know the packed key wrote the plain copy
          // later, or when the worker stopped in the middle of a packed
          // write. A write that is still running is never seen here
          // (listDataExclusive).
          out[n] = plain;
          if (packed !== undefined) drop.push(n);
        } else if (packed !== undefined) {
          const r = await unpackListData(packed);
          if (r.payload) out[n] = r.payload;
          else if (r.bad) bad.push(n);
          else skipped.push(n);
        }
      }
      if (bad.length) console.warn("Adgecko: stored list data did not unpack, removed so the next refresh downloads it: " + bad.join(", "));
      if (skipped.length) console.warn("Adgecko: this worker cannot unpack stored list data, kept as it is: " + skipped.join(", "));
      // Only the packed key goes, never the plain one.
      const remove = drop.concat(bad).map((n) => LIST_DATA_Z_PREFIX + n);
      if (remove.length) await localRemove(remove).catch(() => {});
      return out;
    }),
    // One copy per list: the plain key, or the packed key when
    // LIST_DATA_PACKED_WRITES is on and this worker can compress. The new copy
    // is written first and the copy under the other key is removed after it,
    // so a failed write keeps the last good copy. Only when the write fails
    // for the quota does the other copy go first, and the write is tried one
    // more time; a second failure restores nothing, keeps what is still
    // stored under the written key, and is thrown (update.js records it for
    // the list, localSet records it for the popup).
    setListData: (name, payload) => listDataExclusive(async () => {
      await storageReady();
      const LIST_STORE = await listStore();
      if (LIST_STORE) {
        try {
          await LIST_STORE.set(name, payload);
        } catch (e) {
          recordWriteError(e, [LIST_DATA_PREFIX + name]);
          throw e;
        }
        return;
      }
      const packed = LIST_DATA_PACKED_WRITES ? await packListData(payload) : null;
      const key = (packed ? LIST_DATA_Z_PREFIX : LIST_DATA_PREFIX) + name;
      const other = (packed ? LIST_DATA_PREFIX : LIST_DATA_Z_PREFIX) + name;
      const items = { [key]: packed || payload };
      try {
        // Raw write: a quota failure that the second try repairs is no error
        // for the popup.
        await cb((done) => chrome.storage.local.set(items, done));
      } catch (e) {
        if (!isQuotaError(e)) {
          recordWriteError(e, [key]);
          throw e;
        }
        await localRemove([other]);
        await localSet(items);
        return;
      }
      await localRemove([other]);
    }),
    removeListData: async (names) => {
      await storageReady();
      const LIST_STORE = await listStore();
      if (LIST_STORE) return void (await LIST_STORE.remove(names));
      await localRemove([].concat(...names.map(listDataKeys)));
    },
    // Size only, so checking for a payload does not read megabytes.
    listDataPresent: async (names) => {
      await storageReady();
      const LIST_STORE = await listStore();
      if (LIST_STORE) return (await LIST_STORE.present(names)) || [];
      const local = chrome.storage.local;
      if (typeof local.getBytesInUse !== "function") {
        const got = await localGet([].concat(...names.map(listDataKeys)));
        return names.filter((n) => got[LIST_DATA_Z_PREFIX + n] || got[LIST_DATA_PREFIX + n]);
      }
      const out = [];
      for (const n of names) {
        const bytes = await new Promise((resolve) => local.getBytesInUse(listDataKeys(n), (b) => {
          void chrome.runtime.lastError;
          resolve(b || 0);
        }));
        if (bytes > 0) out.push(n);
      }
      return out;
    },
    getDynamicRules: () => new Promise((resolve) => dnr.getDynamicRules((r) => {
      void chrome.runtime.lastError;
      resolve(r || []);
    })),
    updateDynamicRules: (opts) => cb((done) => dnr.updateDynamicRules(opts, done)),
    setStaticEnabled: (on) => cb((done) => dnr.updateEnabledRulesets(
      on ? { enableRulesetIds: [GS.RULESET_ID], disableRulesetIds: [] } : { enableRulesetIds: [], disableRulesetIds: [GS.RULESET_ID] },
      done,
    )),
    setPackedRulesOff,
    loadBundled: async () => {
      const res = await fetch(chrome.runtime.getURL("src/rules/general-network.json"));
      const meta = await fetch(chrome.runtime.getURL("src/rules/dnr-merge-meta.json")).then((r) => r.json()).catch(() => ({}));
      // Pack-time $badfilter / @@ data, used for a list with no current copy.
      const packedCross = await fetch(chrome.runtime.getURL("src/rules/packed-cross.json")).then((r) => r.json()).catch(() => null);
      const pack = await packInfo();
      return { rules: await res.json(), extraIds: meta.extra_tracker_rule_id ? [meta.extra_tracker_rule_id] : [], packedCross, packedAt: pack.packedAt, packId: pack.packId };
    },
    packId: async () => (await packInfo()).packId,
    // Baseline for the per-refresh cap on new threat hosts (first refresh only).
    loadPackedThreatRules: async () => (await fetch(chrome.runtime.getURL("src/rules/threat-network.json"))).json(),
    enabled: () => currentEnabled,
    threatEnabled: () => threatOn !== false,
    cosmeticParse: CP,
    writeCosmetic,
  };
}

// When the packed lists were read (they are replaced only by newer copies),
// and a name for this set of rules: a new pack or merge numbers them anew.
// The file does not change while the worker runs.
let packInfoRead = null;
function packInfo() {
  if (!packInfoRead) {
    packInfoRead = fetch(chrome.runtime.getURL("src/rules/meta.json")).then((r) => r.json()).then((m) => ({
      packedAt: Date.parse(m.packed_at_utc) || 0,
      packId: m.packed_at_utc && m.general_network_merged_at_utc ? m.packed_at_utc + " " + m.general_network_merged_at_utc : "",
    })).catch(() => {
      packInfoRead = null;
      return { packedAt: 0, packId: "" };
    });
  }
  return packInfoRead;
}

// Switches single rules of the packed ruleset: exactly `ids` are off after it
// ([] = every rule on). Writes only a difference. Called inside a DNR queue
// section. A browser without the call keeps every rule on.
async function setPackedRulesOff(ids) {
  const dnr = chrome.declarativeNetRequest;
  if (!dnr || !dnr.updateStaticRules || !dnr.getDisabledRuleIds) return;
  let now = [];
  const read = () => cb((done) => dnr.getDisabledRuleIds({ rulesetId: GS.RULESET_ID }, (r) => { now = r || []; done(); }));
  await read();
  const want = new Set(ids);
  const have = new Set(now);
  const disableRuleIds = ids.filter((id) => !have.has(id));
  const enableRuleIds = now.filter((id) => !want.has(id));
  if (!disableRuleIds.length && !enableRuleIds.length) return;
  await cb((done) => dnr.updateStaticRules({ rulesetId: GS.RULESET_ID, disableRuleIds, enableRuleIds }, done));
  // Read back: the callers remove the downloaded rules only when this worked.
  await read();
  if (now.length !== want.size || now.some((id) => !want.has(id))) throw new Error("packed rules not switched");
}

// Cosmetic rules live in chrome.storage.local, one key per host (see
// general/cosmetic-parse.js) so each page reads only its own keys.
let bundledExtras = null;
async function loadBundledCosmetic() {
  const res = await fetch(chrome.runtime.getURL("src/rules/cosmetic-rules.json"));
  return res.json();
}

function extensionVersion() {
  try {
    return String(chrome.runtime.getManifest().version || "");
  } catch {
    return "";
  }
}

function bundledCosmeticMeta(bundled) {
  const meta = { source: "bundled", packedAt: bundled.packed_at_utc };
  const version = extensionVersion();
  if (version) meta.extVersion = version;
  return meta;
}

// The hide-rule keys (cosG, cosGF, cosKeys, cosS:<site>, ...: some 8,600 keys)
// can live in a store of the build, like the list payloads above: an object
// GeckoCosStore with get(keys), set(items) and remove(keys), each a promise.
// The Firefox build has one (firefox/src/platform.js), and its content script
// asks the background page for the keys of its page. cosMeta stays in
// chrome.storage.local in every build: it is small, and its change tells the
// content scripts to read again. Without the object (the Chrome build) every
// key is in chrome.storage.local, as before.
const COS_STORE = typeof globalThis !== "undefined" && globalThis.GeckoCosStore ? globalThis.GeckoCosStore : null;
// A read error gives {} (as before).
function cosGet(keys) {
  const raw = (list) => new Promise((resolve) => chrome.storage.local.get(list, (s) => {
    void chrome.runtime.lastError;
    resolve(s || {});
  }));
  if (!COS_STORE) return raw(keys);
  const small = keys.filter((k) => k === CP.KEY_META);
  const big = keys.filter((k) => k !== CP.KEY_META);
  return Promise.all([small.length ? raw(small) : {}, big.length ? COS_STORE.get(big).catch(() => ({})) : {}])
    .then(([a, b]) => Object.assign({}, b || {}, a));
}
async function cosSet(items) {
  if (!COS_STORE) return localSet(items);
  const big = Object.assign({}, items);
  delete big[CP.KEY_META];
  if (Object.keys(big).length) {
    try {
      await COS_STORE.set(big);
    } catch (e) {
      recordWriteError(e, Object.keys(big));
      throw e;
    }
  }
  if (Object.prototype.hasOwnProperty.call(items, CP.KEY_META)) await localSet({ [CP.KEY_META]: items[CP.KEY_META] });
  return undefined;
}
async function cosRemove(keys) {
  if (!COS_STORE) return localRemove(keys);
  const big = keys.filter((k) => k !== CP.KEY_META);
  if (big.length) await COS_STORE.remove(big);
  if (big.length !== keys.length) await localRemove([CP.KEY_META]);
  return undefined;
}

// cosMeta and the key index (cosKeys).
function readCosmeticState() {
  return cosGet([CP.KEY_META, CP.KEY_INDEX]);
}

// Every stored cosmetic key: cosKeys, plus cosMeta.keys from an install
// before 0.3.5 (or after a downgrade and upgrade, when both exist).
// Migration, added in 0.3.5 (the cosMeta.keys part): delete when upgrades
// from 0.3.4 or older are no longer supported.
function cosmeticIndexOf(state) {
  const out = new Set(Array.isArray(state[CP.KEY_INDEX]) ? state[CP.KEY_INDEX] : []);
  const meta = state[CP.KEY_META];
  if (meta && Array.isArray(meta.keys)) for (const k of meta.keys) out.add(k);
  return [...out];
}

async function writeCosmetic(data, meta) {
  if (!bundledExtras) {
    try {
      bundledExtras = (await loadBundledCosmetic()).extras || [];
    } catch {
      bundledExtras = [];
    }
  }
  const merged = CP.mergeCosmetic([{ generic: bundledExtras }, data]);
  const items = CP.toStorage(merged, meta);
  const old = cosmeticIndexOf(await readCosmeticState());
  const index = items[CP.KEY_INDEX];
  const keep = new Set(index);
  const stale = old.filter((k) => !keep.has(k));
  const metaItem = items[CP.KEY_META];
  delete items[CP.KEY_META];
  // Until the stale keys are removed, cosKeys lists them too: a worker stop
  // between these writes cannot orphan them. cosMeta goes after every rule
  // key (it is the content script's gate and change trigger).
  if (stale.length) items[CP.KEY_INDEX] = index.concat(stale);
  await cosSet(items);
  await cosSet({ [CP.KEY_META]: metaItem });
  if (stale.length) {
    await cosRemove(stale);
    await cosSet({ [CP.KEY_INDEX]: index });
  }
}

// First run / new version: seed storage from the bundled snapshot unless a
// newer refreshed set is already there. Reads cosMeta before any fetch: a
// refreshed set, or a bundled set this version already checked, costs no
// fetch or parse of cosmetic-rules.json (this runs on every refresh alarm).
// One run at a time: onInstalled and the refresh both call it at start-up,
// and they share the run in flight.
let ensuringCosmetic = null;
function ensureCosmetic() {
  if (!ensuringCosmetic) {
    ensuringCosmetic = ensureCosmeticNow().finally(() => {
      ensuringCosmetic = null;
    });
  }
  return ensuringCosmetic;
}

async function ensureCosmeticNow() {
  try {
    const state = await readCosmeticState();
    const seen = JSON.stringify(state[CP.KEY_META] || null);
    let meta = state[CP.KEY_META];
    let metaDirty = false;
    // Upgrade from 0.3.4: move the key list out of cosMeta (every frame reads
    // cosMeta). Two writes, no rule key is rewritten.
    // Migration, added in 0.3.5: delete when upgrades from 0.3.4 or older are
    // no longer supported.
    if (meta && Array.isArray(meta.keys)) {
      await cosSet({ [CP.KEY_INDEX]: cosmeticIndexOf(state) });
      meta = Object.assign({}, meta);
      delete meta.keys;
      metaDirty = true;
    }
    // Writes the slim or stamped cosMeta only if nothing (a list refresh, a
    // revert) wrote a new cosMeta since the read above.
    const saveMeta = async () => {
      if (!metaDirty) return;
      const now = await readCosmeticState();
      if (JSON.stringify(now[CP.KEY_META] || null) !== seen) return;
      await localSet({ [CP.KEY_META]: meta });
    };
    // 0.3.8: a compact generic sheet for child frames. A stored copy from
    // an earlier version has the full list (cosG) but not this key; add it
    // without fetching the bundle or the lists. readCosmeticState only loads
    // cosMeta and the index, so the index tells us whether the key exists.
    if (CP.frameGenericList && !cosmeticIndexOf(state).includes(CP.KEY_GENERIC_FRAME)) {
      const extra = await cosGet([CP.KEY_GENERIC, CP.KEY_GENERIC_FRAME]);
      if (typeof extra[CP.KEY_GENERIC] === "string" && extra[CP.KEY_GENERIC_FRAME] == null) {
        const frame = CP.frameGenericList(extra[CP.KEY_GENERIC].split("\n")).join("\n");
        const index = cosmeticIndexOf(state).concat(CP.KEY_GENERIC_FRAME);
        await cosSet({ [CP.KEY_GENERIC_FRAME]: frame, [CP.KEY_INDEX]: index });
      }
    }
    const version = extensionVersion();
    if (meta && (meta.source === "refresh" || (version && meta.extVersion === version))) {
      await saveMeta();
      return;
    }
    let bundled;
    try {
      bundled = await loadBundledCosmetic();
    } catch {
      await saveMeta();
      return;
    }
    bundledExtras = bundled.extras || [];
    if (meta && meta.packedAt === bundled.packed_at_utc) {
      // Same snapshot: only note that this version checked it.
      if (version && meta.extVersion !== version) {
        meta = Object.assign({}, meta, { extVersion: version });
        metaDirty = true;
      }
      await saveMeta();
      return;
    }
    await writeCosmetic(bundled, bundledCosmeticMeta(bundled));
  } catch {
    // Content script falls back to the bundled generic sheet.
  }
}

let currentEnabled = true;
let refreshing = null;
let refreshingManual = false;

// Popup text for the list status (the popup reads only this short string).
function listStatusText(state, result, writeError) {
  const errs = Object.values(state.lastErrors || {});
  const notes = Object.values(state.lastNotes || {});
  if (notes.length) console.log("adgecko: list mirrors used:", notes);
  if (errs.length || !result.ok) console.warn("adgecko: list refresh problems:", errs.length ? errs : result.reason);
  else console.log("adgecko: list refresh", result);
  // One line per failed source host: lists that share a host and its mirrors
  // (easylist and easyprivacy) give the same "host: reason" parts.
  const parts = [];
  for (const e of errs) for (const part of String(e).split("; ")) if (part && !parts.includes(part)) parts.push(part);
  for (const [k, v] of Object.entries(state.lastRejected || {})) {
    if (state.lastErrors && k in state.lastErrors) continue;
    const msg = k + ": rejected (" + ((v && v.reason) || v) + ")";
    if (!parts.includes(msg)) parts.push(msg);
  }
  const fastErr = result && typeof result.reason === "string" && result.reason.startsWith("fast lists: ") ? result.reason.slice("fast lists: ".length) : "";
  if (fastErr) for (const part of fastErr.split("; ")) if (part && !parts.includes(part)) parts.push(part);
  const errText = parts.length ? " Problems: " + parts.join("; ") + "." : (!result.ok && result.reason ? " Problem: " + result.reason + "." : "");
  const werr = writeError || state.lastError;
  const storageText = werr && werr.message ? " Storage error: " + werr.message + "." : "";
  // Packed blocks that every list has dropped (update.js packedRulesToSwitchOff).
  const po = state.dynamicActive && state.packedOff;
  const oldText = po ? (po.done !== false && po.runs && po.runs.length ? " Outdated blocks: off." : " Outdated blocks: still on.") : "";
  return (state.dynamicActive
    ? "Lists updated (" + (state.domainCount || 0) + " domains)." + oldText
    : "Using the built-in lists" + (result.ok ? "." : " (refresh failed; will retry later).")) + errText + storageText;
}

async function refreshLists(manual, opts) {
  // A manual click does not take the result of a running automatic run (it
  // may be a throttled no-op, and it checks only due lists): it waits for
  // that run to end, then starts its own manual run.
  while (refreshing) {
    if (!manual || refreshingManual) return refreshing;
    try {
      await refreshing;
    } catch {
      // start the manual run anyway
    }
  }
  refreshingManual = !!manual;
  const run = (async () => {
    if (reverting) {
      try {
        await reverting;
      } catch {
        // refresh anyway
      }
    }
    await ensureCosmetic();
    // Read the lists switch inside a DNR queue section: every other write of
    // currentEnabled is in one too (applyGeneralStateNow), so a slow read here
    // cannot overwrite a newer value. The refresh checks it again right
    // before its swap.
    await dnrExclusive(async () => {
      currentEnabled = (await readListsState()).enabled;
    });
    let result;
    try {
      // A new attempt starts with a clean storage-error slate. A throttled
      // alarm tick is not an attempt: it retries nothing, so it keeps the
      // recorded error and (below) the status text as they are.
      const before = await getListState().catch(() => null);
      if (manual || GU.shouldRun(before || {}, Date.now(), false)) {
        lastWriteError = null;
        await setListState({ lastError: null }).catch(() => {});
        // Packed copies of lists that listState does not name, or that have a
        // plain copy next to them, are left over
        // from another build. Not when the state did not read: then nothing
        // says which lists are in use.
        if (before) await dropStalePackedListData(new Set(Object.keys(before.lists || {}))).catch(() => {});
      }
      // Only the rule swap runs inside the DNR queue (deps.exclusive); the
      // downloads do not hold it.
      result = await GU.refresh(Object.assign(listDeps(), { exclusive: dnrExclusive }), { manual, resume: !!(opts && opts.resume) });
    } catch (e) {
      result = { ok: false, reason: String(e && e.message || e) };
    }
    // A failed run gets one retry 31 min later (review 2026-11-16 WP-16). A
    // failed retry creates none: the 3 h alarm takes over, so a long outage
    // does not download every 31 min. The same when one list has no copy yet:
    // the outdated packed blocks stay on until it arrives.
    if (result && result.ran === true && (result.ok === false || result.missing) && !(opts && opts.retry)) createRetryAlarm();
    // The switch may have flipped while the refresh was swapping rules in.
    await applyGeneralState();
    if (result && result.ran === false) {
      const isFast = typeof result.reason === "string" && result.reason.startsWith("fast lists");
      if (!isFast) return result;
      const st = await getListState().catch(() => ({}));
      const hasFastProblem = result.reason.startsWith("fast lists: ") ||
        GU.SOURCES.some((s) => s.fast && ((st.lastErrors && st.lastErrors[s.name]) || (st.lastRejected && st.lastRejected[s.name])));
      if (!hasFastProblem) return result;
      const status = listStatusText(st, result, lastWriteError);
      try { await localSet({ [KEYS.listStatus]: status }); } catch { /* recorded by localSet */ }
      return result;
    }
    const state = await getListState().catch(() => ({}));
    const status = listStatusText(state, result, lastWriteError);
    try {
      await localSet({
        [KEYS.listStatus]: status,
        [KEYS.listUpdatedAt]: state.updatedAt || null,
      });
    } catch {
      // recorded by localSet; the popup falls back to its default text
    }
    return result;
  })();
  refreshing = run;
  try {
    return await run;
  } finally {
    if (refreshing === run) {
      refreshing = null;
      refreshingManual = false;
    }
  }
}

async function updateLists() {
  const result = await refreshLists(true);
  return { ok: !!result.ok, result };
}

// "Go back to the built-in lists" (settings page): the packed lists and hide
// rules again. Waits for a running refresh so the two never interleave.
let reverting = null;
async function revertLists() {
  if (reverting) return reverting;
  reverting = (async () => {
    if (refreshing) {
      try {
        await refreshing;
      } catch {
        // reverting anyway
      }
    }
    const base = listDeps();
    const removeKnown = base.removeListData;
    const deps = Object.assign(base, {
      // Also the packed copies of lists this build does not know.
      removeListData: async (names) => {
        await removeKnown(names);
        await dropStalePackedListData(new Set()).catch(() => {});
      },
      revertCosmetic: async () => {
        const bundled = await loadBundledCosmetic();
        bundledExtras = bundled.extras || [];
        await writeCosmetic(bundled, bundledCosmeticMeta(bundled));
      },
    });
    let result;
    try {
      // One DNR queue section (local work only: storage, rules, the packed
      // hide sheet), so an apply run cannot rebuild from half-removed lists.
      result = await dnrExclusive(() => GU.revertLists(deps));
    } catch (e) {
      result = { ok: false, reason: String(e && e.message || e) };
    }
    await applyGeneralState();
    try {
      await localSet({
        [KEYS.listStatus]: result.ok ? "Back to the built-in lists. Automatic updates resume in 12 hours; Check now gets newer ones at once." : "Revert failed: " + result.reason,
        [KEYS.listUpdatedAt]: null,
      });
    } catch {
      // recorded by localSet
    }
    return result;
  })();
  try {
    return await reverting;
  } finally {
    reverting = null;
  }
}

// Background refresh: the "gecko-refresh" alarm fires every 3 h (first one 5 to
// 30 min after it is created); GU.refresh skips the run unless 12 h passed since
// the last successful one. Chrome may drop alarms on browser restart (before
// Chrome 150 persistAcrossSessions is not honoured), so every worker start checks
// that the alarm exists and creates it only if missing: re-creating it on each
// start would reset the timer and a short-lived worker would never see it fire.
const REFRESH_ALARM = GU.REFRESH_ALARM;

function createRefreshAlarm() {
  const info = { delayInMinutes: 5 + Math.random() * 25, periodInMinutes: GU.ALARM_PERIOD_MINUTES };
  const done = () => { void chrome.runtime.lastError; };
  try {
    // Older Chrome rejects unknown keys ("Unexpected property"); retry without it.
    chrome.alarms.create(REFRESH_ALARM, Object.assign({ persistAcrossSessions: true }, info), done);
  } catch {
    try {
      chrome.alarms.create(REFRESH_ALARM, info, done);
    } catch (e) {
      console.warn("adgecko: refresh alarm:", e && e.message);
    }
  }
}

function ensureRefreshAlarm() {
  if (!chrome.alarms || !chrome.alarms.get) return;
  try {
    chrome.alarms.get(REFRESH_ALARM, (alarm) => {
      void chrome.runtime.lastError;
      if (!alarm) createRefreshAlarm();
    });
  } catch (e) {
    console.warn("adgecko: refresh alarm:", e && e.message);
  }
}

// One-shot "gecko-refresh-retry" alarm after a failed run. The first 3 h alarm
// comes 5 to 30 min after it is created, so it cannot pass the 30-min retry
// throttle after a failed install-time run. A new create with the same name
// replaces the old one, so retries never stack.
function createRetryAlarm() {
  if (!chrome.alarms || !chrome.alarms.create) return;
  try {
    chrome.alarms.create(GU.RETRY_ALARM, { delayInMinutes: GU.RETRY_DELAY_MINUTES }, () => { void chrome.runtime.lastError; });
  } catch (e) {
    console.warn("adgecko: retry alarm:", e && e.message);
  }
}

// Top level, so a worker woken by the retry alarm has the listener in place.
if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === GU.RETRY_ALARM) refreshLists(false, { retry: true });
  });
}

// An unanswered "Test with the ad lists off" ends after 24 hours (owner
// decision, confirmed 2026-11-27; FEAT.expireListTests). Checked at worker start, at
// browser start, on each 3-hour refresh alarm and on each siteInfo (the popup
// asks it when it opens), so it ends at most about 3 hours late, and at once
// when the popup opens. The siteOverrides write starts syncFromSettings, which
// updates the rules. Returns true when a test ended.
// Review of 0.3.8: a popup or settings page write between the read and the
// write must not be undone. Both keys are read again just before the write;
// when either changed, this pass gives up (false) and the next pass ends the
// test. The write is one set call: popupFix null means "no record" (every
// reader takes a non-object as none: popup.js fixMap, FEAT.expireListTests).
// chrome.storage has no transaction, so the window between the second read
// and the set stays, but it is one storage round trip instead of the whole
// pass. Test: test/list-test-expiry.test.js.
async function expireListTestsNow() {
  try {
    const keys = ["popupFix", "siteOverrides"];
    const s = await localGet(keys);
    const r = FEAT.expireListTests(s.popupFix, s.siteOverrides, Date.now());
    if (!r) return false;
    const again = await localGet(keys);
    if (keys.some((k) => JSON.stringify(again[k]) !== JSON.stringify(s[k]))) return false;
    await localSet({ siteOverrides: r.overrides, popupFix: r.fix || null });
    return true;
  } catch {
    return false;
  }
}

// Top level, so a worker woken by the alarm has the listener in place.
if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm || alarm.name !== REFRESH_ALARM) return;
    refreshLists(false);
    checkFeedNow();
    expireListTestsNow();
    dropLeftPages();
  });
}
expireListTestsNow();

ensureRefreshAlarm();
storageReady();
// A first download that a reload, a switch-off or a browser exit cut off: only
// "install" starts it (below), and a reload is an "update".
getListState().then((s) => { if (GU.firstRunCutOff(s)) refreshLists(false, { resume: true }); }).catch(() => {});
// Session rules die with the browser and on extension update: put the feed
// rules back (from the verified cache, else the packed snapshot) on every start.
applyCachedFeed();
// Disable and enable fire neither onStartup nor onInstalled, and Chrome puts the
// manifest icon back. Repaint from storage only: no DNR call, no queue.
readListsState().then((s) => setIcon(s.enabled));

// Install, update and browser start: write the ubo-youtube ruleset again
// (Chrome may have put it back to the manifest default).
function reapplyUboYoutube() {
  uboYoutubeOn = null;
  uboYoutubeAgain++;
  syncFromSettings();
}

chrome.runtime.onInstalled.addListener((details) => {
  reapplyUboYoutube();
  ensureCosmetic();
  ensureRefreshAlarm();
  syncThreatAllowRules();
  applyCachedFeed();
  chrome.storage.local.get(Object.keys(GS.DEFAULTS), (stored) => {
    void chrome.runtime.lastError;
    const patch = {};
    if (stored.generalEnabled === undefined) patch.generalEnabled = true;
    if (!Array.isArray(stored.generalAllowedOrigins)) patch.generalAllowedOrigins = [];
    const applied = Object.keys(patch).length ? localSet(patch).catch(() => {}).then(() => applyGeneralState()) : applyGeneralState();
    // A fresh install fetches the lists right away, the same refresh as the
    // settings page's "Check now" (the first alarm is 5 to 30 minutes out,
    // so the packed lists alone would run until then). Updates and reloads
    // keep their saved lists and wait for the alarm.
    if (details && details.reason === "install") Promise.resolve(applied).catch(() => {}).then(() => refreshLists(true));
  });
});

// applyGeneralState writes the user's allow-domain override first, before the
// lists work (test/threat-allow-before-packed-allows.test.js).
chrome.runtime.onStartup.addListener(() => {
  reapplyUboYoutube();
  expireListTestsNow();
  applyGeneralState();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.generalEnabled || changes.generalAllowedOrigins) {
    applyGeneralState();
  }
  if (changes[THREAT_ALLOW_KEY]) syncThreatAllowRules();
  if (changes[BREATH_KEY] && changes[BREATH_KEY].newValue === false) for (const id of [...breathing.keys()]) stopBreath(id, true);
  // "Pause threat feed": drop the feed rules (cache kept) / put them back.
  if (FC && changes[FC.PAUSE_KEY]) applyCachedFeed();
  if (changes.settings || changes.siteOverrides) syncFromSettings();
});

// The page scripts that the manifest loads, for FEAT.featuresAt.
let contentScriptList = null;
function contentScripts() {
  if (!contentScriptList) {
    try {
      contentScriptList = (chrome.runtime.getManifest() || {}).content_scripts || [];
    } catch {
      contentScriptList = [];
    }
  }
  return contentScriptList;
}

// Popup: what applies on this page. The popup cannot load the registry
// (popup.html loads only popup.js), so the worker answers.
async function siteInfo(origin) {
  let host = "";
  try {
    host = origin ? FEAT.normalizeHost(new URL(origin).hostname) : "";
  } catch {
    host = "";
  }
  await settingsReady;
  const stored = await localGet(["settings", "siteOverrides", KEYS.listStatus, KEYS.listUpdatedAt, "feedState"]).catch(() => ({}));
  const s = FEAT.normalizeSettings(stored.settings);
  const overrides = FEAT.normalizeOverrides(stored.siteOverrides);
  const effective = FEAT.resolve(stored.settings, stored.siteOverrides, host);
  const stream = !!host && FEAT.isStreamHost(host);
  const own = host ? FEAT.overrideFor(overrides, host) : null;
  // Never a switch for a script that is not loaded there.
  const here = host ? FEAT.featuresAt(host, contentScripts()) : FEAT.FEATURES;
  // A stream-family host where none of our scripts runs (YouTube Studio, ...):
  // only the network tiers apply there.
  const limited = stream && !here.some((f) => f.scripts);
  return {
    ok: true,
    host,
    stream,
    limited,
    adsBlocked: FEAT.adsBlocked(stored.settings, stored.siteOverrides, host, contentScripts()),
    lines: FEAT.listLines(stored, Date.now()),
    enabled: s.enabled,
    siteEnabled: !(own && own.entry.enabled === false),
    overrideHost: own ? own.host : host,
    features: here.map((f) => ({
      id: f.id, label: f.label, apply: f.apply, perSite: f.perSite, available: f.available !== false,
      global: f.apply === "always" ? true : s.features[f.id], on: effective[f.id],
      site: own && own.entry.features && typeof own.entry.features[f.id] === "boolean" ? own.entry.features[f.id] : null,
    })),
  };
}

// The icon of one tab (design rules, 2026-12-23). Two things make it differ from
// the icon for all tabs, and both come from the page through
// src/settings/flags.js:
//   pageIcon    ads are not blocked there although the lists are on (an allowed
//               site), or they are although the lists are off (YouTube)
//   guardEvent  a page guard blocked something: a round magenta dot, until the
//               popup was opened (quiet alerts)
// The dot is drawn into the picture. As a badge it was a square over half the
// gecko in Chrome and a thin line in Firefox. No dot for DNR blocks: reading which
// rules matched needs declarativeNetRequestFeedback or activeTab, and this
// extension asks for neither.
//
// storage.session (trusted contexts only) holds for each tab what its page said:
//   tabSignals { <tabId>: { at, lit: true | false | null, kind, seen, on, until, still, from, windows, more } }
// lit null = as the switches say (on = what they said when the tab was painted).
// until: the icon breathes until then (still: the system asks for less movement). windows: the blocked ones, newest first, each
// domain once; more: how many older ones are not kept; from: the site they are from. An address stays here only,
// never on the disk, and goes when the page is left (dropLeftPages).
// The browser drops a tab's own icon and title when the tab goes to another page,
// a reload included (Chromium 159, Firefox 162). So the title is the mark of the
// page: an entry counts only while the tab still has the title that belongs to it.
const GUARD_KINDS = ["clipboard", "popup"];
const SIGNAL_KEY = "tabSignals";
const SIGNAL_TABS_MAX = 50;
const DOT_COLOR = "#e81cd8"; // magenta
const LIGHT_COLOR = "150,70,255"; // the gecko's own purple, as a light on its dark tile
const TITLE_ON = "Adgecko";
const TITLE_OFF = "Adgecko – ad blocking is off";
const TITLE_NOT_HERE = "Adgecko – not blocking ads on this site";
// Never the words for all tabs: the browser puts those back on the next page, and
// an entry of the page before would then count for it.
const TITLE_HERE = "Adgecko – blocking ads on this site";
const SIGNAL_TITLES = {
  popup: "Adgecko blocked a pop-up on this page. Click to see it or to allow pop-ups here.",
  clipboard: "Adgecko blocked a copied command on this page. Click to see it.",
};
const titleOf = (entry) => SIGNAL_TITLES[entry.kind] || ((entry.lit === null ? entry.on : entry.lit) ? TITLE_HERE : TITLE_NOT_HERE);
const lastSignalAt = new Map();

function sessionArea() {
  return chrome.storage && chrome.storage.session ? chrome.storage.session : null;
}

function tabTitle(tabId) {
  return new Promise((resolve) => {
    try {
      chrome.action.getTitle({ tabId }, (title) => {
        void chrome.runtime.lastError;
        resolve(title || "");
      });
    } catch {
      resolve("");
    }
  });
}

// The gecko with a dot, drawn once for each size: { 16: ImageData, ... }. With
// `light` (0 to 1) a soft light glows on it: one step of the breathing.
const dotIcons = new Map();
function dotIcon(lit) {
  if (!dotIcons.has(lit)) dotIcons.set(lit, drawDotIcon(lit ? ICON_WORKING : ICON_OFF));
  return dotIcons.get(lit);
}
async function drawDotIcon(files, light) {
  const out = {};
  // The browser shows 16 points: 24 and 32 are for sharper screens. Small pictures,
  // for each step goes to the browser again.
  const sizes = light === undefined ? Object.entries(files) : [[16, files[16]], [24, files[48]], [32, files[48]]];
  for (const [name, file] of sizes) {
    const size = Number(name);
    const picture = await fetch(new URL(file, chrome.runtime.getURL("src/")).href);
    const g = new OffscreenCanvas(size, size).getContext("2d");
    g.drawImage(await createImageBitmap(await picture.blob()), 0, 0, size, size);
    if (light) {
      const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      for (const [at, alpha] of [[0, 1], [0.6, 0.8], [1, 0]]) glow.addColorStop(at, "rgba(" + LIGHT_COLOR + "," + alpha + ")");
      // The picture is one flat tile, so the light is added to it: the dark tile
      // glows and the lines of the gecko get brighter. It ends before the corners.
      g.globalCompositeOperation = "screen";
      g.globalAlpha = light;
      g.fillStyle = glow;
      g.fillRect(0, 0, size, size);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    }
    const disc = (radius, mode) => {
      g.globalCompositeOperation = mode;
      g.beginPath();
      g.arc(size * 0.79, size * 0.21, size * radius, 0, 2 * Math.PI);
      g.fill();
    };
    disc(0.27, "destination-out"); // a gap, so the dot stands out on any toolbar
    g.fillStyle = DOT_COLOR;
    disc(0.2, "source-over");
    out[size] = g.getImageData(0, 0, size, size);
  }
  return out;
}

async function paintTab(tabId, entry) {
  const lit = entry.lit === null ? entry.on : entry.lit;
  let icon = { path: lit ? ICON_WORKING : ICON_OFF };
  if (entry.kind && !entry.seen) {
    try {
      icon = { imageData: await dotIcon(lit) };
    } catch (e) {
      dotIcons.delete(lit); // the hover text and the popup still say it
      console.warn("adgecko: toolbar dot not drawn:", String((e && e.message) || e));
    }
  }
  try {
    chrome.action.setTitle({ tabId, title: titleOf(entry) }, () => void chrome.runtime.lastError);
    chrome.action.setIcon(Object.assign({ tabId }, icon), () => void chrome.runtime.lastError);
  } catch {
    // the tab is gone, or there is no toolbar button
  }
}

// ---- the breathing icon ----
// After a window was blocked on a click, the gecko breathes: a soft light on it
// comes and goes, for 5 minutes or until the popup is opened or the page is left.
// Then the still dot is there. Only while the page says that it can be seen
// (pageSeen). The switch in settings decides; until the visitor has touched it, the
// icon stays still when the system asks for less movement. The timer runs only as long as something breathes, so Chrome can
// stop the worker afterwards.
const BREATH_KEY = "iconBreathes"; // true or false: picked by the visitor
const BREATH_MS = 5 * 60 * 1000;
const BREATH_STEP_MS = 500;
const BREATH_LIGHT = [0, 0.1, 0.35, 0.6, 0.75, 0.6, 0.35, 0.1]; // one breath: 4 seconds
const BREATH_TABS_MAX = 5;
const breathing = new Map(); // tabId -> { until, lit, visible }
const breathIcons = new Map(); // "true 0.5" -> the pictures
let breathStep = 0;
let breathTimer = null;

function breathIcon(lit, light) {
  const key = lit + " " + light;
  if (!breathIcons.has(key)) breathIcons.set(key, drawDotIcon(lit ? ICON_WORKING : ICON_OFF, light));
  return breathIcons.get(key);
}

function showIcon(tabId, icon) {
  try {
    chrome.action.setIcon(Object.assign({ tabId }, icon), () => void chrome.runtime.lastError);
  } catch {
    // the tab is gone
  }
}

async function startBreath(tabId, entry) {
  if (breathing.has(tabId)) return;
  const s = await localGet([BREATH_KEY]).catch(() => ({}));
  if (s[BREATH_KEY] === false || (entry.still && s[BREATH_KEY] !== true) || breathing.has(tabId)) return;
  if (breathing.size >= BREATH_TABS_MAX) stopBreath(breathing.keys().next().value, true);
  breathing.set(tabId, { until: entry.until, lit: entry.lit === null ? entry.on : entry.lit, visible: !hiddenTabs.has(tabId) });
  if (breathTimer === null) breathe();
}

// still: the dot stays, without the light.
function stopBreath(tabId, still) {
  const b = breathing.get(tabId);
  if (!b) return;
  breathing.delete(tabId);
  if (still) dotIcon(b.lit).then((imageData) => { if (!breathing.has(tabId)) setTabIcon(tabId, { imageData }); }, () => {});
}

// Never on another page: the browser drops the title with the page.
async function setTabIcon(tabId, icon, b) {
  const title = await tabTitle(tabId);
  if (b && breathing.get(tabId) !== b) return;
  if (Object.values(SIGNAL_TITLES).includes(title)) return showIcon(tabId, icon);
  if (!b) return;
  breathing.delete(tabId);
  // The page was left between the last look and the last picture: that picture may
  // stand on the next page.
  if (title) ownIcon(tabId);
}
// The page that is open now gets its own icon, and an entry, so that the icon
// follows the switches.
function ownIcon(tabId) {
  editTab(tabId, (entry) => Object.assign(entry, { at: entry.at || Date.now() })).catch(() => {});
}

async function breathe() {
  breathTimer = null;
  breathStep = (breathStep + 1) % BREATH_LIGHT.length;
  let moving = false;
  for (const [tabId, b] of breathing) {
    if (Date.now() >= b.until) stopBreath(tabId, true);
    else if (b.visible) {
      moving = true;
      breathIcon(b.lit, BREATH_LIGHT[breathStep]).then((imageData) => setTabIcon(tabId, { imageData }, b)).catch(() => breathing.delete(tabId));
    }
  }
  if (moving) breathTimer = setTimeout(breathe, BREATH_STEP_MS);
  else breathIcons.clear();
}

// Reads the entry of a tab, which drops it when its page is gone. A page can ask for
// this as often as it likes, and all tabs share one queue: one look at a time.
const looking = new Set();
function lookAt(tabId, then) {
  if (looking.has(tabId)) return;
  looking.add(tabId);
  editTab(tabId, () => false).then((entry) => {
    looking.delete(tabId);
    // Of a page that is gone: its last picture may stand on the next one.
    if (!entry.kind && breathing.delete(tabId)) tabTitle(tabId).then((title) => { if (title) ownIcon(tabId); });
    if (then) then(entry);
  }).catch(() => looking.delete(tabId));
}
// The page is left. The browser needs a moment to drop its title.
const leftTabs = new Set();
function pageLeft(tabId) {
  hiddenTabs.delete(tabId);
  if (leftTabs.has(tabId)) return;
  leftTabs.add(tabId);
  setTimeout(() => {
    leftTabs.delete(tabId);
    lookAt(tabId);
  }, 500);
}

// The page is hidden, or shown again. Chrome can have stopped the worker meanwhile.
// Its word can come before the breathing begins (hiddenTabs).
const hiddenTabs = new Set();
function tabHidden(tabId, hidden) {
  hiddenTabs.delete(tabId);
  // A page that is left is hidden too: the next one is in front.
  if (hidden && !leftTabs.has(tabId)) hiddenTabs.add(tabId);
  if (hiddenTabs.size > SIGNAL_TABS_MAX) hiddenTabs.delete(hiddenTabs.values().next().value);
}
function pageSeen(tabId, visible) {
  tabHidden(tabId, !visible);
  const b = breathing.get(tabId);
  if (b) {
    b.visible = visible;
    if (!visible) dotIcon(b.lit).then((imageData) => { if (!b.visible) setTabIcon(tabId, { imageData }, b); }, () => {});
    else if (breathTimer === null) breathe();
    return;
  }
  if (visible) lookAt(tabId, (entry) => {
    if (entry.kind && !entry.seen && entry.until > Date.now()) startBreath(tabId, Object.assign({ on: true }, entry));
  });
}

// Read, change and write the stored entries, one at a time: blocks in several
// tabs at once each read the map before any wrote it, and the last write kept
// only its own tab (Chrome for Testing 155: 6 tabs blocked together, 1 to 3
// events left). edit(entry) changes the entry of the page that is open now and
// returns true to save and paint it. Resolves to that entry.
let tabQueue = Promise.resolve();
function editTab(tabId, edit) {
  const run = tabQueue.then(async () => {
    const area = sessionArea();
    const got = area ? await new Promise((resolve) => area.get(SIGNAL_KEY, (v) => { void chrome.runtime.lastError; resolve(v); })) : null;
    const entries = Object.assign({}, got && got[SIGNAL_KEY]);
    const old = entries[tabId];
    const entry = old && titleOf(old) === await tabTitle(tabId) ? Object.assign({}, old) : { at: 0, lit: null, kind: "", seen: true };
    const save = edit(entry);
    if (save) entries[tabId] = Object.assign(entry, { on: (await readListsState()).enabled });
    else if (old && !entry.at) delete entries[tabId]; // about a page that is gone
    if (save || (old && !entries[tabId])) {
      const ids = Object.keys(entries).sort((a, b) => entries[b].at - entries[a].at);
      for (const id of ids.slice(SIGNAL_TABS_MAX)) delete entries[id];
      // On a failure the icon still changes.
      if (area) await new Promise((resolve) => area.set({ [SIGNAL_KEY]: entries }, () => { void chrome.runtime.lastError; resolve(); }));
    }
    if (save) {
      const b = breathing.get(tabId);
      if (b) b.lit = entry.lit === null ? entry.on : entry.lit;
      await paintTab(tabId, entry);
    }
    return entry;
  });
  tabQueue = run.catch(() => {});
  return run;
}

// Known limit: a page that is left at once (an empty window that goes on to another
// address) can still be heard after the next one opened, while the worker starts.
// That tab then has the wrong icon until its next page. The worker may not ask the
// browser what the tab shows (no `tabs` here, scripts/release-gate.sh).
function pageIcon(tabId, lit) {
  editTab(tabId, (entry) => Object.assign(entry, { at: Date.now(), lit })).catch(() => {});
}

// The dot goes when the page is left. After a click on a link of the same site the
// block happens while the page is left already: the next page gets the dot too, or
// the visitor could never bring back a window that they wanted. The worker cannot
// ask when the next page is there, so it looks a few times.
const LEAVING_MS = [700, 800, 1500, 3000];
const leavingTabs = new Map(); // tabId -> what the next page gets
async function signalNextPage(tabId) {
  for (const ms of LEAVING_MS) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    const last = leavingTabs.get(tabId);
    let next = false;
    const entry = await editTab(tabId, (now) => {
      next = !!last && !now.kind;
      if (next) breathing.delete(tabId); // of the page before
      return next ? Object.assign(now, last, { lit: now.lit, on: now.on, seen: false }) : false;
    }).catch(() => null);
    if (next && entry && entry.until > Date.now()) startBreath(tabId, entry);
    if (next) break;
  }
  leavingTabs.delete(tabId);
}

// The blocked windows of one page. A page can report as many as it likes: at most 8
// in 2 seconds are heard, 10 are kept, and the rest is a number. Blocked commands
// have a count of their own.
const WINDOWS_KEPT = 10;
const WINDOWS_SHOWN = 3;
const WINDOWS_HEARD = 8;
const heard = new Map(); // kind + tabId -> { from, n }
function mayReport(kind, tabId, now) {
  const key = kind + tabId;
  let h = heard.get(key);
  if (!h || now - h.from >= 2000) {
    h = { from: now, n: 0 };
    heard.delete(key);
    heard.set(key, h);
    if (heard.size > SIGNAL_TABS_MAX) heard.delete(heard.keys().next().value);
  }
  h.n += 1;
  return h.n <= WINDOWS_HEARD;
}
const siteOf = (host) => (/^[\d.]+$|^\[/.test(host) ? host : self.GeckoPublicSuffix.registrableDomain(host));
function addWindow(entry, w, from) {
  const site = w.host ? siteOf(w.host) : "";
  const old = (entry.windows || []).filter((x) => x.site !== site);
  entry.windows = [{ host: w.host, site, url: w.url, click: w.click, landed: w.landed, from }].concat(old);
  entry.more = Math.min(99, (entry.more || 0) + Math.max(0, entry.windows.length - WINDOWS_KEPT));
  entry.windows.length = Math.min(entry.windows.length, WINDOWS_KEPT);
}
// Websites that the visitor opened with "Open it" a moment ago: host -> when. And
// from which tab: that website can go on to another address.
const visitorHosts = new Map();
let visitorTab = { id: null, at: 0 };
function visitorOpens(host, tabId) {
  visitorTab = { id: tabId, at: Date.now() };
  if (!FEAT.isHostName(host)) return;
  visitorHosts.set(host, Date.now());
  if (visitorHosts.size > SIGNAL_TABS_MAX) visitorHosts.delete(visitorHosts.keys().next().value);
}

// report: the window. `landed` (the page did show up in it, so no redirect comes any
// more) is the worker's own word: cleanWindow drops it from what a page says.
function guardEvent(tabId, kind, documentId, leaving, report, top, landed) {
  const now = Date.now();
  const w = kind === "popup" ? FEAT.cleanWindow(report) : null;
  if (w && landed === true) w.landed = true;
  // A flood of windows never hides a blocked command.
  if (!mayReport(kind, tabId, now) && landed !== true) return;
  const burst = kind + (documentId || tabId); // a new page in the tab is a new burst
  const again = now - (lastSignalAt.get(burst) || 0) < 2000;
  if (again && !w) return; // coalesce bursts
  if (!again) {
    lastSignalAt.set(burst, now);
    if (lastSignalAt.size > SIGNAL_TABS_MAX) lastSignalAt.delete(lastSignalAt.keys().next().value);
  }
  editTab(tabId, (entry) => {
    if (!entry.kind) breathing.delete(tabId); // of the page before, when it was hidden
    // The warning about a command stays until the page is left; the card about
    // windows stands beside it.
    Object.assign(entry, { at: now, kind: entry.kind === "clipboard" ? entry.kind : kind, seen: false });
    // Of one site only, the one in the address bar; a frame does not always know it.
    if (w && FEAT.isHostName(top)) {
      if (entry.windows && siteOf(entry.from) !== siteOf(top)) Object.assign(entry, { windows: undefined, more: 0 });
      addWindow(entry, w, top);
      entry.from = top;
    }
    // Five minutes from the first one that the visitor has not seen.
    if (w && w.click && !entry.until) Object.assign(entry, { until: now + BREATH_MS, still: w.still });
    return true;
  }).then((entry) => {
    if (kind === "popup" && (leaving === true || leavingTabs.has(tabId))) {
      const first = !leavingTabs.has(tabId);
      leavingTabs.set(tabId, { at: now, kind, until: entry.until, still: entry.still, from: entry.from, windows: entry.windows, more: entry.more });
      if (first) signalNextPage(tabId);
    }
    if (kind === "popup" && entry.until > now) startBreath(tabId, entry);
  }).catch(() => {});
  if (w && !again) dropLeftPages();
}

// The addresses go with their page. The page says when it is left; a tab that ended
// without a word is found when the next window is blocked, or by the refresh alarm.
// editTab drops an entry whose page is gone.
async function dropLeftPages() {
  const area = sessionArea();
  if (!area) return;
  const map = await new Promise((resolve) => area.get(SIGNAL_KEY, (v) => { void chrome.runtime.lastError; resolve((v && v[SIGNAL_KEY]) || {}); }));
  for (const [id, entry] of Object.entries(map)) if (entry.windows) await editTab(Number(id), () => false).catch(() => {});
}
dropLeftPages(); // and each time that the worker starts

// Popup: what a page guard blocked on the page that is open in this tab. The dot
// goes, for the visitor sees it now. The event stays until the page is left, so
// the popup says it again when it is opened again.
// host: the page of the menu. A window is told and allowed only on the site that it
// is from: a page can say something at the moment when it goes to another site.
function takeTabSignal(tabId, host) {
  let first = false;
  stopBreath(tabId, false);
  leavingTabs.delete(tabId);
  return editTab(tabId, (entry) => {
    first = !!entry.kind && !entry.seen;
    if (first) Object.assign(entry, { seen: true, until: 0 });
    if (entry.windows && host !== undefined && (!FEAT.isHostName(host) || siteOf(host) !== siteOf(entry.from || ""))) {
      Object.assign(entry, { windows: undefined, more: 0, kind: entry.kind === "popup" ? "" : entry.kind, seen: true });
      return true;
    }
    return first;
  }).then((entry) => {
    stopBreath(tabId, false);
    if (!entry.kind) return { ok: true, signal: null };
    const all = entry.windows || [];
    const windows = all.slice(0, WINDOWS_SHOWN).map((w) => Object.assign({}, w, { network: FEAT.isAdAddress(w.url) ? "Clickadu" : "" }));
    return { ok: true, signal: { kind: entry.kind, at: entry.at, windows, more: all.length - windows.length + (entry.more || 0) } };
  }, () => ({ ok: true, signal: null }));
}

// Popup: what Adgecko knows about the websites of the blocked windows, from the
// rules that are in place now. Nothing is asked on the internet.
//   bad     on a list of malware and scam sites
//   listed  on the ad lists
//   stays   the lists block its pages, so opening it would show nothing
const GENERAL_FILE = "src/rules/general-network.json";
const THREAT_FILE = "src/rules/threat-network.json";
async function describeWindows(hostsIn) {
  const hosts = (Array.isArray(hostsIn) ? hostsIn : []).filter(FEAT.isHostName).slice(0, WINDOWS_SHOWN);
  const about = Object.fromEntries(hosts.map((h) => [h, { bad: false, listed: false, stays: false }]));
  const ask = (name) => new Promise((resolve, reject) => {
    try {
      // No answer is no "not on any list": the buttons stay off then.
      chrome.declarativeNetRequest[name]((r) => (chrome.runtime.lastError || !Array.isArray(r) ? reject(new Error(name)) : resolve(r)));
    } catch (e) {
      reject(e);
    }
  });
  const file = async (path) => (await fetch(chrome.runtime.getURL(path))).json();
  const [stored, dynamic, session, on] = await Promise.all([localGet([THREAT_ALLOW_KEY]), ask("getDynamicRules"), ask("getSessionRules"), ask("getEnabledRulesets")]);
  const allowed = Array.isArray(stored[THREAT_ALLOW_KEY]) ? stored[THREAT_ALLOW_KEY] : [];
  const lists = dynamic.filter((r) => GU.isOurRule(r.id));
  const threats = dynamic.filter((r) => GU.isThreatRule(r.id)).concat(session);
  if (on.includes("threat")) threats.push(...await file(THREAT_FILE));
  // The packed ad rules count until downloaded ones are in their place.
  if (!lists.length && on.includes("general")) lists.push(...await file(GENERAL_FILE));
  for (const host of hosts) {
    if (allowed.some((d) => host === d || host.endsWith("." + d))) continue;
    const names = new Set(host.split(".").map((_l, i, all) => all.slice(i).join(".")));
    // Whole hosts: requestDomains, or the one of a pattern like "||host^".
    const hostsOf = ({ requestDomains, urlFilter }) => requestDomains || (/^\|\|[a-z0-9.-]+\^$/.test(urlFilter || "") ? [urlFilter.slice(2, -1)] : []);
    const hits = (r) => r.action.type === "block" && !r.condition.initiatorDomains && hostsOf(r.condition).some((d) => names.has(d));
    const it = about[host];
    it.bad = threats.some(hits);
    for (const r of lists) {
      if (!hits(r)) continue;
      it.listed = true;
      const { urlFilter, domainType, ...rest } = r.condition;
      if (GU.blocksPage(Object.assign({}, r, { condition: Object.assign(rest, { requestDomains: hostsOf(r.condition) }) }), host)) it.stays = true;
    }
    if (it.bad) it.stays = true;
  }
  return { ok: true, about };
}

// A switch in settings changed: tabs whose own icon follows the switches (a page
// guard blocked something there) get it again. The other pages say it themselves.
function repaintTabs(enabled) {
  const area = sessionArea();
  if (!area) return;
  area.get(SIGNAL_KEY, (got) => {
    void chrome.runtime.lastError;
    for (const [id, entry] of Object.entries((got && got[SIGNAL_KEY]) || {})) {
      if (entry.lit === null && entry.on !== enabled) editTab(Number(id), (now) => now.at > 0).catch(() => {});
    }
  });
}

// The Firefox build closes pop-up tabs in its background page
// (firefox/src/popups.js). It gives the worker GeckoGuardRelay before the
// worker loads, and the worker puts the dot there: a pop-up that is closed
// in the background page shows the same dot and the same popup card as one
// that the page guard blocked. The Chrome build has no such object.
const GUARD_RELAY = typeof globalThis !== "undefined" && globalThis.GeckoGuardRelay ? globalThis.GeckoGuardRelay : null;
if (GUARD_RELAY) {
  GUARD_RELAY.signal = (tabId, kind, report, top) => {
    if (typeof tabId !== "number" || !GUARD_KINDS.includes(kind)) return;
    let still = false;
    try {
      still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      // not a page
    }
    guardEvent(tabId, kind, undefined, false, report ? Object.assign({ still }, report) : undefined, top);
  };
}

// The pop-up guard opened a window to another site and asks whether the lists
// block the pages of that host. The browser stops such a page, but the empty
// window would stay; on a yes the guard closes it. Only the downloaded rules are
// read (listState.landingRules), so before the first download the answer is no.
// The host is not stored. Firefox closes such tabs itself (GUARD_RELAY).
async function openedHost(host) {
  const no = { close: false };
  if (GUARD_RELAY || typeof host !== "string" || host.length > 253 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return no;
  const s = await localGet([LIST_STATE_KEY, "settings", "siteOverrides", THREAT_ALLOW_KEY]);
  const ruleIds = s[LIST_STATE_KEY] && s[LIST_STATE_KEY].landingRules;
  if (!Array.isArray(ruleIds) || !ruleIds.length) return no;
  const allowed = Array.isArray(s[THREAT_ALLOW_KEY]) ? s[THREAT_ALLOW_KEY] : [];
  if (allowed.some((d) => host === d || host.endsWith("." + d))) return no;
  if (self.GeckoFeatures.resolve(s.settings, s.siteOverrides, host).network === false) return no;
  const rules = await new Promise((resolve) => chrome.declarativeNetRequest.getDynamicRules({ ruleIds }, (r) => {
    void chrome.runtime.lastError;
    resolve(r || []);
  }));
  return { close: rules.some((r) => self.GeneralAdblockUpdate.blocksPage(r, host)) };
}

// Tabs that a script opened empty: such a tab says so itself, before a website shows
// up in it (tellOpened in src/settings/flags.js). tabId -> { opener, origin, at, ask, page }
//   origin  of the page or frame that opened it: an empty window has the same one
//   ask     the guard of that page wants it judged: { page, top, click, leaving, still }
//   page    the first website in it: { url, answer }, which waits for the word
// A tab that the visitor opened (Ctrl, middle button) is never here, so no page can
// have one judged or closed, nor a frame the window of its page. The page that opened
// the window gets no answer. It can see that its own window is closed, which is one
// bit: another site, or its own, an allowed or a sign-in one. In memory only.
const emptyTabs = new Map();
const LANDING_MS = 10000;
// The words of a page and of its new window come on two ways: the question waits this
// long before a window is picked, and as long again for one that has not reported yet.
const REPORT_MS = 150;
const AROUND_MS = 1000; // a worker that has just started hears both words late
const originOf = (sender) => (typeof sender.origin === "string" ? sender.origin : "");
function openedPage(sender, answer) {
  if (sender.frameId !== 0) return false;
  const id = sender.tab.id;
  const tab = emptyTabs.get(id);
  if (!/^https?:/.test(sender.url || "")) {
    if (typeof sender.tab.openerTabId !== "number") return false;
    // Empty again (location.replace): the same window. After a while it is used anew.
    if (tab && !tab.page && Date.now() - tab.at < LANDING_MS) return false;
    emptyTabs.delete(id);
    emptyTabs.set(id, { opener: sender.tab.openerTabId, origin: originOf(sender), at: Date.now(), ask: null, page: null });
    if (emptyTabs.size > SIGNAL_TABS_MAX) emptyTabs.delete(emptyTabs.keys().next().value);
    return false;
  }
  if (!tab || tab.page) return false;
  tab.page = { url: sender.url, answer };
  setTimeout(() => {
    if (emptyTabs.get(id) === tab) emptyTabs.delete(id);
    answer({ close: false });
  }, LANDING_MS);
  landedIn(id, tab);
  return true;
}
// The guard asks about a window that it saw opening `ago` milliseconds ago: the newest
// one of this page that reported around then. Two windows of one click
// open in the same moment, and the guard means the second one.
async function judgeEmpty(tabId, origin, ago, ask) {
  // Every sandboxed frame has the origin "null": nothing says whose window it is.
  if (!origin || origin === "null") return;
  const opened = Date.now() - ago;
  for (const later of [REPORT_MS, AROUND_MS]) {
    await new Promise((resolve) => setTimeout(resolve, REPORT_MS));
    const mine = [...emptyTabs].filter(([, tab]) => tab.opener === tabId && tab.origin === origin && !tab.ask && tab.at >= opened - AROUND_MS && tab.at <= opened + later);
    if (!mine.length) continue;
    const [id, tab] = mine.at(-1);
    tab.ask = Object.assign(ask, { at: Date.now() });
    return landedIn(id, tab);
  }
}
// The same rules as sameSiteOrAllowed and allowedHere in src/guards/popups.js.
async function mayStay(host, page, top) {
  const s = await localGet(["windowAllow", "settings", "siteOverrides"]).catch(() => ({}));
  // "Allow this site" and "Allow pop-ups here" hold for the frames of the page too: a
  // frame's own guard only knows the switches of its own host.
  const off = FEAT.isHostName(top) && FEAT.resolve(s.settings, s.siteOverrides, top).guardPopups === false;
  const always = FEAT.windowsAllowed(s.windowAllow, top);
  return !host || off || (FEAT.isHostName(page) && siteOf(host) === siteOf(page)) || always.includes(siteOf(host)) || always.includes(host) ||
    FEAT.WINDOW_SITES.some((d) => host === d || host.endsWith("." + d));
}
async function landedIn(id, tab) {
  if (!tab.ask || !tab.page || Date.now() - tab.ask.at > LANDING_MS) return;
  if (emptyTabs.get(id) === tab) emptyTabs.delete(id);
  const { page, top, click, leaving, still } = tab.ask;
  const { host } = FEAT.cleanWindow({ url: tab.page.url });
  const stays = await mayStay(host, page, top);
  tab.page.answer({ close: !stays });
  if (!stays) guardEvent(tab.opener, "popup", undefined, leaving, { url: tab.page.url, click, still }, top, true);
}

// A slow page stopped its link, opened a window `ago` milliseconds ago in its place, and
// went to the link after all. The page has no handle of that window (noopener, a made link
// or form). So every new, unused tab that began around then is asked through the storage to
// report (tellLate in src/settings/flags.js), and the one that this page's tab opened closes
// itself. Two of them: both stay, for one can be the visitor's own. The page hears nothing.
const LATE_KEY = "lateWindow";
const LATE_MS = 5000;   // as long as the guard remembers a click
const SETTLE_MS = 400;  // a second tab can report a moment later
const lateAsks = new Map(); // the page's tab id -> { ask, pages: tab id -> { url, used, answer } }
function endLate(tabId, late) {
  if (!late || lateAsks.get(tabId) !== late) return;
  lateAsks.delete(tabId);
  for (const { answer } of late.pages.values()) answer({ close: false });
  if (!lateAsks.size) localRemove([LATE_KEY]).catch(() => {});
}
function linkOpened(tabId, ago, ask) {
  if (lateAsks.has(tabId)) endLate(tabId, lateAsks.get(tabId));
  const late = { ask, pages: new Map() };
  lateAsks.set(tabId, late);
  localSet({ [LATE_KEY]: Date.now() - ago }).catch(() => {});
  setTimeout(() => endLate(tabId, late), LATE_MS);
}
function latePage(sender, used, answer) {
  const opener = sender.tab.openerTabId;
  const late = lateAsks.get(opener);
  if (sender.frameId !== 0 || !late || !/^https?:/.test(sender.url || "")) return false;
  const before = late.pages.get(sender.tab.id);
  if (before) before.answer({ close: false });
  const page = { url: sender.url, used, answer };
  late.pages.set(sender.tab.id, page);
  setTimeout(async () => {
    const only = () => lateAsks.get(opener) === late && late.pages.size === 1 && late.pages.get(sender.tab.id) === page;
    if (late.pages.size > 1) return endLate(opener, late);
    if (!only()) return;
    const { host } = FEAT.cleanWindow({ url: page.url });
    // "Open it" on the card.
    const own = Date.now() - (visitorHosts.get(host) || 0) < SCRIPT_WINDOW_MS || (visitorTab.id === opener && Date.now() - visitorTab.at < SCRIPT_WINDOW_MS);
    if (used || own || await mayStay(host, late.ask.page, late.ask.top) || !only()) return endLate(opener, late);
    late.pages.clear();
    answer({ close: true });
    endLate(opener, late);
    guardEvent(opener, "popup", undefined, late.ask.leaving, { url: page.url, click: true, still: late.ask.still }, late.ask.top, true);
  }, SETTLE_MS);
  return true;
}

// Tabs where a script opened a window a moment ago: tabId -> { at, top (the site
// in its address bar) }. In memory only.
const scriptWindows = new Map();
const SCRIPT_WINDOW_MS = 30000;
function scriptWindow(tabId, top) {
  scriptWindows.delete(tabId);
  scriptWindows.set(tabId, { at: Date.now(), top: FEAT.isHostName(top) ? top : "" });
  if (scriptWindows.size > SIGNAL_TABS_MAX) scriptWindows.delete(scriptWindows.keys().next().value);
}
// A page with the address of an ad network (isAdAddress) asks whether it is an ad
// tab. Only when a script of the tab that opened it opened a window: a link, a
// bookmark or a typed address is the visitor's own. The page then closes itself.
// The guard says so only where pop-ups are blocked. Redirects inside one request
// are not seen, only the page at the end.
async function openedAd(sender, hasOpener) {
  const no = { close: false };
  if (sender.frameId !== 0 || !self.GeckoFeatures.isAdAddress(sender.url)) return no;
  // "Open it" on the card.
  const host = FEAT.normalizeHost(new URL(sender.url).hostname);
  if (Date.now() - (visitorHosts.get(host) || 0) < SCRIPT_WINDOW_MS) return no;
  if (typeof visitorTab.id === "number" && visitorTab.id === sender.tab.openerTabId && Date.now() - visitorTab.at < SCRIPT_WINDOW_MS) {
    visitorTab.id = null; // once
    return no;
  }
  const { windowAllow } = await localGet(["windowAllow"]);
  const fresh = (id) => id !== sender.tab.id && scriptWindows.has(id) && Date.now() - scriptWindows.get(id).at < SCRIPT_WINDOW_MS;
  for (let i = 0; i < 2; i++) {
    const opener = sender.tab.openerTabId;
    // A window of its own (with a size) has no opener tab: each tab that opened
    // one a moment ago can be it.
    const from = (typeof opener === "number" ? [opener] : hasOpener ? [...scriptWindows.keys()] : []).filter(fresh);
    if (from.length) {
      // "Always allow" on the card: this domain, from that site.
      if (from.some((id) => FEAT.windowsAllowed(windowAllow, scriptWindows.get(id).top).includes(siteOf(host)))) return no;
      // Told only where it is sure.
      if (from.length === 1) guardEvent(from[0], "popup", undefined, false, { url: sender.url, click: true }, scriptWindows.get(from[0]).top, true);
      return { close: true };
    }
    // The other page's word can come a moment later.
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return no;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.source !== "adgecko-general") return;
  // Popup and settings page only. A content-script sender carries a tab and
  // the page's URL; it must never trigger a refresh or a revert. The settings
  // page opens in a tab too, so it is recognised by its extension URL.
  if (!sender || sender.id !== chrome.runtime.id) return;
  // Read-only, for our own cosmetic content script: the packed fallback hide
  // sheet (no longer a web-accessible resource pages could probe).
  if (message.type === "cosmeticCss") {
    fetch(chrome.runtime.getURL("src/cosmetic-hide.css"))
      .then((r) => r.text())
      .then((css) => sendResponse({ css }), () => sendResponse({ css: null }));
    return true;
  }
  // Our ISOLATED content script (src/settings/flags.js) reports a page-guard
  // block: only a known kind, only for the sender's own tab, nothing returned.
  if (message.type === "guardEvent") {
    if (!sender.tab || typeof sender.tab.id !== "number" || !GUARD_KINDS.includes(message.kind)) return;
    if (typeof message.hidden === "boolean") tabHidden(sender.tab.id, message.hidden);
    guardEvent(sender.tab.id, message.kind, sender.documentId, message.leaving, message.window, message.top);
    return;
  }
  // The same script: a window that its page opened (openedHost).
  if (message.type === "scriptWindow") {
    if (sender.tab) scriptWindow(sender.tab.id, message.top);
    return;
  }
  // A page with a blocked window is hidden, shown again or left.
  if (message.type === "pageSeen" || message.type === "pageLeft") {
    if (!sender.tab) return;
    const tabId = sender.tab.id;
    if (message.type === "pageSeen") pageSeen(tabId, message.visible === true);
    else pageLeft(tabId);
    return;
  }
  if (message.type === "openedAd") {
    if (!sender.tab || GUARD_RELAY) return;
    openedAd(sender, message.opener === true).then(sendResponse, () => sendResponse({ close: false }));
    return true;
  }
  if (message.type === "openedHost") {
    if (!sender.tab) return;
    scriptWindow(sender.tab.id, message.top);
    openedHost(message.host).then(sendResponse, () => sendResponse({ close: false }));
    return true;
  }
  if (message.type === "openedPage") return sender.tab ? openedPage(sender, sendResponse) : undefined;
  if (message.type === "openedBlank") {
    if (!sender.tab) return;
    const tabId = sender.tab.id;
    const ago = Number.isInteger(message.ago) && message.ago > 0 ? Math.min(message.ago, LANDING_MS) : 0;
    const judge = () => judgeEmpty(tabId, originOf(sender), ago, ask).catch(() => {});
    if (typeof message.hidden === "boolean") tabHidden(tabId, message.hidden);
    const ask = { page: message.page, top: message.top, click: message.click === true, leaving: message.leaving === true, still: message.still === true };
    if (!GUARD_RELAY) {
      scriptWindow(tabId, message.top);
      judge();
      return;
    }
    // Firefox closes such tabs itself, but for a click beside a link only the guard
    // does, and it leaves that to the worker when a window is always allowed there.
    localGet(["windowAllow"]).then((s) => { if (FEAT.windowsAllowed(s.windowAllow, message.top).length) judge(); }, () => {});
    return;
  }
  if (message.type === "linkOpened") {
    if (!sender.tab) return;
    // The visitor opened a tab of their own there meanwhile: nothing is closed any more.
    if (message.end === true) endLate(sender.tab.id, lateAsks.get(sender.tab.id));
    else if (Number.isInteger(message.ago) && message.ago >= 0 && message.ago <= LATE_MS) {
      linkOpened(sender.tab.id, message.ago, { page: message.page, top: message.top, leaving: message.leaving === true, still: message.still === true });
    }
    return;
  }
  if (message.type === "latePage") return sender.tab ? latePage(sender, message.used !== false, sendResponse) : undefined;
  // The same script in the top frame: whether ads are blocked on its page.
  if (message.type === "pageIcon") {
    if (sender.tab && typeof sender.tab.id === "number" && sender.frameId === 0 && typeof message.lit === "boolean") pageIcon(sender.tab.id, message.lit);
    return;
  }
  // A web page can also stand outside a tab (in a panel of another extension).
  if (typeof sender.url === "string" && !sender.url.startsWith(chrome.runtime.getURL(""))) return;
  if (sender.tab) {
    let settingsPage = "";
    try {
      settingsPage = chrome.runtime.getURL("src/settings.html");
    } catch {
      settingsPage = "";
    }
    if (!settingsPage || typeof sender.url !== "string" || sender.url.split(/[?#]/)[0] !== settingsPage) return;
  }
  if (message.type === "applyGeneralState") {
    applyGeneralState().then(sendResponse);
    return true;
  }
  if (message.type === "updateLists") {
    updateLists(message.requestedAt).then(sendResponse);
    return true;
  }
  if (message.type === "revertLists") {
    revertLists().then(sendResponse);
    return true;
  }
  if (message.type === "tabSignal") {
    if (typeof message.tabId !== "number") {
      sendResponse({ ok: false });
      return;
    }
    takeTabSignal(message.tabId, message.host).then(sendResponse);
    return true;
  }
  if (message.type === "describeWindows") {
    describeWindows(message.hosts).then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  // "Open it" on the card: that window is the visitor's own, not one of the page.
  if (message.type === "visitorOpens") {
    visitorOpens(message.host, message.tabId);
    return;
  }
  if (message.type === "siteInfo") {
    expireListTestsNow()
      .then((expired) => siteInfo(typeof message.origin === "string" ? message.origin : "").then((r) => (expired ? Object.assign({}, r, { listTestExpired: true }) : r)))
      .then(sendResponse, (e) => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true;
  }
});
