// Direction 3: each fold says what is inside, so nothing needs opening to be
// checked. The box under the list finds a site as you type.
(function () {
  const field = document.getElementById("add-site");
  const list = document.getElementById("sites");

  function count() {
    document.getElementById("count").textContent = list.children.length;
  }

  field.addEventListener("input", () => {
    const part = field.value.trim().toLowerCase();
    for (const row of list.children) row.hidden = !!part && !row.querySelector(".name").textContent.includes(part);
    Mock.refresh();
  });
  document.getElementById("add").addEventListener("submit", () => {
    for (const row of list.children) row.hidden = false;
    count();
  });
  list.addEventListener("click", (e) => {
    const button = e.target.closest("button[data-done]");
    if (button) button.closest("li").querySelector("select").hidden = button.querySelector(".do").textContent === "Undo";
  });

  for (const group of document.querySelectorAll(".group")) {
    const now = group.querySelector("[data-count]");
    if (!now) continue;
    const boxes = [...group.querySelectorAll("input[type=checkbox]")];
    group.addEventListener("change", () => {
      const off = boxes.filter((b) => !b.checked).length;
      now.textContent = off ? off + " off" : "All on";
    });
  }

  const look = document.getElementById("look-now");
  const names = { auto: "Automatic", purple: "Purple", contrast: "High contrast" };
  const picked = document.querySelector("[name=look]:checked");
  if (picked) look.textContent = names[picked.value];
  for (const input of document.querySelectorAll("[name=look]")) input.addEventListener("change", () => { look.textContent = names[input.value]; });
})();
