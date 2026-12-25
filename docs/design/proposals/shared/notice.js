// Close, and "show it again" for the mockup only.
(function () {
  const notice = document.querySelector(".notice");
  document.querySelector(".fake").addEventListener("click", () => { notice.hidden = false; });
  for (const b of notice.querySelectorAll("[data-close]")) b.addEventListener("click", () => { notice.hidden = true; });
})();
