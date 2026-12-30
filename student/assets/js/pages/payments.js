/* EMS student - payments page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/student/ajax/payments";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken = getToken();

  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  let enrollmentsCache  = [];
  let currentEnrollment = null;
  let loadId            = 0;  // only the newest choice may fill the page
  let history           = [];
  const pager = EMS.pager({ after: "pyHistoryCards", key: "mypayments", sizes: [10, 25, 50], top: "pyPanelHistory", draw: drawHistory });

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
    ["pyLoading","pyError","pyNoEnrollment","pyEmpty","pyContent"].forEach(elId => {
      const el = $(elId);
      if (el) el.style.display = (elId === id) ? "" : "none";
    });
  }

  function showError(msg, again) {
    EMS.failed($("pyError"), msg, again);
    showOnly("pyError");
  }

  function fmtTk(n) {
    const num = Number(n) || 0;
    return "৳" + num.toLocaleString("en-IN", { maximumFractionDigits: 0 });
  }

  function fmtDate(d) {
    if (!d) return "—";
    const iso = d.includes("T") ? d : d.replace(" ", "T");
    return new Date(iso).toLocaleDateString("en-GB", { day:"numeric", month:"short", year:"numeric" });
  }

  function fmtDateTime(d) {
    if (!d) return "—";
    const iso = d.includes("T") ? d : d.replace(" ", "T");
    return new Date(iso).toLocaleDateString("en-GB", { day:"numeric", month:"short", year:"numeric" }) +
           " · " + new Date(iso).toLocaleTimeString("en-US", { hour:"numeric", minute:"2-digit" });
  }

  // ── Step 1: load this student's enrollment history for the picker ──
  async function loadSessions() {
    showOnly("pyLoading");
    const data = await post("fetch_sessions", {});
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong.", loadSessions); return; }

    enrollmentsCache = data.enrollments || [];
    if (enrollmentsCache.length === 0) { showOnly("pyNoEnrollment"); return; }

    const wrap   = $("pySessionWrap");
    const select = $("pySessionSelect");
    select.innerHTML = "";

    enrollmentsCache.forEach((e) => {
      const opt = document.createElement("option");
      opt.value = e.enrollment_id;
      let label = e.class_label + " · " + e.session_year;
      if (e.group_name) label += " (" + e.group_name + ")";
      if (e.status === "active") label += " — Current";
      if (Number(e.owed) > 0) label += " — " + fmtTk(e.owed) + " due";
      opt.textContent = label;
      select.appendChild(opt);
    });

    if (enrollmentsCache.length > 1) {
      wrap.style.display = "flex";
    }

    select.onchange = () => {
      currentEnrollment = select.value;
      loadLedger(currentEnrollment);
    };

    const activeOne = enrollmentsCache.find(e => e.status === "active");
    currentEnrollment = (activeOne || enrollmentsCache[0]).enrollment_id;
    select.value = currentEnrollment;

    loadLedger(currentEnrollment);
  }

  // ── Step 2: load full ledger (dues + history) for one enrollment ───
  async function loadLedger(enrollmentId) {
    const id = ++loadId;
    showOnly("pyLoading");
    const data = await post("fetch_ledger", { enrollment_id: enrollmentId });
    if (id !== loadId) return;
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong.", () => loadLedger(enrollmentId)); return; }

    // Money still owed for another class is easy to miss.
    const others = enrollmentsCache.filter(e => String(e.enrollment_id) !== String(enrollmentId) && Number(e.owed) > 0);
    $("pyOldDue").style.display = others.length ? "" : "none";
    $("pyOldDue").innerHTML = '<i class="fas fa-triangle-exclamation"></i><span>You also have fees due for ' +
      others.map(e => "<strong>" + escapeHtml(e.class_label + " " + e.session_year) + " (" + fmtTk(e.owed) + ")</strong>").join(" and ") + ". Choose that class above to see them.</span>";

    $("pySubLabel").textContent =
      data.class_label + " · Session " + data.session_year + (data.group_name ? " · " + data.group_name : "");

    renderScholarshipNote(data.scholarship);

    if (!data.dues || data.dues.length === 0) {
      showOnly("pyEmpty");
      return;
    }

    renderSummaryBanner(data.totals);
    renderDuesList(data.dues);
    renderHistory(data.all_payments);

    showOnly("pyContent");
  }

  function renderScholarshipNote(pct) {
    const el = $("pyScholarshipNote");
    if (pct && Number(pct) > 0) {
      el.style.display = "";
      el.innerHTML = '<i class="fas fa-award"></i><span>You have a <strong>' + Number(pct) + '%</strong> scholarship applied to your fees.</span>';
    } else {
      el.style.display = "none";
    }
  }

  function renderSummaryBanner(totals) {
    const banner = $("pySummaryBanner");
    const isClear = totals.balance <= 0;
    banner.className = "py-summary-banner " + (isClear ? "is-clear" : "is-due");

    banner.innerHTML =
      '<div class="psb-icon"><i class="fas ' + (isClear ? "fa-circle-check" : "fa-triangle-exclamation") + '"></i></div>' +
      '<div class="psb-text">' +
        '<div class="psb-title">' + (isClear ? "You're all paid up!" : "You have a balance due") + '</div>' +
        '<div class="psb-sub">' + (isClear
          ? "All your fees for this session have been fully paid."
          : "Please pay the remaining balance at the school office.") + '</div>' +
      '</div>' +
      '<div class="psb-figures">' +
        '<div class="psb-fig"><div class="psb-fig-label">Total Due</div><div class="psb-fig-value">' + fmtTk(totals.due) + '</div></div>' +
        '<div class="psb-fig"><div class="psb-fig-label">Total Paid</div><div class="psb-fig-value">' + fmtTk(totals.paid) + '</div></div>' +
        '<div class="psb-fig"><div class="psb-fig-label">Balance</div><div class="psb-fig-value">' + fmtTk(totals.balance) + '</div></div>' +
      '</div>';
  }

  function statusInfo(status) {
    return {
      paid:    { cls: "status-paid",    icon: "fa-circle-check",      label: "Paid in full" },
      partial: { cls: "status-partial", icon: "fa-clock",             label: "Partially paid" },
      unpaid:  { cls: "status-unpaid",  icon: "fa-circle-exclamation",label: "Not paid yet" },
    }[status] || { cls: "status-unpaid", icon: "fa-circle-exclamation", label: "Not paid yet" };
  }

  function renderDuesList(dues) {
    const wrap = $("pyDuesList");
    wrap.innerHTML = dues.map((d, idx) => {
      const info = statusInfo(d.status);
      const balanceCls = d.balance <= 0 ? "is-zero" : "is-due";

      const historyHtml = (d.records && d.records.length > 0)
        ? d.records.map(r =>
            '<div class="pdc-payment-row">' +
              '<div class="ppr-icon"><i class="fas fa-coins"></i></div>' +
              '<div class="ppr-text">' +
                '<div class="ppr-amount">' + fmtTk(r.amount_paid) + ' paid</div>' +
                '<div class="ppr-date"><i class="fas fa-calendar"></i> ' + fmtDateTime(r.paid_at) + '</div>' +
                (r.note ? '<div class="ppr-note">' + escapeHtml(r.note) + '</div>' : '') +
              '</div>' +
            '</div>'
          ).join("")
        : '<div class="pdc-no-payments">No payments have been recorded against this fee yet.</div>';

      return (
        '<div class="py-due-card ' + info.cls + '" data-idx="' + idx + '">' +
          '<div class="pdc-header" role="button" tabindex="0" data-toggle="' + idx + '">' +
            '<div class="pdc-left">' +
              '<div class="pdc-fee-type">' + escapeHtml(d.fee_type) + '</div>' +
              '<div class="pdc-due-date"><i class="fas fa-calendar"></i> ' +
                (d.due_date ? "Due " + fmtDate(d.due_date) : "No due date set") + '</div>' +
            '</div>' +
            '<div class="pdc-right">' +
              '<span class="pdc-status-pill ' + info.cls + '"><i class="fas ' + info.icon + '"></i> ' + info.label + '</span>' +
              '<div class="pdc-amount-block">' +
                '<div class="pdc-balance-label">Balance</div>' +
                '<div class="pdc-balance-value ' + balanceCls + '">' + fmtTk(d.balance) + '</div>' +
              '</div>' +
              '<i class="fas fa-chevron-down pdc-chevron"></i>' +
            '</div>' +
          '</div>' +
          '<div class="pdc-body">' +
            '<div class="pdc-breakdown">' +
              '<div class="pdc-mini-stat"><div class="ms-label">Full Amount</div><div class="ms-value">' + fmtTk(d.amount_full) + '</div></div>' +
              '<div class="pdc-mini-stat"><div class="ms-label">Amount Due</div><div class="ms-value">' + fmtTk(d.amount_due) + '</div></div>' +
              '<div class="pdc-mini-stat"><div class="ms-label">Paid So Far</div><div class="ms-value" style="color:var(--green)">' + fmtTk(d.paid_amount) + '</div></div>' +
            '</div>' +
            (Number(d.scholarship_pct) > 0
              ? '<div style="font-size:12px;color:var(--text-muted);margin-bottom:14px"><i class="fas fa-award" style="color:var(--amber)"></i> ' + Number(d.scholarship_pct) + '% scholarship applied to this fee</div>'
              : '') +
            '<div class="pdc-history-title">Payment History for this Fee</div>' +
            historyHtml +
          '</div>' +
        '</div>'
      );
    }).join("");

    wrap.querySelectorAll(".pdc-header").forEach(header => {
      header.addEventListener("click", () => {
        const card = header.closest(".py-due-card");
        card.classList.toggle("is-open");
      });
      header.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); header.click(); } });
    });

    // Auto-open the first unpaid/partial due so the student sees it immediately
    const firstUnpaid = wrap.querySelector(".py-due-card.status-unpaid, .py-due-card.status-partial");
    if (firstUnpaid) firstUnpaid.classList.add("is-open");
  }

  function renderHistory(payments) {
    history = payments || [];
    pager.first();
    $("pyHistoryEmpty").style.display = history.length ? "none" : "";
    $("pyHistoryTable").style.display = history.length ? "" : "none";
    drawHistory();
  }

  function drawHistory() {
    const tbody = $("pyHistoryTableBody");
    const cardsWrap = $("pyHistoryCards");
    const payments = pager.slice(history);

    tbody.innerHTML = payments.map(p =>
      '<tr>' +
        '<td>' + fmtDateTime(p.paid_at) + '</td>' +
        '<td>' + escapeHtml(p.fee_type) + '</td>' +
        '<td style="font-weight:700;color:var(--green)">' + fmtTk(p.amount_paid) + '</td>' +
        '<td>' + (p.note ? escapeHtml(p.note) : '<span class="rs-na" style="color:var(--text-light);font-style:italic">—</span>') + '</td>' +
      '</tr>'
    ).join("");

    cardsWrap.innerHTML = payments.map(p =>
      '<div class="phc-card">' +
        '<div class="phc-top">' +
          '<span class="phc-amount">' + fmtTk(p.amount_paid) + '</span>' +
          '<span class="phc-date">' + fmtDateTime(p.paid_at) + '</span>' +
        '</div>' +
        '<div class="phc-fee-type">' + escapeHtml(p.fee_type) + '</div>' +
        (p.note ? '<div class="phc-note">' + escapeHtml(p.note) + '</div>' : '') +
      '</div>'
    ).join("");
  }

  // ── Tab switching ────────────────────────────────────────────────
  document.querySelectorAll(".py-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".py-tab").forEach(t => { t.classList.remove("active"); t.setAttribute("aria-selected","false"); });
      tab.classList.add("active");
      tab.setAttribute("aria-selected","true");

      const target = tab.dataset.tab;
      $("pyPanelDues").style.display    = (target === "dues")    ? "" : "none";
      $("pyPanelHistory").style.display = (target === "history") ? "" : "none";
    });
  });

  loadSessions();
})();
