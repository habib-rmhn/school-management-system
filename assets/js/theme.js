/* EMS - light / dark theme, used by all portals and the login page.
   Loaded in <head> before the styles, so a page never flashes in the wrong colours.

   Order: 1. the user's saved choice (from the database, printed on <html data-theme>)
          2. the choice made on the login page of this device
          3. the setting of the device */
(function () {
  "use strict";
  const root = document.documentElement;
  const KEY = "ems_login_theme";
  const device = window.matchMedia("(prefers-color-scheme: dark)");
  const valid = (t) => t === "dark" || t === "light";

  let chosen = root.dataset.theme;
  if (!valid(chosen)) {
    try { chosen = localStorage.getItem(KEY); } catch (e) { /* private window */ }
  }

  function show() {
    const theme = valid(chosen) ? chosen : (device.matches ? "dark" : "light");
    const changed = root.dataset.theme !== theme;
    root.dataset.theme = theme;
    const label = theme === "dark" ? "Use light theme" : "Use dark theme";
    document.querySelectorAll("[data-theme-toggle]").forEach((b) => {
      b.title = label;
      b.setAttribute("aria-label", label);
      b.querySelector("i").className = "fas " + (theme === "dark" ? "fa-sun" : "fa-moon");
    });
    if (changed) document.dispatchEvent(new Event("ems:theme"));
  }

  let sending = Promise.resolve();
  function save(theme) {
    if (!window.EMS || !EMS.csrf) { // login page: remembered on this device only
      try { localStorage.setItem(KEY, theme); } catch (e) { /* private window */ }
      return;
    }
    // One after the other, so the last click is the one that stays saved.
    sending = sending.then(async () => {
      let msg = "Please check your internet and try again.";
      try {
        const body = new URLSearchParams({ csrf_token: EMS.csrf, theme: theme });
        const res = await (await fetch(EMS.base + "/ajax/theme", { method: "POST", body: body, keepalive: true })).json();
        if (res.ok) return;
        msg = res.msg || msg;
      } catch (e) { /* message below */ }
      if (window.showToast) showToast("warning", "Theme not saved", msg);
    });
  }

  show();
  document.addEventListener("DOMContentLoaded", show);
  if (device.addEventListener) device.addEventListener("change", show);
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-theme-toggle]")) return;
    chosen = root.dataset.theme === "dark" ? "light" : "dark";
    show();
    save(chosen);
  });
})();
