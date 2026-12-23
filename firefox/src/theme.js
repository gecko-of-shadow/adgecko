// The look that was picked in Adgecko's settings, on a page of the Firefox build
// (access.html, scripts.html, scripts-settings.html). The popup and the settings
// page have their own lines for this. Runs before the page's own script; without
// an answer the page keeps the Automatic look.
(() => {
  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  const root = document.documentElement;
  const show = (theme) => {
    if (theme === "purple" || theme === "contrast") root.setAttribute("data-theme", theme);
    else root.removeAttribute("data-theme");
  };
  if (!api || !api.storage) return;
  Promise.resolve(api.storage.local.get("uiTheme")).then((s) => show(s && s.uiTheme), () => {});
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.uiTheme) show(changes.uiTheme.newValue);
  });
})();
