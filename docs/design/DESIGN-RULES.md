# Adgecko design rules (the owner, 2026-11-02) - for AFTER the current build
- Icon: concept E, neon Twitch-purple gecko head snapping its tongue at a glitchy ad pixel (icon-E-gecko-snap.jpg). No shields.
- Popup: popup-1 style (popup-1-picked.jpg). "ads snapped today" counter needs real counting code; permission need UNVERIFIED.
- Simple and clean: show only what's needed. No animations, no mood icons, no tour.
- Zero setup: works on install; one small "you're protected" card on first open.
- Folded by default: gecko + site name + one status line + one big button (Allow this site / Block again). "Show more" unfolds.
- "Something broke?" -> one tap turns off extra filters for that site only, then asks "Did that fix it?".
  - As built (site-breakage job, 0.3.8; the rule above is unchanged): a small line under the question says what is off and what is still on for the page (from the worker's siteInfo, so it follows the switches), and that frames from addresses outside the tested site (frames under it follow the page) keep their own filters. After "No", an ordinary site with the ad lists on gets a second button, "Test with the ad lists off": an Allow with the same question, whose line says what stays on. No counter and no new permission.
- Twitch/YouTube/Kick stream-safe is baked in (core rule, not a setting): always play uninterrupted, fast, no ads.
- Quiet alerts: no pop-ups; threat blocks show only as a small magenta dot on the icon.
  - As built (audit note 2026-11-03, the rule above is unchanged): the dot appears only for page-guard blocks (clipboard, pop-up) on that tab. A threat-tier network block shows no dot, including a blocked page: Chrome reports no matches without declarativeNetRequestFeedback or activeTab, and neither is used. Chrome's own badge count needs no permission but counts ad blocks too and shows a number. A blocked clipboard write also shows a short notice on the page. Both points wait for the owner's decision.
- Advanced toggles and per-site list hidden behind a small gear (options page, loads only when opened).
- Themes: the owner's purple + one high-contrast accessibility theme (auto on with Windows high contrast / forced-colors, plus manual switch).
- States mockup: popup-states.jpg; high contrast: popup-high-contrast.jpg.

## Update 2026-11-02 (the owner)
The owner: only the "Something broke? / Fix this site" card is useful, plus an Allow button.
New single popup layout (replaces the 4 state cards):
- header: icon + name + gear
- site name
- one-line status (small text, not a card)
- "Something broke?" card with **Fix this site** button (after tap: "Did that fix it? Yes / No")
- **Allow this site** button (toggles to "Block again" when allowed)
- Show more fold stays (default folded)
- Status line copy (the owner): "streams untouched" was confusing, dropped. Use just "✅ Protected" / "Allowed – not blocking here". No jargon in status text.

## Update 2026-12-23 (the owner)
The owner picked a mix of two drawn directions (`proposals/README.md`) and confirmed the style profile in that file:
- Popup and Firefox script panel: direction 1. The layout and order of 2026-11-02 stay. The gecko is about twice as big, sharp at every size, and lit only while ads are blocked on the open page; it is dark when they are not. Two states, not a mood icon.
- **Allow this site** is the filled button, **Fix this site** an outlined one in its card, with a line that says it keeps ad blocking on. **Block again** is outlined. A red power sign marks an allowed site.
- Notice on a page and settings page: direction 2, with the big neon gecko. About the notice the owner said: "i like this".
- Toolbar icon: grey on an allowed site too, and the magenta dot is a round dot ("better method").
- No label on the screen that says ads are being blocked: "just do the work silently". This ends the "Blocking ads" label on YouTube and Twitch. The warning about a blocked copied command stays, because the visitor has to act on it.
- As built (`README.md`, step 11): one filled button at most, the next step; a button that could do nothing is not shown; "Test with the ad lists off" is now "Test without ad blocking"; the notice stays until it is closed. Two points wait for the owner: should the notice also leave by itself, and should Twitch's one line about a black picture stay.

## Update 2026-12-25 (the owner)
The owner designed a notice for a window that was blocked on a click:
- The toolbar gecko "breathes" slowly, like a soft light, for about 5 minutes. This is the one exception to "No animations" and "Quiet alerts" above.
- In the popup, right beneath the logo: what was blocked, a description of the website, and its domain. The domain is what the visitor needs to decide.
- Two choices there: open it, or always allow it.
- As built: a purple glow on the icon, 8 steps in 4 seconds, 2 pictures a second, only while the tab is shown. It ends when the popup is opened, the page is left or 5 minutes are over; then the still dot stays. A switch under **Look** turns it off. It starts switched off when the system asks for less movement (on Windows: animation effects off), and the visitor's own choice counts more.
- As built: the newest three windows and a count of the rest. The registrable domain is large, the names in front of it are small and quiet, because a page can write anything there. No "Open it" and no "Always allow" for a website on the malware list.
