// The script of fx/access.html: the toolbar button's panel while Firefox does
// not let the add-on see the requests of websites. One button asks Firefox for
// the "all websites" permission. firefox/src/platform.js shows this panel and
// puts the normal one back when the permission is there.
//
// UNVERIFIED in Firefox: that the question appears for a click in this panel.
(() => {
  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  const ALL_SITES = { origins: ["<all_urls>"] };
  const $ = (id) => document.getElementById(id);
  const allow = document.getElementById("allow");
  if (!api || !api.permissions || !allow) return;

  // The background page looks again and puts the normal panel back.
  const tellBackground = () => {
    try {
      const p = api.runtime.sendMessage({ source: "adgecko-fx", type: "access" });
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch { /* the background page hears of the change from Firefox too */ }
  };
  const show = (ok) => {
    $("brand-icon").dataset.lit = ok ? "on" : "off";
    $("status-mark").dataset.mark = ok ? "ok" : "stop";
    if (ok) $("state").textContent = "Adgecko works again";
    $("note").textContent = ok ? "" : 'Firefox did not allow it. You can switch it on yourself: open Add-ons and themes, choose Adgecko, then Permissions, and turn on "Access your data for all websites".';
    allow.hidden = ok;
    if (ok) tellBackground();
  };

  allow.addEventListener("click", () => {
    // In the click itself: Firefox asks the user only for a user action.
    let asked;
    try { asked = api.permissions.request(ALL_SITES); } catch { asked = Promise.resolve(false); }
    Promise.resolve(asked).then((ok) => show(ok === true), () => show(false));
  });

  // Switched on elsewhere (the Add-ons page) while the warning was still set.
  Promise.resolve(api.permissions.contains(ALL_SITES)).then((ok) => { if (ok === true) show(true); }, () => {});
})();
