// Small parts that the three settings pages share: the look, the main switch,
// the list of sites (every change can be undone) and "Check now".
(function () {
  const root = document.documentElement;

  for (const input of document.querySelectorAll("[name=look]")) {
    if (input.value === (root.dataset.theme || "auto")) input.checked = true;
    input.addEventListener("change", () => {
      Mock.theme(input.value);
      Mock.tell({ type: "theme", theme: input.value });
      Mock.refresh();
    });
  }

  const master = document.getElementById("master");
  master.addEventListener("change", () => {
    document.body.dataset.lit = master.checked ? "on" : "off";
    for (const part of document.querySelectorAll("[data-needs-on]")) part.disabled = !master.checked;
    const line = document.getElementById("master-text");
    if (line) line.textContent = master.checked ? "" : line.dataset.off;
    Mock.refresh();
  });

  const list = document.getElementById("sites");
  list.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-done]");
    if (!button) return;
    // The row stays, says what happened and offers the way back.
    const what = button.closest("li").querySelector(".what");
    const label = button.querySelector(".do");
    [label.textContent, button.dataset.other] = [button.dataset.other || "Undo", label.textContent];
    [what.textContent, button.dataset.done] = [button.dataset.done, what.textContent];
  });

  document.getElementById("add").addEventListener("submit", (e) => {
    e.preventDefault();
    const field = document.getElementById("add-site");
    const host = field.value.trim().replace(/^\w+:\/\//, "").replace(/\/.*$/, "").toLowerCase();
    const said = document.getElementById("add-said");
    if (!/^[\w-]+(\.[\w-]+)+$/.test(host)) {
      said.textContent = "Type a site name, for example news.example";
      return;
    }
    const row = list.querySelector("li:last-child").cloneNode(true);
    row.querySelector(".name").textContent = host;
    row.querySelector(".sr").textContent = " " + host;
    list.append(row);
    field.value = "";
    said.textContent = host + " added";
    Mock.refresh();
  });

  const check = document.getElementById("check");
  if (check) check.addEventListener("click", () => { document.getElementById("lists").textContent = "Up to date, checked just now"; });
  Mock.refresh();
})();
