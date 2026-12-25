// The Firefox script panel in the mockups: invented sites, the real choices.
// data-rows="buttons" (directions 1 and 2) or "select" (direction 3).
(function () {
  const { $, show } = Mock;
  const HOME = "news.example";
  const rows = [
    { site: "clipview.example", what: "Embedded frame", from: "other", state: "blocked" },
    { site: "widgets.example", what: "3 scripts", from: "other", state: "blocked" },
    { site: "news-static.example", what: "Same owner as this site", from: "owner", state: "always" },
    { site: HOME, what: "This site's own scripts", from: "own", state: "blocked" },
  ];
  const NOTES = {
    off: "All scripts run.",
    balanced: "This site's own scripts run. Others need your OK.",
    strict: "No script runs until you allow it.",
  };
  const STATES = { blocked: "Blocked", tab: "This tab only", always: "Always allowed" };
  let changed = false;

  const mode = () => {
    const picked = document.querySelector("[name=mode]:checked").value;
    return picked === "default" ? "balanced" : picked;
  };
  const isBlocked = (row, m) => row.state === "blocked" && (m === "strict" || (m === "balanced" && row.from === "other"));

  function element(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text) n.textContent = text;
    return n;
  }

  function change(row, state) {
    row.state = state;
    changed = true;
    paint();
  }

  function button(row, words, state, className) {
    const b = element("button", "btn small " + (className || ""), words);
    b.type = "button";
    b.append(element("span", "sr", " " + row.site));
    b.addEventListener("click", () => change(row, state));
    return b;
  }

  function item(row, blocked) {
    const li = element("li");
    const text = element("div", "text");
    text.append(element("span", "name", row.site), element("span", "what", row.state === "tab" ? "Allowed for this tab" : row.what));
    li.append(text);
    if (document.body.dataset.rows === "select") {
      const select = element("select");
      select.setAttribute("aria-label", "Scripts from " + row.site);
      for (const [value, words] of Object.entries(STATES)) {
        const option = element("option", "", words);
        option.value = value;
        option.selected = value === row.state;
        select.append(option);
      }
      select.addEventListener("change", () => change(row, select.value));
      li.append(select);
    } else if (blocked) {
      li.append(button(row, "Allow", "always"), button(row, "This tab", "tab"));
    } else if (row.from === "other") {
      li.append(button(row, "Undo", "blocked"));
    } else {
      li.append(button(row, "Block", "blocked"));
    }
    return li;
  }

  function paint() {
    const m = mode();
    const seen = rows.filter((r) => r.from !== "own" || m === "strict" || r.state !== "blocked");
    const blocked = seen.filter((r) => isBlocked(r, m));
    const allowed = seen.filter((r) => !isBlocked(r, m));
    if (document.body.dataset.rows === "select") {
      $("all").replaceChildren(...seen.map((r) => item(r, isBlocked(r, m))));
      show("rows", m !== "off");
    } else {
      $("blocked").replaceChildren(...blocked.map((r) => item(r, true)));
      show("blocked-none", blocked.length === 0);
      $("allowed").replaceChildren(...allowed.map((r) => item(r, false)));
      $("allowed-count").textContent = allowed.length;
      $("mode-note").textContent = NOTES[m];
    }
    $("blocked-count").textContent = blocked.length;
    show("reload", changed);
    Mock.refresh();
  }

  document.addEventListener("change", (e) => {
    if (e.target.name !== "mode") return;
    changed = true;
    paint();
  });
  $("reload").addEventListener("click", () => { changed = false; paint(); });
  paint();
})();
