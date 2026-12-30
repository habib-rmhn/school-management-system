/* EMS teacher - dashboard page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/dashboard";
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

  function fmtTime(t) {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    const ampm = h >= 12 ? "PM" : "AM";
    const h12  = (h % 12) || 12;
    return String(h12).padStart(2,"0") + ":" + String(m).padStart(2,"0") + " " + ampm;
  }

  // ── Render: Stat cards ───────────────────────────────────────────
  function renderStats(stats) {
    const rate = stats.attendance_rate;
    const cards = {
      today_classes:   { value: stats.today_classes, foot: stats.today_classes > 0 ? "See the list" : "No classes today" },
      pending_marks:   { value: stats.pending_marks, foot: stats.pending_marks > 0 ? "Tap to enter marks" : "All marks are entered", cls: stats.pending_marks > 0 ? "warn" : "good" },
      my_students:     { value: stats.my_students, foot: "In all your classes" },
      attendance_rate: rate === null ? { value: "—", foot: "No attendance taken yet" }
        : { value: rate, suffix: "%", foot: rate >= 85 ? "Good" : rate >= 70 ? "Could be better" : "Too low", cls: rate >= 85 ? "good" : rate >= 70 ? "warn" : "bad" },
    };

    Object.keys(cards).forEach((key) => {
      const card = document.querySelector('[data-stat-card="' + key + '"]');
      if (!card) return;
      const valEl  = card.querySelector(".stat-value");
      const footEl = card.querySelector(".stat-foot-text");
      const cfg    = cards[key];
      valEl.innerHTML = escapeHtml(String(cfg.value)) + (cfg.suffix ? '<span style="font-size:16px;font-weight:700">' + cfg.suffix + '</span>' : "");
      valEl.classList.remove("skel-value");
      if (footEl) {
        footEl.textContent = cfg.foot;
        footEl.className = "stat-foot-text " + (cfg.cls || "");
      }
    });
  }

  // ── Render: Today's classes timeline ─────────────────────────────
  function renderToday(today, isFriday) {
    const wrap = $("todayBody");

    if (isFriday) {
      wrap.innerHTML = '<div class="today-empty-wrap"><i class="fas fa-mug-hot"></i><p>It\'s Friday — no classes today. Enjoy your day off!</p></div>';
      return;
    }
    if (!today || today.length === 0) {
      wrap.innerHTML = '<div class="today-empty-wrap"><i class="fas fa-calendar-xmark"></i><p>No classes have been scheduled for you today.</p></div>';
      return;
    }

    let html = '<div class="timeline">';
    today.forEach((cls, idx) => {
      const isLast = idx === today.length - 1;
      const statusCls = cls.status === "current" ? " tl-current" : (cls.status === "done" ? " tl-done" : "");
      html += '<div class="tl-item' + statusCls + '">';
      html += '<div class="tl-time"><div class="tl-time-start">' + escapeHtml(fmtTime(cls.start_time)) + '</div><div class="tl-time-end">' + escapeHtml(fmtTime(cls.end_time)) + '</div></div>';
      html += '<div class="tl-line"><span class="tl-dot"></span>' + (isLast ? '' : '<span class="tl-connector"></span>') + '</div>';
      html += '<div class="tl-body">';
      html += '<div class="tl-subject">' + escapeHtml(cls.subject_name || "—") + (cls.status === "current" ? ' <span class="now-badge"><i class="fas fa-circle"></i> Now</span>' : '') + '</div>';
      html += '<div class="tl-class"><i class="fas fa-users"></i> ' + escapeHtml(cls.class_label || "") + (cls.group_name ? ' (' + escapeHtml(cls.group_name) + ')' : '') + '</div>';
      html += '</div>';
      html += '<div class="tl-actions"><a href="attendance?class_id=' + cls.class_id + '&group_id=' + cls.group_id + '" class="btn btn-sm btn-outline">' +
              (cls.att_done ? '<i class="fas fa-circle-check" style="color:var(--green)"></i> Taken' : '<i class="fas fa-calendar-check"></i> Attendance') + '</a></div>';
      html += '</div>';
    });
    html += '</div>';
    wrap.innerHTML = html;
  }

  // ── Render: Pending marks list ────────────────────────────────────
  function renderPending(list, count) {
    const wrap = $("pendingBody");
    if (!list || list.length === 0) {
      wrap.innerHTML = '<div class="empty-state"><i class="fas fa-circle-check"></i><h3>All marks are entered</h3><p>New exams will show here when the admin adds them.</p></div>';
      return;
    }
    let html = "";
    list.forEach((p) => {
      html += '<div class="pm-item">';
      html += '<div class="pm-icon"><i class="fas fa-file-pen"></i></div>';
      html += '<div class="pm-body">';
      html += '<div class="pm-title">' + escapeHtml(p.subject_name) + ' — ' + escapeHtml(p.class_label) + '</div>';
      html += '<div class="pm-meta">' + escapeHtml(p.exam_name) + ' &middot; <strong>' + p.marked_count + ' of ' + p.total_students + '</strong> done' + (p.exam_date ? ' &middot; Exam ' + escapeHtml(p.exam_date) : '') + '</div>';
      html += '</div>';
      html += '<div class="pm-action"><a href="' + "marks?exam_subject_id=" + p.exam_subject_id + '" class="btn btn-sm btn-primary">Enter</a></div>';
      html += '</div>';
    });
    if (count > list.length) html += '<div class="pm-more"><a href="marks">' + (count - list.length) + ' more to enter</a></div>';
    wrap.innerHTML = html;
  }

  // ── Render: Recent activity feed ──────────────────────────────────
  const COLOR_MAP = {
    green:  ["var(--primary-light)", "var(--green-dark)"],
    amber:  ["var(--amber-bg)", "var(--amber)"],
    sky:    ["var(--sky-bg)", "var(--sky)"],
    red:    ["var(--red-bg)", "var(--red)"],
    gray:   ["var(--border-light)", "var(--text-muted)"],
  };

  function renderActivity(list) {
    const wrap = $("activityBody");
    if (!list || list.length === 0) {
      wrap.innerHTML = '<div class="empty-state"><i class="fas fa-inbox"></i><h3>No recent activity</h3><p>Your recent actions will show up here.</p></div>';
      return;
    }
    let html = '<div class="activity-feed">';
    list.forEach((a) => {
      const colors = COLOR_MAP[a.color] || COLOR_MAP.gray;
      html += '<div class="activity-item">';
      html += '<div class="ai-icon" style="background:' + colors[0] + ';color:' + colors[1] + '"><i class="fas ' + escapeHtml(a.icon) + '"></i></div>';
      html += '<div class="ai-body">';
      html += '<div class="ai-text">' + escapeHtml(a.text) + '</div>';
      html += '<div class="ai-time"><i class="fas fa-clock"></i> ' + escapeHtml(a.time_ago) + '</div>';
      html += '</div></div>';
    });
    html += '</div>';
    wrap.innerHTML = html;
  }

  // ── Master load function ──────────────────────────────────────────
  let isLoading = false;

  async function loadDashboard() {
    if (isLoading) return;
    isLoading = true;

    $("dashError").style.display = "none";

    const data = await post("fetch_dashboard", {});

    isLoading = false;

    if (!data) {
      $("dashErrorText").textContent = "Could not reach the server. Please check your connection.";
      $("dashError").style.display = "flex";
      return;
    }
    if (!data.ok) {
      $("dashErrorText").textContent = data.msg || "Something went wrong while loading your dashboard.";
      $("dashError").style.display = "flex";
      return;
    }

    $("noSessionAlert").style.display = data.no_session ? "flex" : "none";

    renderStats(data.stats);
    renderToday(data.today, data.is_friday);
    renderPending(data.pending_marks_list, data.stats.pending_marks);
    renderActivity(data.activity);
  }

  const retryBtn = $("dashErrorRetry");
  if (retryBtn) retryBtn.addEventListener("click", loadDashboard);

  // ── Initial load ──────────────────────────────────────────────────
  loadDashboard();

  // ── Silent auto-refresh every 3 minutes (keeps "Now" indicator accurate) ──
  setInterval(loadDashboard, 180000);

})();
