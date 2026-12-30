/* EMS teacher - routine page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/routine";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken = getToken();

  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  const dayNames = [
    { num: 0, short: "Sat", long: "Saturday"  },
    { num: 1, short: "Sun", long: "Sunday"    },
    { num: 2, short: "Mon", long: "Monday"    },
    { num: 3, short: "Tue", long: "Tuesday"   },
    { num: 4, short: "Wed", long: "Wednesday" },
    { num: 5, short: "Thu", long: "Thursday"  },
  ];

  // Bangladesh week: Sat=0 ... Thu=5, Friday is the weekend (no class)
  function bstNow() {
    const now = new Date();
    const bstOffset = 6 * 60;
    const utc = now.getTime() + now.getTimezoneOffset() * 60000;
    return new Date(utc + bstOffset * 60000);
  }
  const jsDow    = bstNow().getDay();               // JS: 0=Sun...6=Sat
  const bdToday  = (jsDow + 1) % 7;
  const isFriday = jsDow === 5;

  let currentSlots       = [];
  let currentPeriodTimes = [];
  let selectedDay        = isFriday ? 0 : bdToday;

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

  function toMinutes(t) { if (!t) return null; const [h, m] = t.split(":").map(Number); return h * 60 + m; }
  function nowMinutes() { const b = bstNow(); return b.getHours() * 60 + b.getMinutes(); }

  function isCurrentSlot(dayNum, start, end) {
    if (isFriday || dayNum !== bdToday) return false;
    const s = toMinutes(start), e = toMinutes(end), n = nowMinutes();
    return s !== null && e !== null && n >= s && n <= e;
  }

  function showOnly(id) {
    ["trSkeleton", "trEmpty", "trContent"].forEach((elId) => {
      const el = $(elId);
      if (el) el.style.display = (elId === id) ? "" : "none";
    });
  }

  // ── Render: summary strip ─────────────────────────────────────────
  function renderSummary(summary) {
    const items = $("summaryStrip").querySelectorAll(".ts-value");
    if (items[0]) { items[0].textContent = summary.total_slots;       items[0].classList.remove("skel-value"); }
    if (items[1]) { items[1].textContent = summary.distinct_classes;  items[1].classList.remove("skel-value"); }
    if (items[2]) { items[2].textContent = summary.distinct_subjects; items[2].classList.remove("skel-value"); }
  }

  // ── Render: mobile day tabs ────────────────────────────────────────
  function renderDayTabs() {
    const wrap = $("trDayTabs");
    wrap.innerHTML = "";
    dayNames.forEach((d) => {
      const count = currentSlots.filter((s) => s.day_of_week === d.num).length;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tr-day-tab" + (d.num === selectedDay ? " active" : "") + (d.num === bdToday && !isFriday ? " is-today" : "");
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", d.num === selectedDay);
      btn.innerHTML = '<div class="dt-name">' + d.short + '</div><div class="dt-count">' + count + (count === 1 ? " class" : " classes") + '</div>';
      btn.addEventListener("click", () => { selectedDay = d.num; renderDayTabs(); renderDayCards(); });
      wrap.appendChild(btn);
    });
  }

  // ── Render: mobile day cards for the selected day ─────────────────
  function renderDayCards() {
    const wrap = $("trDayCards");
    const daySlots = currentSlots
      .filter((s) => s.day_of_week === selectedDay)
      .sort((a, b) => a.period_number - b.period_number);

    if (daySlots.length === 0) {
      wrap.innerHTML = '<div class="tr-empty-day"><i class="fas fa-mug-hot"></i><p>No classes scheduled on this day.</p></div>';
      return;
    }

    let html = "";
    daySlots.forEach((s) => {
      const now = isCurrentSlot(s.day_of_week, s.start_time, s.end_time);
      html += '<div class="tr-period-card' + (now ? " is-now" : "") + '">';
      html += '<div class="trp-period"><span class="pn">' + s.period_number + '</span><span class="pl">Period</span></div>';
      html += '<div class="trp-body">';
      html += '<div class="trp-subject">' + escapeHtml(s.subject_name || "—") + '</div>';
      html += '<div class="trp-class"><i class="fas fa-users"></i> ' + escapeHtml(s.class_label || "") + (s.group_name ? ' (' + escapeHtml(s.group_name) + ')' : '') + '</div>';
      html += '</div>';
      html += '<div class="trp-time">' + escapeHtml(fmtTime(s.start_time)) + '<br>' + escapeHtml(fmtTime(s.end_time));
      if (now) html += '<div class="now-pill">Now</div>';
      html += '</div>';
      html += '</div>';
    });
    wrap.innerHTML = html;
  }

  // ── Render: desktop weekly grid ────────────────────────────────────
  function renderGrid() {
    const head = $("trGridHead");
    const body = $("trGridBody");

    let headHtml = '<th>Period</th>';
    dayNames.forEach((d) => {
      const todayCls = (d.num === bdToday && !isFriday) ? " tr-today-col" : "";
      headHtml += '<th class="' + todayCls.trim() + '">' + d.long + (d.num === bdToday && !isFriday ? ' <span style="font-weight:400;font-size:10px">(Today)</span>' : '') + '</th>';
    });
    head.innerHTML = headHtml;

    if (currentPeriodTimes.length === 0) {
      body.innerHTML = '<tr><td colspan="7" style="padding:32px;color:var(--text-muted)">No period times found.</td></tr>';
      return;
    }

    let bodyHtml = "";
    currentPeriodTimes.forEach((pt) => {
      bodyHtml += '<tr>';
      bodyHtml += '<td class="trg-period-cell">Period ' + pt.period_number + '<span class="trg-period-time">' + escapeHtml(fmtTime(pt.start_time)) + ' - ' + escapeHtml(fmtTime(pt.end_time)) + '</span></td>';

      dayNames.forEach((d) => {
        const slots = currentSlots.filter((s) => s.period_number === pt.period_number && s.day_of_week === d.num);
        const todayCls = (d.num === bdToday && !isFriday) ? "tr-today-col" : "";
        bodyHtml += '<td class="' + todayCls + '">' + (slots.map((slot) => {
          const now = isCurrentSlot(slot.day_of_week, slot.start_time, slot.end_time);
          return '<div class="trg-cell' + (now ? " trg-now" : "") + '">' +
            '<div class="trg-subject">' + escapeHtml(slot.subject_name || "—") + (now ? ' <i class="fas fa-circle" style="font-size:6px;color:var(--primary)"></i>' : '') + '</div>' +
            '<div class="trg-class">' + escapeHtml(slot.class_label || "") + (slot.group_name ? ' (' + escapeHtml(slot.group_name) + ')' : '') + '</div></div>';
        }).join("") || '<div class="trg-cell trg-empty"><div class="trg-subject">Free</div></div>') + '</td>';
      });

      bodyHtml += '</tr>';
    });
    body.innerHTML = bodyHtml;
  }

  // ── Load from server ───────────────────────────────────────────────
  let isLoading = false;

  async function loadRoutine() {
    if (isLoading) return;
    isLoading = true;

    $("routineError").style.display = "none";

    const data = await post("fetch_routine", {});

    isLoading = false;

    if (!data) {
      showOnly("");
      $("routineErrorText").textContent = "Could not reach the server. Please check your connection.";
      $("routineError").style.display = "flex";
      return;
    }
    if (!data.ok) {
      showOnly("");
      $("routineErrorText").textContent = data.msg || "Something went wrong while loading your routine.";
      $("routineError").style.display = "flex";
      return;
    }

    $("noSessionAlert").style.display = data.no_session ? "flex" : "none";

    currentSlots       = data.slots || [];
    currentPeriodTimes = data.period_times || [];

    renderSummary(data.summary || { total_slots: 0, distinct_classes: 0, distinct_subjects: 0 });

    const subLabel = data.session_year
      ? (isFriday ? "It's Friday — no classes today. " : "") + "Session " + data.session_year
      : "No active session";
    $("routineSub").innerHTML = '<i class="fas fa-circle-info"></i> ' + escapeHtml(subLabel);

    if (currentSlots.length === 0) {
      showOnly("trEmpty");
    } else {
      showOnly("trContent");
      $("trWeekBadge").textContent = data.summary.total_slots + (data.summary.total_slots === 1 ? " period" : " periods") + " this week";
      renderDayTabs();
      renderDayCards();
      renderGrid();
    }
  }

  // ── Wire up buttons ────────────────────────────────────────────────
  const retryBtn = $("routineErrorRetry");
  if (retryBtn) retryBtn.addEventListener("click", loadRoutine);

  // ── Initial load ──────────────────────────────────────────────────
  loadRoutine();

  // ── Re-render every minute so the "Now" highlight stays accurate
  //     (no server call — just re-evaluates against cached data) ────
  setInterval(() => {
    if (currentSlots.length > 0) { renderDayCards(); renderGrid(); }
  }, 60000);

})();
