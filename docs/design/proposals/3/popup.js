// Direction 3: one list with three choices replaces "Fix this site", its
// questions, "Undo fix", "Allow this site" and "Block again".
Mock.start((s) => {
  const { $, show, text, mark, name } = Mock;
  const site = s.page === "site" && s.enabled;
  const works = site && s.ads; // false: only known bad sites are blocked here
  const allowed = s.level === "off";

  let kind = "ok";
  let words = "Protected";
  if (s.page === "none") { kind = ""; words = "Adgecko works on websites only"; }
  else if (!s.enabled) { kind = "stop"; words = "Adgecko is off"; }
  else if (!s.ads) { kind = ""; words = "Only known bad sites are blocked"; }
  else if (allowed && s.builtIn) { kind = ""; words = "Allowed – built-in YouTube ad blocking still runs"; }
  else if (allowed) { kind = "stop"; words = "Allowed – not blocking here"; }
  else if (!s.lists) { kind = "stop"; words = "Ad lists off in settings"; }
  else if (s.level === "light") words = "Protected – fewer filters";
  document.body.dataset.lit = Mock.blocks(s) ? "on" : "off";
  name("host", s.page === "none" ? "No website found" : s.site);
  text("status-text", words);
  mark("mark", kind);

  // One line at a time: what was blocked comes before the welcome.
  const popup = works && s.popups !== "none";
  const copied = works && !popup && s.copied;
  show("welcome", site && !popup && !copied && !s.welcomed);
  show("popup-line", popup);
  text("popup-text", s.popups === "allowed" ? "Pop-ups are allowed here" : "Pop-up blocked");
  text("popup-button", s.popups === "allowed" ? "Block again" : "Allow pop-ups");
  show("copy-line", copied);

  show("levels", works);
  show("level-light", s.fixable);
  text("what-light", s.copied ? "Turns off the guard that blocked this" : "Something broke? Try this first");
  for (const r of document.querySelectorAll("input[name=level]")) r.checked = r.value === s.level;
  show("reload", site && s.reload);
  show("turn-on", s.page === "site" && (!s.enabled || !s.lists));
  text("turn-on", s.enabled ? "Turn the ad lists on" : "Turn on");
  show("no-page", s.page === "none");
  $("more").open = s.more;
});
Mock.$("levels").addEventListener("change", (e) => Mock.act("level", e.target.value));
