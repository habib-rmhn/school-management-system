/* EMS - setup page of a new school */
(function () {
  "use strict";
  const form = document.getElementById("setupForm");
  const msg = document.getElementById("setupMsg");
  const btn = document.getElementById("setupBtn");
  const f = form.elements;

  /* Groups are only asked when a class of this school can have them. */
  function showGroups() {
    const last = parseInt(f.class_last.value);
    document.getElementById("groupPart").hidden = last < 9;
    document.getElementById("groupFields").hidden = !f.has_groups.checked;
  }
  form.addEventListener("change", showGroups);
  showGroups();

  /* The pages of the EMS have addresses without .php. Test that this server can do it. */
  fetch("install?clean").then((r) => r.text()).then((t) => t.trim() === "ok", () => false).then((ok) => {
    const li = document.getElementById("cleanCheck");
    li.className = ok ? "yes" : "no";
    li.querySelector("small").hidden = ok;
    if (!ok) { btn.disabled = true; btn.textContent = "First repair the red points above"; }
  });

  function fail(text, field) {
    msg.textContent = text;
    msg.hidden = false;
    const box = field && f[field];
    if (box) { box.classList.add("bad"); box.focus(); }
    (box || msg).scrollIntoView({ block: "center" });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.hidden = true;
    form.querySelectorAll(".bad").forEach((x) => x.classList.remove("bad"));
    const body = new FormData(form);
    if (document.getElementById("groupPart").hidden) body.delete("has_groups");
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Please wait, this can take a minute…";
    let res;
    try {
      res = await (await fetch("install.php", { method: "POST", body: body })).json();
    } catch (err) {
      res = { ok: false, msg: "The server did not answer. Refresh this page to see if the setup is finished." };
    }
    btn.disabled = false;
    btn.textContent = label;
    if (!res.ok) { fail(res.msg, res.field); return; }
    form.hidden = true;
    document.querySelector(".ins-card").hidden = true;
    document.getElementById("setupDone").hidden = false;
    scrollTo(0, 0);
  });
})();
