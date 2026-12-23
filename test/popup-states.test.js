// The states of the popup as the owner picked them on 2026-12-23
// (docs/design/DESIGN-RULES.md, update of that day): the gecko is lit only while
// ads are blocked on the open page, one button at most is filled, no state is a
// dead end, and a blocked command never leads to the button that lowers the guard.
import popupHtml from "../src/popup.html" with { type: "text" };
import { openPopup } from "./fixtures/popup-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
function same(a, b, l) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${l}: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }

const PAGE = "https://news.example/story";
const YOUTUBE = { pageHref: "https://www.youtube.com/watch?v=x", scripted: false, streamTop: true };
const allowed = (host) => ({ siteOverrides: { [host]: { enabled: false } } });
const on = (features = {}, enabled = true) => ({ v: 2, enabled, features });
// What a person sees at the top: the gecko, the mark, the words.
const top = (p) => [p.el["brand-icon"].dataset.lit, p.el["status-mark"].dataset.mark, p.status.textContent];
// The filled buttons that show. A quiet or allowed main button is outlined.
function filled(p) {
  const out = [];
  if (!p.el["fix-ask"].hidden && p.el["fix-reload"].dataset.quiet !== "true") out.push("fix-reload");
  for (const id of ["turn-on", "reload-page"]) if (!p.el[id].hidden && p.el[id].dataset.quiet !== "true") out.push(id);
  if (!p.el["fix-lists"].hidden) out.push("fix-lists");
  const b = p.button;
  if (!b.hidden && !b.disabled && b.dataset.quiet !== "true" && b.dataset.allowed !== "true") out.push("allow-site");
  return out;
}

Deno.test("popup states: the gecko is lit only while ads are blocked on the open page, and the words say why", async () => {
  const cases = [
    ["an ordinary page", { pageHref: PAGE }, ["on", "ok", "Protected"]],
    ["an allowed site", { pageHref: PAGE, stored: allowed("news.example") }, ["off", "stop", "Allowed – not blocking here"]],
    ["a fixed site", { pageHref: PAGE, stored: { siteOverrides: { "news.example": { features: { cosmetic: false, guardClipboard: false, guardPopups: false } } } } }, ["on", "ok", "Protected – fewer filters here"]],
    ["YouTube", YOUTUBE, ["on", "ok", "Protected"]],
    ["YouTube, allowed", { ...YOUTUBE, stored: allowed("www.youtube.com") }, ["on", "none", "Allowed – built-in YouTube ad blocking still runs"]],
    ["Kick, allowed", { pageHref: "https://kick.com/x", scripted: false, streamTop: true, stored: allowed("kick.com") }, ["off", "stop", "Allowed – not blocking here"]],
    ["Kick, with its switch off", { pageHref: "https://kick.com/x", scripted: false, streamTop: true, stored: { settings: on({ kick: false }) } }, ["off", "stop", "Ad blocking is off here"]],
    ["a site with the ad lists off", { pageHref: PAGE, stored: { siteOverrides: { "news.example": { features: { network: false } } } } }, ["off", "stop", "Ad blocking is off here"]],
    ["YouTube Studio", { pageHref: "https://studio.youtube.com/", scripted: false, streamTop: true, limited: { threat: true } }, ["off", "none", "Only known bad sites are blocked here"]],
    ["Adgecko off", { pageHref: PAGE, stored: { settings: on({}, false) } }, ["off", "stop", "Adgecko is off"]],
    ["the ad lists off", { pageHref: PAGE, stored: { settings: on({ network: false }) } }, ["off", "stop", "Ad blocking is off"]],
    ["Adgecko off, on YouTube", { ...YOUTUBE, stored: { settings: on({}, false) } }, ["off", "stop", "Off – built-in YouTube ad blocking still runs"]],
    ["the ad lists off, on YouTube", { ...YOUTUBE, stored: { settings: on({ network: false }) } }, ["on", "ok", "Protected"]],
    ["no website", { pageHref: "chrome://extensions/", scripted: false }, ["off", "none", "Adgecko works on websites only"]],
  ];
  for (const [name, opts, want] of cases) same(top(await openPopup(opts)), want, name);
});

Deno.test("popup states: until the page has answered the gecko waits, so it never lights up and goes dark again", async () => {
  const p = await openPopup({ pageHref: PAGE, answerLater: true, stored: allowed("news.example") });
  same(p.el["brand-icon"].dataset.lit, "wait", "while the page is asked");
  await p.answer();
  same(p.el["brand-icon"].dataset.lit, "off", "an allowed site");
});

Deno.test("popup states: at most one button is filled, and which one", async () => {
  let p = await openPopup({ pageHref: PAGE });
  same(filled(p), ["allow-site"], "an ordinary page: Allow, as in the picked pictures");
  await p.el["fix-site"].fire("click");
  same(filled(p), ["fix-reload"], "Did that fix it?: Reload page");
  await p.el["fix-no"].fire("click");
  same([filled(p), p.el["reload-page"].hidden], [["fix-lists"], false], "Still broken?: the next test; a reload brings the filters back at once");
  await p.el["fix-lists"].fire("click");
  same(filled(p), ["fix-reload"], "the second question: Reload page");
  assert(p.button.hidden, "no Block again next to the second question: No brings the blocking back");
  await p.el["fix-no"].fire("click");
  same(filled(p), ["reload-page"], "Probably not Adgecko: the page needs a reload");

  p = await openPopup({ pageHref: PAGE });
  await p.button.fire("click");
  same([filled(p), p.button.textContent, p.button.dataset.allowed], [["reload-page"], "Block again", "true"], "just allowed: Reload page is next");
  p = await openPopup({ pageHref: PAGE, stored: allowed("news.example") });
  same([filled(p), p.button.hidden], [[], false], "an allowed site: Block again is outlined and the only button");
  p = await openPopup({ pageHref: "https://kick.com/x", scripted: false, streamTop: true, stored: { settings: on({ kick: false }) } });
  same([filled(p), p.button.hidden], [[], false], "ads are not blocked here anyway: Allow is no next step");
});

Deno.test("popup states: a reload that was asked for is done, so the button steps back", async () => {
  let p = await openPopup({ pageHref: PAGE });
  await p.el["fix-site"].fire("click");
  await p.el["fix-reload"].fire("click");
  same([filled(p), p.el["fix-ask"].hidden, p.el["fix-reload"].hidden], [[], false, false], "the question stays, and Yes and No are next");
  await p.el["fix-no"].fire("click");
  await p.el["fix-lists"].fire("click");
  same(filled(p), ["fix-reload"], "the second test needs a reload of its own");

  p = await openPopup({ pageHref: PAGE });
  await p.button.fire("click");
  same([p.el["reload-page"].hidden, p.el.said.textContent], [false, "Reload the page to see the change."], "just allowed; a screen reader hears what is next");
  await p.el["reload-page"].fire("click");
  same([p.el["reload-page"].hidden, p.el.said.textContent, p.button.textContent], [true, "", "Block again"], "reloaded");
});

Deno.test("popup states: the question about ad blocking says what Yes does", async () => {
  const p = await openPopup({ pageHref: PAGE });
  await p.el["fix-site"].fire("click");
  same(p.el["fix-ask-note"].textContent, "Reload the page and look.", "the first question");
  await p.el["fix-no"].fire("click");
  await p.el["fix-lists"].fire("click");
  same(p.el["fix-ask-note"].textContent, "Reload the page and look. Yes keeps ad blocking off here.", "the second one");
});

Deno.test("popup states: a blocked command shows first, and no filled button lowers the guard that blocked it", async () => {
  const p = await openPopup({ pageHref: PAGE, signal: { kind: "clipboard", at: 1 } });
  assert(!p.el["copy-card"].hidden, "the card says what happened");
  // Someone who wanted the text gets the safe way, in the words of the notice on the page.
  assert(/Wanted it\? Select the text and press <span id="copy-keys">Ctrl\+C<\/span>\./.test(popupHtml), "and how to copy it on purpose");
  same(filled(p), [], "no filled button");
  assert(/^Turns off the guard/.test(p.el["fix-hint"].textContent), "Fix says what it would do: " + p.el["fix-hint"].textContent);
  const calm = await openPopup({ pageHref: PAGE });
  assert(calm.el["copy-card"].hidden, "no card without a blocked command");
  same(calm.el["fix-hint"].textContent, "Keeps ad blocking on", "the usual hint");
  // Allow keeps the clipboard guard on, so a command can be blocked on an allowed site too.
  const there = await openPopup({ pageHref: PAGE, stored: allowed("news.example"), signal: { kind: "clipboard", at: 1 } });
  assert(!there.el["copy-card"].hidden, "also on an allowed site");
});

Deno.test("popup states: Adgecko off can be turned on here, the ad lists too; the other switches stay as they are", async () => {
  let p = await openPopup({ pageHref: PAGE, stored: { settings: on({ guardPopups: false }, false) } });
  same([p.el["turn-on"].hidden, p.el["turn-on"].textContent, p.button.hidden, p.el["fix-card"].hidden], [false, "Turn on", true, true], "only the way back");
  await p.el["turn-on"].fire("click");
  same(p.storage.settings, on({ guardPopups: false }, true), "only the main switch changed");
  same(top(p), ["on", "ok", "Protected"], "and it shows at once");
  assert(!p.el["reload-page"].hidden, "the open page needs a reload");

  p = await openPopup({ pageHref: PAGE, stored: { settings: on({ network: false, cosmetic: false }) } });
  same([p.el["turn-on"].hidden, p.el["turn-on"].textContent], [false, "Turn ad blocking on"], "ad blocking");
  await p.el["turn-on"].fire("click");
  same(p.storage.settings, on({ network: true, cosmetic: false }), "only the lists switch changed");

  p = await openPopup({ pageHref: PAGE });
  assert(p.el["turn-on"].hidden, "nothing to turn on");
});

Deno.test("popup states: where a button could do nothing it does not show", async () => {
  const none = await openPopup({ pageHref: "chrome://extensions/", scripted: false });
  same([none.el["site-host"].textContent, none.button.hidden, none.el["fix-card"].hidden, none.el["open-allow-domain"].hidden], ["No website found", true, true, false], "no website: no dead buttons, but the way out");
  assert(/Reload the page/.test(none.note.textContent), "a page opened before Adgecko: " + none.note.textContent);
  const kick = await openPopup({ pageHref: "https://kick.com/x", scripted: false, streamTop: true });
  same([kick.el["fix-card"].hidden, kick.button.hidden], [true, false], "Kick has nothing to fix");
  const studio = await openPopup({ pageHref: "https://studio.youtube.com/", scripted: false, streamTop: true, limited: { threat: true } });
  same([studio.el["fix-card"].hidden, studio.button.hidden], [true, true], "YouTube Studio: nothing to fix or allow");
});

Deno.test("popup states: one card at a time, what was blocked before the welcome", async () => {
  const first = await openPopup({ pageHref: PAGE });
  assert(!first.el.welcome.hidden, "the first open");
  const both = await openPopup({ pageHref: PAGE, signal: { kind: "popup", at: 1 } });
  same([both.el["popup-card"].hidden, both.el.welcome.hidden], [false, true], "a blocked pop-up on the first open");
  const off = await openPopup({ pageHref: PAGE, stored: { settings: on({}, false) } });
  assert(off.el.welcome.hidden, "not while Adgecko is off");
});

Deno.test("popup states: You're protected is said on a website, and waits for one", async () => {
  const none = await openPopup({ pageHref: "chrome://extensions/", scripted: false });
  same([none.el.welcome.hidden, none.storage.popupWelcomed], [true, undefined], "not above No website found, and not used up by it");
  const first = await openPopup({ pageHref: PAGE });
  same([first.el.welcome.hidden, first.storage.popupWelcomed], [false, true], "the first website");
  assert((await openPopup({ pageHref: PAGE, stored: { popupWelcomed: true } })).el.welcome.hidden, "never again");
});

Deno.test("popup states: Show more says how old the lists are in plain words", async () => {
  const lists = async (stored) => (await openPopup({ pageHref: PAGE, stored: Object.assign({ popupWelcomed: true }, stored) })).el["lists-status"].textContent;
  const ago = (min) => Date.now() - min * 60000;
  same(await lists({}), "Built in", "never refreshed");
  same(await lists({ generalListStatus: "Lists updated (154291 domains).", generalListUpdatedAt: ago(130) }), "Updated 2 hours ago", "refreshed");
  same(await lists({ generalListStatus: "Lists updated (154291 domains).", generalListUpdatedAt: ago(3) }), "Updated 3 minutes ago", "just now");
  same(await lists({ generalListStatus: "Lists updated (154291 domains).", generalListUpdatedAt: ago(60 * 24 * 3) }), "Updated 3 days ago", "a while ago");
  const failed = await lists({ generalListStatus: "Using the built-in lists (refresh failed; will retry later). Problems: easylist.to: network error (Failed to fetch)." });
  same(failed, "Built in, will try to update again", "no raw errors in the popup");
});
