// The popup of directions 1 and 2: the same steps as today, in fewer words.
// Direction 3 has its own flow (3/popup.js).
Mock.start((s) => {
  const { $, show, text, mark, name } = Mock;
  const site = s.page === "site" && s.enabled;
  const allowed = s.level === "off";
  const asking = site && !!s.ask;
  const works = site && s.ads; // false: only known bad sites are blocked here

  let kind = "ok";
  let words = "Protected";
  if (s.page === "none") { kind = ""; words = "Adgecko works on websites only"; }
  else if (!s.enabled) { kind = "stop"; words = "Adgecko is off"; }
  else if (!s.ads) { kind = ""; words = "Only known bad sites are blocked here"; }
  else if (allowed && s.builtIn) { kind = ""; words = "Allowed – built-in YouTube ad blocking still runs"; }
  else if (allowed) { kind = "stop"; words = "Allowed – not blocking here"; }
  else if (!s.lists) { kind = "stop"; words = "Ad lists off – turned off in settings"; }
  else if (s.level === "light") words = "Protected – fewer filters here";
  document.body.dataset.lit = Mock.blocks(s) ? "on" : "off";
  name("host", s.page === "none" ? "No website found" : s.site);
  text("status-text", words);
  mark("mark", kind);

  // One card at a time: a question, then what was blocked, then the welcome.
  const popup = works && !asking && s.popups !== "none";
  const copied = works && !asking && !popup && s.copied;
  const welcome = site && !asking && !popup && !copied && !s.welcomed;
  show("welcome", welcome);
  show("popup-card", popup);
  text("popup-title", s.popups === "allowed" ? "Pop-ups are allowed here" : "Pop-up blocked");
  text("popup-note", s.popups === "allowed" ? "Click the link on the page again." : "Wanted it? Allow pop-ups, then click the link again.");
  text("popup-button", s.popups === "allowed" ? "Block pop-ups again" : "Allow pop-ups here");
  show("copy-card", copied);
  document.body.dataset.view = asking || popup || copied || welcome || s.more ? "card" : "rest";

  show("fix-card", works && (asking || (!allowed && s.fixable)));
  show("fix-start", !asking && s.level === "full" && !s.after);
  show("fix-hint", s.lists);
  text("fix-hint", s.copied ? "Turns off the guard that blocked this" : "Keeps ad blocking on");
  document.body.dataset.warn = s.copied ? "on" : "off";
  show("fix-ask", asking);
  $("fix-reload").classList.toggle("fill", s.reload);
  text("fix-scope", s.ask === "lists"
    ? "Off: ad blocking, hidden ad boxes, the pop-up guard. On: known bad sites, copied commands."
    : "Off: hidden ad boxes, the pop-up guard, copied commands. On: ad blocking, known bad sites.");
  show("fix-kept", !asking && s.level === "light");
  show("fix-next", !asking && s.after === "light");
  show("fix-none", !asking && s.after === "lists");

  show("reload", site && !asking && s.reload);
  const main = $("allow");
  // Not next to the second question: "No" there already brings the blocking back.
  show("allow", works && !(asking && (s.ask === "lists" || document.body.dataset.lead === "fix")));
  text("allow", allowed ? "Block again" : "Allow this site");
  main.dataset.act = allowed ? "block" : "allow";
  // The filled button at rest: Allow, as in the picked pictures (direction 1),
  // or the safer Fix (direction 2). None after a trick: both lower the guard.
  const lead = s.copied || asking || s.reload || !s.lists ? "" : allowed ? "block" : document.body.dataset.lead;
  main.classList.toggle("fill", lead === "allow" || (lead === "block" && document.body.dataset.lead === "fix"));
  main.classList.toggle("back", allowed);
  $("fix-button").classList.toggle("fill", lead === "fix");
  show("turn-on", s.page === "site" && (!s.enabled || !s.lists));
  text("turn-on", s.enabled ? "Turn the ad lists on" : "Turn on");
  show("no-page", s.page === "none");
  $("more").open = s.more;
});
