/* EMS student - routine page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/student/ajax/routine";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken  = getToken();
  let dayNames   = [
    { num: 0, short: "Sat", long: "Saturday" },
    { num: 1, short: "Sun", long: "Sunday"   },
    { num: 2, short: "Mon", long: "Monday"   },
    { num: 3, short: "Tue", long: "Tuesday"  },
    { num: 4, short: "Wed", long: "Wednesday"},
    { num: 5, short: "Thu", long: "Thursday" },
  ];

  // Bangladesh week: Sat=0 ... Thu=5, Friday is the weekend (no class)
  const jsDow     = new Date().getDay();          // JS: 0=Sun...6=Sat
  const bdToday   = (jsDow + 1) % 7;
  const isFriday  = jsDow === 5;

  let currentSlots       = [];
  let currentPeriodTimes = [];
  let selectedDay        = isFriday ? 0 : bdToday;
  let enrollmentsCache    = [];
  let loadId              = 0; // only the newest choice may fill the page

  const $  = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  function fmtTime(t) {
    if (!t) return "";
    const [h, m] = t.split(":").map(Number);
    const ampm = h >= 12 ? "PM" : "AM";
    const h12  = (h % 12) || 12;
    return String(h12).padStart(2,"0") + ":" + String(m).padStart(2,"0") + " " + ampm;
  }

  function nowWithinPeriod(start, end) {
    if (!start || !end) return false;
    const now = new Date();
    const cur = now.getHours()*60 + now.getMinutes();
    const [sh, sm] = start.split(":").map(Number);
    const [eh, em] = end.split(":").map(Number);
    return cur >= (sh*60+sm) && cur <= (eh*60+em);
  }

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
    ["rtLoading","rtError","rtNoEnrollment","rtEmpty","rtContent"].forEach(elId => {
      const el = $(elId);
      if (el) el.style.display = (elId === id) ? "" : "none";
    });
  }

  // ── Step 1: load this student's enrollment history for the picker ──
  async function loadSessions() {
    showOnly("rtLoading");
    const data = await post("fetch_sessions", {});
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong.", loadSessions); return; }

    enrollmentsCache = data.enrollments || [];
    if (enrollmentsCache.length === 0) { showOnly("rtNoEnrollment"); return; }

    const wrap   = $("rtSessionWrap");
    const select = $("rtSessionSelect");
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

    select.onchange = () => loadRoutine(select.value);

    // Default to the active enrollment, else the most recent one
    const activeOne = enrollmentsCache.find(e => e.status === "active");
    const defaultId  = activeOne ? activeOne.enrollment_id : enrollmentsCache[0].enrollment_id;
    select.value = defaultId;
    loadRoutine(defaultId);
  }

  function showError(msg, again) {
    EMS.failed($("rtError"), msg, again);
    showOnly("rtError");
  }

  // ── Step 2: load the actual weekly routine for one enrollment ──────
  async function loadRoutine(enrollmentId) {
    const id = ++loadId;
    showOnly("rtLoading");
    const data = await post("fetch_routine", { enrollment_id: enrollmentId });
    if (id !== loadId) return;
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong.", () => loadRoutine(enrollmentId)); return; }

    currentSlots       = data.slots || [];
    currentPeriodTimes = data.period_times || [];

    $("rtSubLabel").textContent =
      data.class_label + " · Session " + data.session_year + (data.group_name ? " · " + data.group_name : "");
    $("rtClassBadge").textContent = data.class_label + " " + data.session_year;

    if (currentPeriodTimes.length === 0) {
      showOnly("rtEmpty");
      return;
    }

    showOnly("rtContent");
    // An old class has no "today": the banner is only for the class of now.
    const active = enrollmentsCache.find(e => String(e.enrollment_id) === String(enrollmentId))?.status === "active";
    $("rtTodayBanner").style.display = active ? "" : "none";
    renderTodayBanner();
    renderDayTabs();
    renderDayCards(selectedDay);
    renderWeekGrid();
  }

  // ── Today banner ─────────────────────────────────────────────────
  function renderTodayBanner() {
    const el = $("rtTodayBanner");
    if (isFriday) {
      el.innerHTML =
        '<div class="rtb-icon"><i class="fas fa-mug-hot"></i></div>' +
        '<div class="rtb-text">It\'s <strong>Friday</strong> — enjoy your day off! No classes today.</div>';
      return;
    }
    const todaySlots = currentSlots.filter(s => Number(s.day_of_week) === bdToday);
    const dayLong = dayNames.find(d => d.num === bdToday)?.long || "Today";
    el.innerHTML =
      '<div class="rtb-icon"><i class="fas fa-sun"></i></div>' +
      '<div class="rtb-text">Today is <strong>' + dayLong + '</strong> — you have ' +
      '<strong>' + todaySlots.length + ' class' + (todaySlots.length === 1 ? "" : "es") + '</strong> scheduled.</div>';
  }

  // ── Day tabs (mobile) ───────────────────────────────────────────
  function renderDayTabs() {
    const el = $("rtDayTabs");
    el.innerHTML = "";
    dayNames.forEach(d => {
      const count = currentSlots.filter(s => Number(s.day_of_week) === d.num).length;
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "rt-day-tab" +
        (d.num === selectedDay ? " active" : "") +
        (d.num === bdToday && !isFriday ? " is-today" : "");
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", d.num === selectedDay);
      tab.innerHTML =
        '<div class="dt-name">' + d.short + '</div>' +
        '<div class="dt-count">' + count + ' class' + (count === 1 ? "" : "es") + '</div>';
      tab.addEventListener("click", () => {
        selectedDay = d.num;
        renderDayTabs();
        renderDayCards(selectedDay);
      });
      el.appendChild(tab);
    });
  }

  // ── Day cards (mobile) ──────────────────────────────────────────
  function renderDayCards(dayNum) {
    const el = $("rtDayCards");
    const daySlots = currentSlots
      .filter(s => Number(s.day_of_week) === dayNum)
      .sort((a,b) => a.period_number - b.period_number);

    if (daySlots.length === 0) {
      el.innerHTML =
        '<div class="rt-empty-day"><i class="fas fa-mug-hot"></i><p>No classes on this day.</p></div>';
      return;
    }

    el.innerHTML = daySlots.map(s => {
      const isNow   = (dayNum === bdToday && !isFriday) && nowWithinPeriod(s.start_time, s.end_time);
      const hasSub  = !!s.subject_name;
      const subject = hasSub ? escapeHtml(s.subject_name) : "Free Period";
      const teacher = s.teacher_name ? escapeHtml(s.teacher_name) : "";
      return (
        '<div class="rt-period-card' + (isNow ? " is-now" : "") + '">' +
          '<div class="rtp-period"><span class="pn">' + s.period_number + '</span><span class="pl">Period</span></div>' +
          '<div class="rtp-body">' +
            '<div class="rtp-subject' + (hasSub ? "" : " is-free") + '">' + subject + '</div>' +
            (teacher ? '<div class="rtp-teacher"><i class="fas fa-chalkboard-teacher"></i>' + teacher + '</div>' : "") +
          '</div>' +
          '<div class="rtp-time">' + fmtTime(s.start_time) + '<br>' + fmtTime(s.end_time) +
            (isNow ? '<br><span class="now-pill">Now</span>' : "") +
          '</div>' +
        '</div>'
      );
    }).join("");
  }

  // ── Full weekly grid (desktop) ───────────────────────────────────
  function renderWeekGrid() {
    const headRow = $("rtGridHead");
    headRow.innerHTML = "<th>Period</th>" + dayNames.map(d =>
      '<th class="' + (d.num === bdToday && !isFriday ? "rt-today-col" : "") + '">' + d.short + '</th>'
    ).join("");

    const body = $("rtGridBody");
    body.innerHTML = currentPeriodTimes.map(pt => {
      let row = '<tr><td class="rtg-period-cell">P' + pt.period_number +
                '<span class="rtg-period-time">' + fmtTime(pt.start_time) + ' - ' + fmtTime(pt.end_time) + '</span></td>';
      dayNames.forEach(d => {
        const slots = currentSlots.filter(s =>
          Number(s.day_of_week) === d.num && Number(s.period_number) === pt.period_number && s.subject_name
        );
        row += '<td class="' + (d.num === bdToday && !isFriday ? "rt-today-col" : "") + '">' + (slots.map(slot =>
          '<div class="rtg-cell">' +
            '<div class="rtg-subject">' + escapeHtml(slot.subject_name) + '</div>' +
            (slot.teacher_name ? '<div class="rtg-teacher">' + escapeHtml(slot.teacher_name) + '</div>' : "") +
          '</div>').join("") || '<div class="rtg-cell rtg-empty"><div class="rtg-subject">—</div></div>') + '</td>';
      });
      row += "</tr>";
      return row;
    }).join("");
  }

  loadSessions();
})();
