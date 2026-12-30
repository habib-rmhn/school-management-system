/* EMS student - attendance page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/student/ajax/attendance";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken = getToken();

  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  const MONTH_NAMES = ["January","February","March","April","May","June",
                        "July","August","September","October","November","December"];

  const todayStr = EMS.ymd();

  let enrollmentsCache = [];
  let currentEnrollmentId = null;
  let viewYear, viewMonth;             // 1-12
  let firstMonth = "", lastMonth = "";  // "2026-01": the arrows stop here
  let latestMonth = "";                 // the last month with attendance
  let loadId = 0;                       // only the newest answer may fill the page

  async function post(action, extra) {
    const body = new URLSearchParams({ action, csrf_token: csrfToken, ...extra });
    const res  = await fetch(AJAX_URL, { method: "POST", body, credentials: "same-origin" });
    const data = await res.json().catch(() => null);
    if (data && data.csrf) {
      csrfToken = data.csrf;
      const tokenInput = document.getElementById("csrfToken");
      if (tokenInput) tokenInput.value = data.csrf;
    }
    return data;
  }

  function showOnly(id) {
    ["atLoading","atError","atNoEnrollment","atContent"].forEach(elId => {
      const el = $(elId);
      if (el) el.style.display = (elId === id) ? "" : "none";
    });
  }

  function showError(msg, again) {
    EMS.failed($("atError"), msg, again);
    showOnly("atError");
  }

  // ── Step 1: load this student's enrollment history for the picker ──
  async function loadSessions() {
    showOnly("atLoading");
    const data = await post("fetch_sessions", {});
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong.", loadSessions); return; }

    enrollmentsCache = data.enrollments || [];
    if (enrollmentsCache.length === 0) { showOnly("atNoEnrollment"); return; }

    const wrap   = $("atSessionWrap");
    const select = $("atSessionSelect");
    select.innerHTML = "";

    enrollmentsCache.forEach((e) => {
      const opt = document.createElement("option");
      opt.value = e.enrollment_id;
      let label = e.class_label + " · " + e.session_year;
      if (e.group_name) label += " (" + e.group_name + ")";
      if (e.status === "active") label += " — Current";
      opt.textContent = label;
      select.appendChild(opt);
    });

    if (enrollmentsCache.length > 1) {
      wrap.style.display = "flex";
    }

    select.onchange = () => openClass(select.value);

    const activeOne = enrollmentsCache.find(e => e.status === "active");
    const defaultEnrollment = activeOne || enrollmentsCache[0];
    select.value = defaultEnrollment.enrollment_id;
    openClass(select.value);
  }

  /* Opens the last month with attendance of a class. */
  function openClass(id) {
    currentEnrollmentId = id;
    const e = enrollmentsCache.find((x) => String(x.enrollment_id) === String(id));
    const thisMonth = todayStr.slice(0, 7);
    latestMonth = e.last_date ? e.last_date.slice(0, 7) : thisMonth;
    firstMonth  = e.first_date ? e.first_date.slice(0, 7) : latestMonth;
    lastMonth   = e.status === "active" && latestMonth < thisMonth ? thisMonth : latestMonth;
    openMonth(latestMonth);
  }

  function openMonth(ym) {
    [viewYear, viewMonth] = ym.split("-").map(Number);
    hideDetail();
    updateArrows();
    loadMonth();
  }

  const shownMonth = () => viewYear + "-" + String(viewMonth).padStart(2, "0");
  function updateArrows() {
    $("atPrevMonth").disabled = shownMonth() <= firstMonth;
    $("atNextMonth").disabled = shownMonth() >= lastMonth;
    $("atTodayBtn").disabled  = shownMonth() === latestMonth;
  }

  // ── Step 2: load one month's attendance + summary ──────────────────
  async function loadMonth() {
    const id = ++loadId, content = $("atContent");
    if (content.style.display === "none") showOnly("atLoading"); // later months: keep the page still
    content.style.opacity = ".5";
    const data = await post("fetch_month", {
      enrollment_id: currentEnrollmentId,
      year: viewYear,
      month: viewMonth,
    });
    if (id !== loadId) return;
    content.style.opacity = "";
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong.", loadMonth); return; }

    $("atSubLabel").textContent =
      data.class_label + " · Session " + data.session_year + (data.group_name ? " · " + data.group_name : "");
    $("atClassBadgeText").textContent = data.class_label + " " + data.session_year + " Calendar";

    renderSummary(data.month_summary, data.overall_summary);
    renderCalendar(data.days || {});

    showOnly("atContent");
  }

  // ── Summary cards ────────────────────────────────────────────────
  function renderSummary(monthSum, overallSum) {
    $("atMonthLabel").textContent = MONTH_NAMES[viewMonth - 1] + " attendance";
    $("atMonthPct").textContent = monthSum.pct !== null ? monthSum.pct + "%" : "—";
    $("atMonthPresent").textContent = monthSum.present;
    $("atMonthAbsent").textContent = monthSum.absent;
    $("atOverallPct").textContent = overallSum.pct !== null ? overallSum.pct + "%" : "—";

    // Colour the month % card based on how the student is doing
    const card = $("atMonthStatCard");
    const icon = card.querySelector(".stat-icon");
    icon.className = "stat-icon " + (
      monthSum.pct === null ? "si-blue" :
      monthSum.pct >= 90 ? "si-green" :
      monthSum.pct >= 75 ? "si-amber" : "si-red"
    );
  }

  // ── Calendar rendering ────────────────────────────────────────────
  // Bangladesh week starts Saturday. JS Date.getDay(): 0=Sun...6=Sat.
  // We need column index 0=Sat, 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu, 6=Fri.
  function jsDowToColumn(jsDow) {
    return (jsDow + 1) % 7; // Sun(0)->1, Mon(1)->2, ... Sat(6)->0
  }

  function renderCalendar(daysMap) {
    $("atMonthYearLabel").textContent = MONTH_NAMES[viewMonth - 1] + " " + viewYear;

    const grid = $("atCalGrid");
    grid.innerHTML = "";

    const firstOfMonth = new Date(viewYear, viewMonth - 1, 1);
    const daysInMonth   = new Date(viewYear, viewMonth, 0).getDate();
    const leadingBlanks = jsDowToColumn(firstOfMonth.getDay());

    for (let i = 0; i < leadingBlanks; i++) {
      const blank = document.createElement("div");
      blank.className = "at-day-cell is-blank";
      grid.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(viewYear, viewMonth - 1, day);
      const dateStr = viewYear + "-" + String(viewMonth).padStart(2,"0") + "-" + String(day).padStart(2,"0");
      const col     = jsDowToColumn(dateObj.getDay());
      const isFriday = col === 6;
      const isToday   = dateStr === todayStr;
      const isFuture  = dateStr > todayStr;
      const status    = daysMap[dateStr]; // 'present' | 'absent' | 'late' | undefined

      const cell = document.createElement(status ? "button" : "div");
      let cls = "at-day-cell";
      let iconHtml = "";

      if (status === "present") { cls += " has-present"; iconHtml = '<i class="fas fa-check at-day-icon"></i>'; }
      else if (status === "absent") { cls += " has-absent"; iconHtml = '<i class="fas fa-xmark at-day-icon"></i>'; }
      else if (status === "late") { cls += " has-late"; iconHtml = '<i class="fas fa-clock at-day-icon"></i>'; }
      else if (isFriday) { cls += " is-friday"; }
      else if (isFuture) { cls += " is-future"; }

      if (isToday) cls += " is-today";
      if (status) cls += " is-clickable";

      cell.className = cls;
      cell.innerHTML = '<span class="at-day-num">' + day + '</span>' + iconHtml;

      if (status) {
        cell.addEventListener("click", () => showDetail(dateStr, status));
        cell.type = "button";
        cell.setAttribute("aria-label", dateStr + ": " + status);
      }

      grid.appendChild(cell);
    }
  }

  // ── Detail panel — tap a day to see a friendly readout ───────────
  function showDetail(dateStr, status) {
    const card = $("atDetailCard");
    const body = $("atDetailBody");

    const dateObj = new Date(dateStr + "T00:00:00");
    const niceDate = dateObj.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

    const cfg = {
      present: { icon: "fa-check",  bg: "si-green", color: "var(--green)",  label: "You were present" },
      absent:  { icon: "fa-xmark",  bg: "si-red",   color: "var(--red)",    label: "You were absent" },
      late:    { icon: "fa-clock",  bg: "si-amber", color: "var(--amber)",  label: "You came late" },
    }[status] || { icon: "fa-question", bg: "si-blue", color: "var(--primary)", label: "No record" };

    body.innerHTML =
      '<div class="at-detail-row">' +
        '<div class="at-detail-icon ' + cfg.bg + '"><i class="fas ' + cfg.icon + '"></i></div>' +
        '<div class="at-detail-text">' +
          '<div class="at-detail-date">' + escapeHtml(niceDate) + '</div>' +
          '<div class="at-detail-status" style="color:' + cfg.color + '">' + cfg.label + '</div>' +
        '</div>' +
        '<button type="button" class="at-detail-close" id="atDetailCloseBtn" aria-label="Close"><i class="fas fa-xmark"></i></button>' +
      '</div>';

    card.style.display = "";
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });

    document.getElementById("atDetailCloseBtn").addEventListener("click", hideDetail);
  }

  function hideDetail() {
    const card = $("atDetailCard");
    if (card) card.style.display = "none";
  }

  // ── Month navigation ──────────────────────────────────────────────
  function goMonth(step) {
    const d = new Date(viewYear, viewMonth - 1 + step, 1);
    openMonth(EMS.ymd(d).slice(0, 7));
  }
  $("atPrevMonth").addEventListener("click", () => goMonth(-1));
  $("atNextMonth").addEventListener("click", () => goMonth(1));
  $("atTodayBtn").addEventListener("click", () => openMonth(latestMonth));

  loadSessions();
})();
