#!/usr/bin/env python3
"""Merge stream-exclusion allows + list-pack block rules into general-network.json.

The stream hosts of the allow rules (SITE_DOMAINS, VIDEO_CDN_DOMAINS) are
checked against the one stream-host list, STREAM_SITES in
src/settings/features.js (check_stream_hosts, CONCERNS M1, L-6): each host
must be there, and each host there must be in an allow rule or in
STREAM_SITES_NOT_ALLOWED. main() stops before it writes when they differ.
test/dnr.test.js reads the lists from src/rules/dnr-merge-meta.json and runs
the same check. Renumbers list-pack block ids so they never collide with
exclusion ids 1–2. Does not edit playback files.

URL rules (scripts/pack-url-rules.mjs: list filters with a URL pattern and
the lists' path exceptions, priority 1, block or allow, a `urlFilter` and no
`requestDomains`) follow the domain block rules and get the next ids. The
extra tracker rule stays the last rule with the highest id.

  merge-dnr-rules.py [BLOCKS.json [URL-RULES.json]] [--no-url-rules] [--reuse-blocks]

--no-url-rules: merge without URL rules (without it, a missing URL-rules
file is an error, so the rules cannot be lost by accident).
--reuse-blocks: take the domain block rules from the shipped
general-network.json, not from the packer's cache (a merge with no list
download, for a change to the rules that this script adds).
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "rules" / "general-network.json"
META_OUT = ROOT / "src" / "rules" / "dnr-merge-meta.json"
# The packer's metadata; the merger records the post-merge rule count of the
# shipped file there, so meta.json and general-network.json cannot drift
# (test/meta-counts.test.js). dnr_rules_total stays the list-rule count.
PACK_META = ROOT / "src" / "rules" / "meta.json"
_ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
_FLAGS = {a for a in sys.argv[1:] if a.startswith("--")}
LIST_BLOCKS = (
    Path(_ARGS[0])
    if len(_ARGS) > 0
    else ROOT / "scripts" / ".dnr-cache" / "general-network.blocks.json"
)
URL_RULES = (
    Path(_ARGS[1])
    if len(_ARGS) > 1
    else ROOT / "scripts" / ".dnr-cache" / "url-rules.json"
)

# Each host here must be in STREAM_SITES (src/settings/features.js); see
# check_stream_hosts. Page hosts: allowAllRequests for their frames (Twitch:
# a plain allow without ads.twitch.tv). Media hosts: a plain allow.
SITE_DOMAINS = [
    "twitch.tv",
    "youtube.com",
    "youtu.be",
    "youtube-nocookie.com",
    "youtubekids.com",
    "kick.com",
]
VIDEO_CDN_DOMAINS = [
    "ttvnw.net",
    "jtvnw.net",
    "twitchcdn.net",
    "googlevideo.com",
    "ytimg.com",
    "ggpht.com",
    "live-video.net",
]
# STREAM_SITES hosts that no static allow rule names (as shipped since 0.3.6).
# The never-block suffixes still keep list rules from naming them. Whether the
# allow rules should cover them is open: the effect on Twitch extensions and
# Kick media is UNVERIFIED (CONCERNS M1). A move into SITE_DOMAINS or
# VIDEO_CDN_DOMAINS changes the shipped rules.
STREAM_SITES_NOT_ALLOWED = [
    "twitchcdn.com",
    "ext-twitch.tv",
    "kickusercontent.com",
    "kick-streamer.com",
]
FEATURES_JS = ROOT / "src" / "settings" / "features.js"


def read_stream_sites(text: str | None = None) -> list[str]:
    """STREAM_SITES from src/settings/features.js, in source order."""
    src = FEATURES_JS.read_text(encoding="utf-8") if text is None else text
    m = re.search(r"const STREAM_SITES = Object\.freeze\(\[([^\]]*)\]\)", src)
    if not m:
        raise ValueError("STREAM_SITES not found in src/settings/features.js")
    hosts = re.findall(r'"([^"]+)"', m.group(1))
    if not hosts:
        raise ValueError("STREAM_SITES in src/settings/features.js is empty")
    return hosts


def check_stream_hosts(stream_sites: list[str] | None = None) -> None:
    """Raise ValueError when the allow-rule hosts and STREAM_SITES differ."""
    sites = set(read_stream_sites() if stream_sites is None else stream_sites)
    allowed = set(SITE_DOMAINS) | set(VIDEO_CDN_DOMAINS)
    named = allowed | set(STREAM_SITES_NOT_ALLOWED)
    problems = []
    if allowed & set(STREAM_SITES_NOT_ALLOWED):
        problems.append("in an allow rule and in STREAM_SITES_NOT_ALLOWED: " + ", ".join(sorted(allowed & set(STREAM_SITES_NOT_ALLOWED))))
    if named - sites:
        problems.append("not in STREAM_SITES: " + ", ".join(sorted(named - sites)))
    if sites - named:
        problems.append("STREAM_SITES host with no decision here: " + ", ".join(sorted(sites - named)))
    if problems:
        raise ValueError("merge-dnr-rules.py stream hosts differ from src/settings/features.js: " + "; ".join(problems))


EXCLUSION_ID_START = 1
EXCLUSION_PRIORITY = 2_000_000
BLOCK_ID_START = 100
BLOCK_PRIORITY = 1
IMPORTANT_PRIORITY = 2


def build_exclusion_rules() -> list[dict]:
    frame_allow_all = [domain for domain in SITE_DOMAINS if domain != "twitch.tv"]
    return [
        {
            "id": EXCLUSION_ID_START,
            "priority": EXCLUSION_PRIORITY,
            "action": {"type": "allowAllRequests"},
            "condition": {
                "requestDomains": frame_allow_all,
                "resourceTypes": ["main_frame", "sub_frame"],
            },
        },
        {
            "id": EXCLUSION_ID_START + 1,
            "priority": EXCLUSION_PRIORITY,
            "action": {"type": "allow"},
            "condition": {
                "requestDomains": ["twitch.tv"],
                "excludedRequestDomains": ["ads.twitch.tv"],
            },
        },
        {
            "id": EXCLUSION_ID_START + 2,
            "priority": EXCLUSION_PRIORITY,
            "action": {"type": "allow"},
            "condition": {"requestDomains": list(VIDEO_CDN_DOMAINS)},
        },
    ]


# YouTube-only ad host block (uMatrix-style: doubleclick off, google/googlevideo on).
# Must outrank the YouTube allowAllRequests frame rule, and is scoped by
# initiatorDomains so doubleclick on other sites is left to the lists.
YT_AD_BLOCK_ID = 4
YT_AD_BLOCK_PRIORITY = EXCLUSION_PRIORITY + 1
YT_INITIATORS = ["youtube.com", "youtube-nocookie.com", "youtubekids.com"]
YT_AD_HOSTS = ["doubleclick.net"]

# Captcha widget hosts no block rule may name: the ONE list in
# src/rules/never-block-captcha.json (the packer's NEVER_BLOCK_CAPTCHA reads it too).
CAPTCHA_SUFFIXES = tuple(
    json.loads((ROOT / "src" / "rules" / "never-block-captcha.json").read_text(encoding="utf-8"))["suffixes"]
)


# Condition fields a packed list block rule may carry besides requestDomains.
# A rule with any other field is refused (main() fails) rather than copied
# without it, because a dropped narrowing field widens the rule.
SCOPED_CONDITION_KEYS = (
    "resourceTypes",
    "excludedResourceTypes",
    "domainType",
    "initiatorDomains",
    "excludedInitiatorDomains",
    "requestMethods",
    "excludedRequestMethods",
    "excludedRequestDomains",
)


def renumber_blocks(blocks: list[dict]) -> list[dict]:
    """Packed list block rules -> merged block rules (ids from BLOCK_ID_START,
    priority BLOCK_PRIORITY). Non-block rules are skipped.

    The whole condition is copied: scoped list rules carry resourceTypes /
    excludedResourceTypes / domainType and the initiator, method and denyallow
    fields (src/general/filter-options.js keyToCondition), and dropping any of
    them would widen the rule (H-2). A condition field outside
    SCOPED_CONDITION_KEYS raises ValueError instead of being lost.
    """
    out: list[dict] = []
    rid = BLOCK_ID_START
    for rule in blocks:
        if rule.get("action", {}).get("type") != "block":
            # List-pack should be blocks only; skip stray allows from older stubs.
            continue
        unknown = sorted(set(rule["condition"]) - {"requestDomains", *SCOPED_CONDITION_KEYS})
        if unknown:
            raise ValueError(f"block rule {rule.get('id')} has condition fields the merger cannot copy: {unknown}")
        cond = {"requestDomains": list(rule["condition"]["requestDomains"])}
        # Keep these exact, unscoped hosts in the extra rule. The worker
        # carries that rule across list refreshes. A scoped entry cannot
        # take its place, and must keep all its original conditions.
        if set(rule["condition"]) == {"requestDomains"}:
            cond["requestDomains"] = [d for d in cond["requestDomains"] if d not in KEPT_EXTRA_HOSTS]
            if not cond["requestDomains"]:
                continue
        for key in SCOPED_CONDITION_KEYS:
            if key in rule["condition"]:
                value = rule["condition"][key]
                cond[key] = list(value) if isinstance(value, list) else value
        out.append({
            "id": rid,
            "priority": BLOCK_PRIORITY,
            "action": {"type": "block"},
            "condition": cond,
        })
        rid += 1
    return out


# Condition fields of a URL rule (scripts/lib/url-rules.mjs, ruleProblem).
URL_RULE_CONDITION_KEYS = (
    "urlFilter",
    "regexFilter",
    "isUrlFilterCaseSensitive",
    "resourceTypes",
    "excludedResourceTypes",
    "domainType",
    "initiatorDomains",
    "excludedInitiatorDomains",
    "requestMethods",
    "excludedRequestMethods",
    "excludedRequestDomains",
)


def number_url_rules(rules: list[dict], first_id: int) -> list[dict]:
    """URL rules -> merged rules with ids from first_id, priority
    BLOCK_PRIORITY, blocks before allows as given. A rule that is not a plain
    priority-1 block or allow with a URL pattern (or, with no pattern, with
    initiatorDomains), that has a field outside URL_RULE_CONDITION_KEYS, or
    whose pattern is anchored on a stream host, raises ValueError: nothing is
    merged."""
    stream = set(SITE_DOMAINS) | set(VIDEO_CDN_DOMAINS) | set(STREAM_SITES_NOT_ALLOWED)
    out: list[dict] = []
    rid = first_id
    for rule in rules:
        action = rule.get("action", {}).get("type")
        cond = rule.get("condition")
        if action not in ("block", "allow") or not isinstance(cond, dict):
            raise ValueError(f"URL rule {len(out)} is not a block or allow rule")
        prio = rule.get("priority", BLOCK_PRIORITY)
        if action == "allow" and prio != BLOCK_PRIORITY:
            raise ValueError(f"URL allow rule {len(out)} has a priority other than {BLOCK_PRIORITY}")
        if action == "block" and prio not in (BLOCK_PRIORITY, IMPORTANT_PRIORITY):
            raise ValueError(f"URL block rule {len(out)} has an invalid priority: {prio}")
        unknown = sorted(set(cond) - set(URL_RULE_CONDITION_KEYS))
        if unknown:
            raise ValueError(f"URL rule {len(out)} has condition fields the merger does not accept: {unknown}")
        uf = cond.get("urlFilter")
        rf = cond.get("regexFilter")
        if rf is not None:
            if uf is not None or not isinstance(rf, str) or not rf or not all(0x21 <= ord(c) <= 0x7E for c in rf):
                raise ValueError(f"URL rule {len(out)} has a regexFilter that Chrome refuses: {rf!r}")
        elif uf is None:
            if not cond.get("initiatorDomains"):
                pings_only = (rule.get("action") or {}).get("type") == "block" and cond.get("domainType") == "thirdParty" and cond.get("resourceTypes") == ["ping"]
                if not pings_only:
                    raise ValueError(f"URL rule {len(out)} has no urlFilter and no initiatorDomains")
        elif not isinstance(uf, str) or not uf or not all(0x21 <= ord(c) <= 0x7E for c in uf) or uf.startswith("||*"):
            raise ValueError(f"URL rule {len(out)} has a urlFilter that Chrome refuses: {uf!r}")
        if action == "block" and isinstance(uf, str):
            host = (_urlfilter_host(uf) or "").lower().rstrip(".")
            if any(host == h or host.endswith("." + h) for h in stream):
                raise ValueError(f"URL block rule {len(out)} names the stream host {host}")
        out.append({
            "id": rid,
            "priority": prio,
            "action": {"type": action},
            "condition": {k: (list(v) if isinstance(v, list) else v) for k, v in cond.items()},
        })
        rid += 1
    return out


def shipped_list_blocks() -> list[dict]:
    """The domain block rules of the shipped general-network.json (for
    --reuse-blocks): the ids from block_id_start up to the first URL rule or,
    with none, the extra tracker rule (dnr-merge-meta.json)."""
    meta = json.loads(META_OUT.read_text(encoding="utf-8"))
    end = meta.get("url_rule_id_start") or meta["extra_tracker_rule_id"]
    rules = json.loads(OUT.read_text(encoding="utf-8"))
    return [r for r in rules if meta["block_id_start"] <= r["id"] < end]


def drop_hcaptcha(blocks: list[dict]) -> tuple[list[dict], int]:
    """Remove hCaptcha hosts from every block rule's requestDomains; drop a rule
    left with no domains. Returns (rules, number of hosts removed)."""
    out: list[dict] = []
    removed = 0
    for rule in blocks:
        if rule.get("action", {}).get("type") != "block":
            out.append(rule)
            continue
        domains = rule.get("condition", {}).get("requestDomains", [])
        kept = []
        for d in domains:
            h = d.lower().rstrip(".")
            if any(h == suf or h.endswith("." + suf) for suf in CAPTCHA_SUFFIXES):
                removed += 1
            else:
                kept.append(d)
        if domains and not kept:
            continue
        if len(kept) != len(domains):
            rule = {**rule, "condition": {**rule["condition"], "requestDomains": kept}}
        out.append(rule)
    return out, removed


# Every captcha suffix, bare and under the widget subdomains hCaptcha uses.
_HC_PROBE_URLS = [
    scheme + "://" + (label + "." if label else "") + suf + path
    for scheme in ("http", "https")
    for suf in CAPTCHA_SUFFIXES
    for label in ("", "a", "sentry", "stats", "widget", "imgs")
    for path in ("/", "/1/api.js", "/captcha")
]
# Anchored urlFilter host: ||host, |https://host, optional *. and a trailing port.
_URLFILTER_ANCHOR_RE = re.compile(r"(?i)^(?:\|\||\|https?://)(\*\.)?([^/^*|?#]+)")
# A regex that names a captcha host, not a lookalike (nothcaptcha.com, hcaptcha.com.evil).
_REGEX_HCAPTCHA_RE = re.compile(
    r"(?<![a-z0-9])(?:[a-z0-9-]+\.)*(?:" + "|".join(re.escape(s) for s in CAPTCHA_SUFFIXES) + r")(?![a-z0-9.-])", re.I
)


def _is_hcaptcha_host(host: str) -> bool:
    h = host.lower().rstrip(".")
    if ":" in h:
        name, _, port = h.rpartition(":")
        if port.isdigit():
            h = name
    return any(h == suf or h.endswith("." + suf) for suf in CAPTCHA_SUFFIXES)


def _urlfilter_host(url_filter: str) -> str | None:
    m = _URLFILTER_ANCHOR_RE.match(url_filter.strip())
    if not m:
        return None
    return m.group(2)


def _regex_names_hcaptcha(pattern: str) -> bool:
    text = pattern.replace("\\.", ".")
    return _REGEX_HCAPTCHA_RE.search(text) is not None


def drop_hcaptcha_filter_rules(blocks: list[dict]) -> tuple[list[dict], int]:
    """Drop block rules whose urlFilter is anchored on an hCaptcha host, or whose
    regexFilter names an hCaptcha host or matches an hCaptcha probe URL.
    Allow and other non-block rules are kept. Returns (rules, number dropped)."""
    out: list[dict] = []
    dropped = 0
    for rule in blocks:
        if rule.get("action", {}).get("type") == "block":
            cond = rule.get("condition", {})
            hit = False
            uf = cond.get("urlFilter")
            if isinstance(uf, str):
                host = _urlfilter_host(uf)
                if host and _is_hcaptcha_host(host):
                    hit = True
            rf = cond.get("regexFilter")
            if not hit and isinstance(rf, str):
                if _regex_names_hcaptcha(rf):
                    hit = True
                else:
                    try:
                        rx = re.compile(rf)
                        hit = any(rx.search(u) for u in _HC_PROBE_URLS)
                    except re.error:
                        hit = False
            if hit:
                dropped += 1
                continue
        out.append(rule)
    return out, dropped

# Ad and tracker hosts that sit under a never-block parent (googleapis.com,
# twitch.tv) or that we keep even when a list drops them.
KEPT_EXTRA_HOSTS = (
    "imasdk.googleapis.com",
    # The Twitch ad host (owner decision 2026-11-20). It is the only stream
    # host on a block rule. The packer drops every *.twitch.tv list line, and
    # the Twitch allow (rule 2) excludes ads.twitch.tv, so this rule blocks it.
    # test/dnr.test.js permits it only in this rule. UNVERIFIED in Chrome: the
    # Twitch player with this host blocked.
    "ads.twitch.tv",
    # ClickAdu's backup host: its page code loads the ads (banners, in-video
    # ads, pop-unders) from here when the lists block adv.clickadu.io and
    # clickadu.tech. No list named it on 2026-12-14; seen on three adult
    # forum and file-host sites in the owner's Chrome with 0.3.29.
    "qkuodcarb.in",
)
EXTRA_TRACKER_DOMAINS = [
    "facebook.net",
    "fundingchoicesmessages.google.com",
    # uBlock unbreak cancels the host-list entry. Keep the existing
    # dashboard exception in adgecko-exceptions.txt site-specific.
    "ads.tiktok.com",
    *KEPT_EXTRA_HOSTS,
]


def dedupe_extra_tracker_domains(extra_domains: list[str], blocks: list[dict]) -> list[str]:
    """Leave out extra-tracker hosts already covered by a whole-domain block rule
    (a block rule whose condition has requestDomains only)."""
    whole: set[str] = set()
    for rule in blocks:
        if rule.get("action", {}).get("type") != "block":
            continue
        cond = rule.get("condition") or {}
        if set(cond) != {"requestDomains"}:
            continue
        for d in cond.get("requestDomains") or []:
            h = str(d).lower().rstrip(".")
            if h:
                whole.add(h)
    out: list[str] = []
    for d in extra_domains:
        h = str(d).lower().rstrip(".")
        if h in whole:
            continue
        labels = h.split(".")
        if any(".".join(labels[i:]) in whole for i in range(1, len(labels) - 1)):
            continue
        out.append(d)
    return out


_EXACT_HOST_URLFILTER_RE = re.compile(r"^\|\|([a-z0-9][a-z0-9.-]*[a-z0-9])\^$", re.IGNORECASE)
_PLAIN_DISALLOWED_KEYS = frozenset((
    "domainType", "excludedResourceTypes", "excludedInitiatorDomains",
    "excludedRequestDomains", "requestMethods", "excludedRequestMethods",
    "isUrlFilterCaseSensitive",
))


def dedupe_blocks_covered_by_url_rules(blocks: list[dict], url_rules: list[dict]) -> tuple[list[dict], bool]:
    """Strip initiatorDomains (or drop the rule) from single-domain initiator-scoped
    domain block rules that are already 100% covered by an exact `||host^` URL
    block rule with equal-or-broader resourceTypes (e.g. html-load.com).
    Returns (blocks, changed)."""
    if not blocks or not url_rules:
        return blocks, False
    by_host: dict[str, list[dict]] = {}
    for u in url_rules:
        if u.get("action", {}).get("type") != "block":
            continue
        cond = u.get("condition") or {}
        if _PLAIN_DISALLOWED_KEYS & set(cond):
            continue
        uf = cond.get("urlFilter")
        if not isinstance(uf, str):
            continue
        m = _EXACT_HOST_URLFILTER_RE.match(uf)
        if not m:
            continue
        by_host.setdefault(m.group(1).lower(), []).append(cond)
    if not by_host:
        return blocks, False
    out: list[dict] = []
    changed = False
    for rule in blocks:
        if rule.get("action", {}).get("type") != "block":
            out.append(rule)
            continue
        cond = rule.get("condition") or {}
        rds = cond.get("requestDomains") or []
        inits = cond.get("initiatorDomains")
        if len(rds) != 1 or not inits or (_PLAIN_DISALLOWED_KEYS & set(cond)):
            out.append(rule)
            continue
        host = str(rds[0]).lower().rstrip(".")
        covers = by_host.get(host)
        if not covers:
            out.append(rule)
            continue
        r_types = set(cond.get("resourceTypes") or ()) if "resourceTypes" in cond else None
        drop_all = False
        drop_inits: set[str] = set()
        for c in covers:
            c_types = set(c.get("resourceTypes") or ()) if "resourceTypes" in c else None
            # Empty c_types means all non-main_frame types; r_types is covered iff
            # c_types is empty (and r_types does not contain main_frame) or r_types <= c_types.
            if c_types is None:
                if r_types is not None and "main_frame" in r_types:
                    continue
            else:
                if r_types is None or not r_types.issubset(c_types):
                    continue
            c_inits = c.get("initiatorDomains")
            if not c_inits:
                drop_all = True
                break
            drop_inits.update(c_inits)
        if drop_all:
            changed = True
            continue
        if drop_inits:
            kept = [h for h in inits if h not in drop_inits]
            if len(kept) != len(inits):
                changed = True
                if not kept:
                    continue
                rule = {**rule, "condition": {**cond, "initiatorDomains": kept}}
        out.append(rule)
    return out, changed


def build_youtube_ad_block_rules() -> list[dict]:
    return [
        {
            "id": YT_AD_BLOCK_ID,
            "priority": YT_AD_BLOCK_PRIORITY,
            "action": {"type": "block"},
            "condition": {
                "requestDomains": list(YT_AD_HOSTS),
                "initiatorDomains": list(YT_INITIATORS),
            },
        },
    ]


def main() -> int:
    try:
        check_stream_hosts()
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 2
    if "--reuse-blocks" in _FLAGS:
        blocks = shipped_list_blocks()
        print(f"reusing {len(blocks)} domain block rules of {OUT.name}")
    else:
        if not LIST_BLOCKS.is_file():
            print(f"missing block rules: {LIST_BLOCKS}", file=sys.stderr)
            return 2
        blocks = json.loads(LIST_BLOCKS.read_text(encoding="utf-8"))
    if not isinstance(blocks, list):
        print("block rules must be a JSON array", file=sys.stderr)
        return 2
    url_rules: list[dict] = []
    if "--no-url-rules" not in _FLAGS:
        if not URL_RULES.is_file():
            print(f"missing URL rules: {URL_RULES} (run scripts/pack-url-rules.mjs, or pass --no-url-rules)", file=sys.stderr)
            return 2
        url_rules = json.loads(URL_RULES.read_text(encoding="utf-8"))
        if not isinstance(url_rules, list):
            print("URL rules must be a JSON array", file=sys.stderr)
            return 2
        url_rules, url_hcaptcha = drop_hcaptcha_filter_rules(url_rules)
        print(f"dropped {url_hcaptcha} hCaptcha URL block rule(s)")
    blocks, hcaptcha_removed = drop_hcaptcha(blocks)
    print(f"removed {hcaptcha_removed} hCaptcha host(s) from block rules")
    blocks, hcaptcha_dropped = drop_hcaptcha_filter_rules(blocks)
    print(f"dropped {hcaptcha_dropped} hCaptcha block rule(s) by urlFilter/regexFilter")
    blocks, _ = dedupe_blocks_covered_by_url_rules(blocks, url_rules)

    try:
        renumbered = renumber_blocks(blocks)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 2
    rid = BLOCK_ID_START + len(renumbered)
    url_first_id = rid
    try:
        url_merged = number_url_rules(url_rules, url_first_id)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 2
    rid += len(url_merged)

    allows = build_exclusion_rules()
    yt_blocks = build_youtube_ad_block_rules()
    extra_domains = dedupe_extra_tracker_domains(EXTRA_TRACKER_DOMAINS, renumbered)
    extra_id = rid
    extra_rules = (
        [{
            "id": extra_id,
            "priority": BLOCK_PRIORITY,
            "action": {"type": "block"},
            "condition": {"requestDomains": extra_domains},
        }]
        if extra_domains
        else []
    )
    merged = allows + yt_blocks + renumbered + url_merged + extra_rules
    ids = [r["id"] for r in merged]
    if len(ids) != len(set(ids)):
        print("duplicate rule ids after merge", file=sys.stderr)
        return 2
    if len(merged) > 30000:
        print(f"rule count {len(merged)} exceeds 30000", file=sys.stderr)
        return 2

    OUT.write_text(json.dumps(merged, separators=(",", ":")), encoding="utf-8")
    meta = {
        "merged_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ruleset_id": "general",
        "path": "src/rules/general-network.json",
        "allow_rules": len(allows),
        "block_rules": len(renumbered) + len(extra_rules),
        "youtube_ad_block_rules": len(yt_blocks),
        "rule_count": len(merged),
        "exclusion_priority": EXCLUSION_PRIORITY,
        "site_domains": SITE_DOMAINS,
        "video_cdn_domains": VIDEO_CDN_DOMAINS,
        "block_id_start": BLOCK_ID_START,
        "source_blocks": "scripts/pack-filter-lists.py",
        "url_rule_id_start": url_first_id,
        "url_rules": len(url_merged),
        "url_block_rules": sum(1 for r in url_merged if r["action"]["type"] == "block"),
        "url_allow_rules": sum(1 for r in url_merged if r["action"]["type"] == "allow"),
        "source_url_rules": "scripts/pack-url-rules.mjs",
        "extra_tracker_rule_id": extra_id if extra_rules else None,
        "extra_tracker_domains": extra_domains,
    }
    META_OUT.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    record_merged_total(len(merged), meta["merged_at_utc"], renumbered)
    print(json.dumps(meta, indent=2))
    return 0


def record_merged_total(count: int, merged_at: str, list_rules: list[dict] | None = None) -> None:
    """Write the shipped general-network.json rule count into src/rules/meta.json."""
    if not PACK_META.is_file():
        return
    data = json.loads(PACK_META.read_text(encoding="utf-8"))
    data["general_network_rules_total"] = count
    data["general_network_merged_at_utc"] = merged_at
    if list_rules is not None:
        data["dnr_rules_total"] = len(list_rules)
        data["domains_total"] = sum(
            len(r["condition"]["requestDomains"])
            for r in list_rules
            if set(r["condition"]) == {"requestDomains"}
        )
        data["scoped_entries_total"] = sum(
            len(r["condition"]["requestDomains"])
            for r in list_rules
            if set(r.get("condition", {})) != {"requestDomains"}
        )
    PACK_META.write_text(json.dumps(data, indent=2, ensure_ascii=True) + "\n", encoding="utf-8")


if __name__ == "__main__":
    raise SystemExit(main())
