/* EMS - shared by all portals, loaded before the page scripts */
(function () {
  "use strict";

  /* Text for a toast or popup title: safe to insert, and already-escaped text stays as it is. */
  EMS.plain = (s) => String(s ?? "")
    .replace(/&(?!(?:[a-z]+|#\d+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /* A text as an argument inside onclick='...': quotes in names such as O'Neil stay harmless. */
  EMS.arg = (s) => JSON.stringify(String(s ?? "")).replace(/[&'<>]/g, (c) => "\\u00" + c.charCodeAt(0).toString(16));

  /* A date as 2026-01-31 on this computer's own clock. (toISOString() gives yesterday before 6 am in Bangladesh.) */
  EMS.ymd = (d) => { d = d || new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

  /* Page numbers under a long list. The bar shows only when the list is longer than one small page.

       const pager = EMS.pager({ after: "studentsList", key: "students", draw: render });
       pager.slice(rows).forEach(...)   // rows of the open page; also draws the bar
       pager.first()                    // after a filter changed
       pager.server(page, perPage, total)  // when the server sends one page at a time (draw = load again)

     after = the element the bar comes under, inside = the element the bar goes into. */
  EMS.pager = function (opt) {
    const sizes = opt.sizes || [25, 50, 100];
    const store = "ems_rows_" + opt.key;
    let saved = 0;
    try { saved = parseInt(localStorage.getItem(store)); } catch (e) { /* private window */ }
    const me = { page: 1, size: sizes.includes(saved) ? saved : sizes[0] };
    const bar = document.createElement("nav");
    bar.className = "ems-pager";
    bar.setAttribute("aria-label", "Pages");
    const near = document.getElementById(opt.after || opt.inside);
    if (opt.inside) near.replaceChildren(bar); else near.after(bar);

    const button = (page, label, cls, off, title) =>
      `<button type="button" class="${cls}" data-page="${page}"${off ? " disabled" : ""}${title ? ` aria-label="${title}" title="${title}"` : ""}>${label}</button>`;

    function show(total) {
      if (total <= sizes[0]) { bar.innerHTML = ""; return; }
      const last = Math.max(1, Math.ceil(total / me.size)), from = (me.page - 1) * me.size + 1;
      const nums = [...new Set([1, me.page - 1, me.page, me.page + 1, last])].filter((n) => n >= 1 && n <= last);
      let mid = "", before = 0;
      nums.forEach((n) => {
        if (n - before > 1) mid += '<span class="gap">…</span>';
        mid += button(n, n, "num" + (n === me.page ? " on" : ""), false, "Page " + n);
        before = n;
      });
      bar.innerHTML =
        `<div class="ems-pager-info"><span>Showing <strong>${from}–${Math.min(total, me.page * me.size)}</strong> of <strong>${total}</strong></span>` +
        `<label>Rows <select>${sizes.map((s) => `<option${s === me.size ? " selected" : ""}>${s}</option>`).join("")}</select></label></div>` +
        `<div class="ems-pager-btns">` +
        button(me.page - 1, '<i class="fas fa-angle-left"></i> Back', "", me.page <= 1, "Page before") + mid +
        `<span class="of">Page <strong>${me.page}</strong> of ${last}</span>` +
        button(me.page + 1, 'Next <i class="fas fa-angle-right"></i>', "", me.page >= last, "Next page") + `</div>`;
    }
    function redraw() {
      opt.draw();
      const top = document.getElementById(opt.top || opt.after || opt.inside);
      if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: "start" });
    }
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-page]");
      if (b && !b.disabled && +b.dataset.page !== me.page) { me.page = +b.dataset.page; redraw(); }
    });
    bar.addEventListener("change", (e) => {
      me.page = Math.floor((me.page - 1) * me.size / +e.target.value) + 1; // keep the same rows in view
      me.size = +e.target.value;
      try { localStorage.setItem(store, me.size); } catch (x) { /* private window */ }
      redraw();
    });

    me.first = () => { me.page = 1; };
    me.slice = (rows) => {
      me.page = Math.min(me.page, Math.max(1, Math.ceil(rows.length / me.size)));
      show(rows.length);
      return rows.length <= sizes[0] ? rows : rows.slice((me.page - 1) * me.size, me.page * me.size);
    };
    me.server = (page, size, total) => { me.page = page; me.size = size; show(total); };
    me.clear = () => { bar.innerHTML = ""; };
    return me;
  };

  /* Copy text. The new clipboard way works only on https, the old way also on plain http. */
  EMS.copy = async function (text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* try the old way */ }
    const box = document.createElement("textarea");
    box.value = text; box.style.cssText = "position:fixed;left:-999px;top:0";
    document.body.appendChild(box); box.select();
    let done = false;
    try { done = document.execCommand("copy"); } catch (e) { /* not allowed */ }
    box.remove();
    return done;
  };

  /* Pages set EMS.unsaved = true while typed work is not saved. mayLeave() asks before it is lost. */
  EMS.unsaved = false;
  EMS.mayLeave = () => !EMS.unsaved || confirm("Your changes are not saved yet. Leave without saving?");
  window.addEventListener("beforeunload", (e) => { if (EMS.unsaved) e.preventDefault(); });

  /* Shows an error message with a "Try again" button inside an alert box. */
  EMS.failed = (box, msg, again) => {
    box.innerHTML = '<i class="fas fa-circle-exclamation"></i><span style="flex:1">' + EMS.plain(msg) +
      '</span><button type="button" class="btn btn-sm btn-outline"><i class="fas fa-rotate"></i> Try again</button>';
    box.querySelector("button").addEventListener("click", again);
  };

  /* Every page talks to the server through /ajax/. When the internet drops, the login ends or
     the server fails, answer like a normal "not ok" reply, so pages show a message instead of
     getting stuck on "Saving...". */
  const realFetch = window.fetch.bind(window);
  const answer = (msg) => new Response(JSON.stringify({ ok: false, msg: msg }), { headers: { "Content-Type": "application/json" } });
  window.fetch = async function (url, opts) {
    if (!String(url && url.url ? url.url : url).includes("/ajax/")) return realFetch(url, opts);
    let res;
    try { res = await realFetch(url, opts); }
    catch (e) {
      if (e && e.name === "AbortError") throw e;
      return answer("No connection. Please check your internet and try again.");
    }
    if ((res.headers.get("Content-Type") || "").includes("json")) return res;
    return answer(res.redirected || res.status === 401
      ? "Your login has ended. Please refresh the page and log in again."
      : "The server had a problem. Please try again.");
  };
})();

/* Short mark of a class for the round badges: "7", or "KG" for the classes before Class 1. */
EMS.classMark = (num, label) => parseInt(num) > 0 ? String(parseInt(num)) : EMS.plain(String(label || '').slice(0, 2));
