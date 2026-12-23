// Shows today's pictures next to the three clickable directions.
// Address: index.html#part=popup&state=protected&theme=purple&version=2
(function () {
  const VERSIONS = [
    { name: "Today", about: "Version 0.3.32." },
    { name: "1 Tidied up", about: "Today's layout. Two buttons that look different, a sharper gecko twice as big.", rule: "Your layout and order. New: Fix is no longer filled." },
    { name: "2 Neon sign", about: "The gecko is the status: lit while ads are blocked, dark when they are not.", rule: "Departs from your layout: the gecko leaves the header, the \"Something broke?\" card becomes a button, and Fix is filled instead of Allow." },
    { name: "3 One list", about: "One list with three choices replaces six buttons.", rule: "Departs most: no \"Something broke?\" card, no \"Did that fix it?\", no big Allow button, no name in the header." },
  ];
  // Icon states of today's version: an allowed site looks like any other.
  const TODAY_ICON = { off: "off", "lists-off": "off", "popup-blocked": "dot", "copy-blocked": "dot" };
  const SETS = { part: "parts", theme: "themes", state: "states", version: "versions" };
  const view = Object.assign({ part: "popup", theme: "purple", state: "protected", version: "2" }, Object.fromEntries(new URLSearchParams(location.hash.slice(1))));
  const $ = (id) => document.getElementById(id);
  const stage = $("stage");

  function element(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text) n.textContent = text;
    return n;
  }

  function picture(alt) {
    const { part, state, theme } = view;
    const img = element("img");
    img.src = "today/" + (part === "popup" ? "popup-" + state + "-" + theme : part === "settings" ? "settings-" + theme : part) + ".webp";
    img.alt = alt;
    return img;
  }

  function column(n) {
    const v = VERSIONS[n];
    const box = element("section", n ? "column" : "column today");
    if (view.part === "settings" || view.part === "notice") box.classList.add("full");
    box.append(element("h2", "", v.name));
    let about = v.about;
    if (!n && view.part === "scripts") about = "Site names break into one letter per line. The list is 5,017 px long.";
    if (!n && view.part === "notice") about = "It goes away after 12 seconds and does not say who speaks.";
    box.append(element("p", "about", about));
    if (view.part === "popup") {
      const strip = element("div", "strip");
      const icon = element("span", "icon");
      icon.dataset.icon = n ? "on" : TODAY_ICON[view.state] || "on";
      strip.append(icon, element("i"));
      box.append(strip);
    }
    if (n) {
      const frame = element("iframe");
      frame.title = v.name + ", " + view.part;
      frame.src = n + "/" + view.part + ".html#state=" + view.state + "&theme=" + view.theme;
      frame.style.height = view.part === "notice" ? "640px" : "420px";
      box.append(frame);
    } else {
      box.append(picture("Today's version: " + view.part));
    }
    if (v.rule && view.part === "popup") box.append(element("p", "rule", v.rule));
    return box;
  }

  function mark() {
    for (const [key, id] of Object.entries(SETS)) {
      for (const b of $(id).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset[key] === view[key]));
    }
    const one = view.part === "settings" || view.part === "notice";
    $("states").hidden = view.part !== "popup";
    $("versions").hidden = !one;
    $("toolbar").hidden = view.part !== "toolbar";
    stage.hidden = view.part === "toolbar";
    history.replaceState(null, "", "#" + new URLSearchParams(view));
  }

  function draw() {
    mark();
    const one = view.part === "settings" || view.part === "notice";
    if (view.part === "toolbar") stage.replaceChildren();
    else stage.replaceChildren(...(one ? [column(Number(view.version))] : [0, 1, 2, 3].map(column)));
  }

  for (const [key, id] of Object.entries(SETS)) {
    $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      view[key] = b.dataset[key];
      draw();
    });
  }

  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.from !== "adgecko-mock") return;
    const frame = [...document.querySelectorAll("iframe")].find((f) => f.contentWindow === e.source);
    if (!frame) return;
    if (m.type === "size" && view.part !== "notice") {
      frame.style.height = m.height + "px";
      const icon = frame.parentElement.querySelector(".icon");
      if (icon && m.icon) icon.dataset.icon = m.icon;
    }
    if (m.type === "open") {
      view.version = frame.title.slice(0, 1);
      view.part = m.surface;
      draw();
    }
    if (m.type === "theme" && m.theme !== "auto") {
      view.theme = m.theme;
      mark();
    }
  });
  draw();
})();
