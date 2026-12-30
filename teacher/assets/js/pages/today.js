/* EMS teacher - today page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/today";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken = getToken();

  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  async function post(action, extra) {
    const body = new URLSearchParams({ action, csrf_token: csrfToken, ...(extra || {}) });
    let res, data;
    try {
      res  = await fetch(AJAX_URL, { method: "POST", body, credentials: "same-origin" });
      data = await res.json();
    } catch (err) {
      return null;
    }
    if (data && data.csrf) {
      csrfToken = data.csrf;
      const tokenInput = $("csrfToken");
      if (tokenInput) tokenInput.value = data.csrf;
    }
    return data;
  }

  // ── Bangladesh Standard Time helpers (matches the topbar clock) ──
  function bstNow() {
    const now = new Date();
    const bstOffset = 6 * 60;
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utc + bstOffset * 60000);
  }
  function nowMinutes() { const b = bstNow(); return b.getHours() * 60 + b.getMinutes(); }
  function toMinutes(t) { if (!t) return null; const [h, m] = t.split(":").map(Number); return h * 60 + m; }

  function fmtTime(t) {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    const ampm = h >= 12 ? "PM" : "AM";
    const h12  = (h % 12) || 12;
    return String(h12).padStart(2,"0") + ":" + String(m).padStart(2,"0") + " " + ampm;
  }

  function fmtDuration(mins) {
    if (mins < 1) return "less than a minute";
    if (mins < 60) return mins + " min";
    const h = Math.floor(mins / 60), m = mins % 60;
    return h + " hr" + (m > 0 ? " " + m + " min" : "");
  }

  // ── State ──────────────────────────────────────────────────────────
  let periods       = [];
  let isFriday       = false;
  let hasLoadedOnce  = false;

  // ── Compute live status for every period against current BST time ──
  function withStatus() {
    const n = nowMinutes();
    return periods.map((p) => {
      const s = toMinutes(p.start_time), e = toMinutes(p.end_time);
      let status = "upcoming";
      if (s !== null && e !== null) {
        if (n > e) status = "done";
        else if (n >= s && n <= e) status = "current";
      }
      return Object.assign({}, p, { status: status, startMin: s, endMin: e });
    });
  }

  function buildAttendanceUrl(p) {
    const qs = new URLSearchParams({
      class_id: p.class_id, session_id: p.session_id,
      group_id: p.group_id !== null ? p.group_id : ""
    });
    return "attendance?" + qs.toString();
  }
  function buildMarksUrl(p) {
    const qs = new URLSearchParams({
      class_id: p.class_id, subject_id: p.subject_id,
      session_id: p.session_id, group_id: p.group_id !== null ? p.group_id : ""
    });
    return "marks?" + qs.toString();
  }

  const attendanceLabel = (p) => p.att_done ? '<i class="fas fa-circle-check"></i> Attendance taken' : '<i class="fas fa-calendar-check"></i> Attendance';

  // ── Render: "Now Teaching / Next Class / Done" banner ────────────
  function renderBanner(list) {
    const el = $("nowBanner");
    el.classList.remove("now-banner-skel", "nb-next", "nb-done", "nb-empty");

    if (isFriday) {
      el.className = "now-banner nb-empty";
      el.innerHTML =
        '<div class="nb-icon"><i class="fas fa-mug-hot"></i></div>' +
        '<div class="nb-text"><div class="nb-title">It\'s Friday — enjoy your day off!</div>' +
        '<div class="nb-sub">No classes are scheduled today.</div></div>';
      return;
    }
    if (!list.length) {
      el.className = "now-banner nb-empty";
      el.innerHTML =
        '<div class="nb-icon"><i class="fas fa-calendar-xmark"></i></div>' +
        '<div class="nb-text"><div class="nb-title">No classes scheduled for today.</div>' +
        '<div class="nb-sub">Check back once your school admin builds the routine.</div></div>';
      return;
    }

    const current = list.find((p) => p.status === "current");
    if (current) {
      const remain = fmtDuration(current.endMin - nowMinutes());
      el.className = "now-banner";
      el.innerHTML =
        '<div class="nb-icon"><i class="fas fa-chalkboard-user"></i></div>' +
        '<div class="nb-text">' +
          '<span class="nb-tag"><span class="nb-live-dot"></span>Teaching Now</span>' +
          '<div class="nb-title">' + escapeHtml(current.subject_name) + ' — ' + escapeHtml(current.class_label) + (current.group_name ? ' (' + escapeHtml(current.group_name) + ')' : '') + '</div>' +
          '<div class="nb-sub"><strong>' + remain + '</strong> left in this period</div>' +
        '</div>' +
        '<div class="nb-actions">' +
          '<a href="' + buildAttendanceUrl(current) + '" class="btn btn-sm">' + attendanceLabel(current) + '</a>' +
          '<a href="' + buildMarksUrl(current) + '" class="btn btn-sm"><i class="fas fa-pencil"></i> Marks</a>' +
        '</div>';
      return;
    }

    const next = list.find((p) => p.status === "upcoming");
    if (next) {
      const until = fmtDuration(next.startMin - nowMinutes());
      el.className = "now-banner nb-next";
      el.innerHTML =
        '<div class="nb-icon"><i class="fas fa-hourglass-half"></i></div>' +
        '<div class="nb-text">' +
          '<span class="nb-tag">Next Class</span>' +
          '<div class="nb-title">' + escapeHtml(next.subject_name) + ' — ' + escapeHtml(next.class_label) + (next.group_name ? ' (' + escapeHtml(next.group_name) + ')' : '') + '</div>' +
          '<div class="nb-sub">Starts at <strong>' + fmtTime(next.start_time) + '</strong> &middot; in ' + until + '</div>' +
        '</div>' +
        '<div class="nb-actions">' +
          '<a href="' + buildAttendanceUrl(next) + '" class="btn btn-sm">' + attendanceLabel(next) + '</a>' +
        '</div>';
      return;
    }

    // All periods are done
    el.className = "now-banner nb-done";
    el.innerHTML =
      '<div class="nb-icon"><i class="fas fa-circle-check"></i></div>' +
      '<div class="nb-text"><div class="nb-title">You\'re done for today!</div>' +
      '<div class="nb-sub">' + (list.length === 1 ? 'Your class is' : 'All ' + list.length + ' classes are') + ' finished.</div></div>';
  }

  // ── Render: summary strip ─────────────────────────────────────────
  function renderSummary(list) {
    const total     = list.length;
    const completed = list.filter((p) => p.status === "done").length;
    const remaining = total - completed;

    const items = $("summaryStrip").querySelectorAll(".ts-value");
    if (items[0]) { items[0].textContent = total;     items[0].classList.remove("skel-value"); }
    if (items[1]) { items[1].textContent = completed; items[1].classList.remove("skel-value"); }
    if (items[2]) { items[2].textContent = remaining; items[2].classList.remove("skel-value"); }
  }

  // ── Render: full period list ──────────────────────────────────────
  function renderPeriods(list) {
    const wrap = $("periodsBody");

    if (isFriday) {
      wrap.innerHTML = '<div class="empty-state"><i class="fas fa-mug-hot"></i><h3>Friday — No Classes</h3><p>Enjoy your day off. Classes resume Saturday.</p></div>';
      return;
    }
    if (!list.length) {
      wrap.innerHTML = '<div class="empty-state"><i class="fas fa-calendar-xmark"></i><h3>Nothing scheduled today</h3><p>Your school admin hasn\'t added any classes for today yet.</p></div>';
      return;
    }

    let html = '<div class="period-list">';
    list.forEach((p) => {
      const statusCls = p.status === "current" ? " pc-current" : (p.status === "done" ? " pc-done" : "");
      html += '<div class="period-card' + statusCls + '">';

      html += '<div class="pc-time">';
      html += '<div class="pc-time-start">' + escapeHtml(fmtTime(p.start_time)) + '</div>';
      html += '<div class="pc-time-end">' + escapeHtml(fmtTime(p.end_time)) + '</div>';
      html += '<div class="pc-period-no">Period ' + p.period_number + '</div>';
      html += '</div>';

      html += '<div class="pc-body">';
      html += '<div class="pc-subject">' + escapeHtml(p.subject_name || "—");
      if (p.status === "current") html += ' <span class="pc-now-pill"><i class="fas fa-circle"></i>Now</span>';
      if (p.status === "done")    html += ' <span class="pc-done-pill"><i class="fas fa-check"></i>Done</span>';
      html += '</div>';
      html += '<div class="pc-class"><i class="fas fa-users"></i> ' + escapeHtml(p.class_label || "") + (p.group_name ? ' (' + escapeHtml(p.group_name) + ')' : '') + (p.subject_code ? ' <span class="pc-code">&middot; Code ' + escapeHtml(p.subject_code) + '</span>' : '') + '</div>';
      html += '</div>';

      html += '<div class="pc-actions">';
      html += '<a href="' + buildAttendanceUrl(p) + '" class="btn btn-sm btn-outline">' + attendanceLabel(p) + '</a>';
      html += '<a href="' + buildMarksUrl(p) + '" class="btn btn-sm btn-primary"><i class="fas fa-pencil"></i> Marks</a>';
      html += '</div>';

      html += '</div>';
    });
    html += '</div>';
    wrap.innerHTML = html;
  }

  // ── Tick: recompute status + re-render (no server call) ──────────
  function tick(scrollToCurrent) {
    if (!hasLoadedOnce) return;
    const list = withStatus();
    renderBanner(list);
    renderSummary(list);
    renderPeriods(list);

    if (scrollToCurrent) {
      const currentCard = document.querySelector(".period-card.pc-current");
      if (currentCard) {
        setTimeout(() => currentCard.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
      }
    }
  }

  // ── Load from server ───────────────────────────────────────────────
  let isLoading = false;

  async function loadToday(first) {
    if (isLoading) return;
    isLoading = true;

    $("todayError").style.display = "none";

    const data = await post("fetch_today", {});

    isLoading = false;

    if (!data) {
      $("todayErrorText").textContent = "Could not reach the server. Please check your connection.";
      $("todayError").style.display = "flex";
      return;
    }
    if (!data.ok) {
      $("todayErrorText").textContent = data.msg || "Something went wrong while loading your schedule.";
      $("todayError").style.display = "flex";
      return;
    }

    $("noSessionAlert").style.display = data.no_session ? "flex" : "none";
    $("dateLabel").textContent = data.date_label || "";

    periods      = data.periods || [];
    isFriday     = !!data.is_friday;
    hasLoadedOnce = true;

    tick(first); // go to the current class only when the page opens
  }

  // ── Wire up buttons ────────────────────────────────────────────────
  const retryBtn = $("todayErrorRetry");
  if (retryBtn) retryBtn.addEventListener("click", () => loadToday(true));

  // ── Initial load ──────────────────────────────────────────────────
  loadToday(true);

  // ── Live tick every 20s (status/countdown only, no server call) ──
  setInterval(() => tick(false), 20000);

  // ── Full silent refetch every 5 min (picks up admin routine edits) ──
  setInterval(() => loadToday(false), 300000);

})();
