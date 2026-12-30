/* EMS teacher - students page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/students";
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

  /* Tap a number to call it. */
  const callLink = (p) => '<a href="tel:' + escapeHtml(String(p).replace(/[^0-9+]/g, "")) + '" class="st-call"><i class="fas fa-phone"></i> ' + escapeHtml(p) + '</a>';

  function showError(msg) {
    $("stErrorText").textContent = msg;
    $("stError").style.display = "flex";
  }

  let classesCache   = [];
  let currentStudents = [];
  let filteredStudents = [];

  function showCard(id, show) {
    const el = $(id);
    if (el) el.style.display = show ? "" : "none";
  }

  function resetPanels() {
    showCard("stPrompt", false);
    showCard("stSkeleton", false);
    showCard("stEmptyRoster", false);
    showCard("stNoResults", false);
    showCard("rosterCard", false);
  }

  // ── Load the teacher's class list ──────────────────────────────────
  async function loadClasses() {
    const data = await post("fetch_classes", {});
    $("stError").style.display = "none";
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong."); return; }

    $("noSessionAlert").style.display = data.no_session ? "flex" : "none";
    classesCache = data.classes || [];

    if (data.summary) {
      const items = $("summaryStrip").querySelectorAll(".ts-value");
      if (items[0]) { items[0].textContent = data.summary.total_classes;  items[0].classList.remove("skel-value"); }
      if (items[1]) { items[1].textContent = data.summary.total_students; items[1].classList.remove("skel-value"); }
    }

    const select = $("classSelect");
    select.innerHTML = "";

    if (classesCache.length === 0) {
      select.innerHTML = '<option value="">No classes assigned</option>';
      select.disabled = true;
      $("searchInput").disabled = true;
      $("noClassesAlert").style.display = "flex";
      resetPanels();
      return;
    }

    select.disabled = false;
    select.appendChild(new Option("Select a class…", ""));
    classesCache.forEach((c, idx) => {
      const label = c.class_label + (c.group_name ? " (" + c.group_name + ")" : "") + " — " + c.student_count + " students";
      select.appendChild(new Option(label, idx));
    });

    if (classesCache.length === 1) { select.value = "0"; loadStudents(); return; }
    resetPanels();
    showCard("stPrompt", true);
  }

  // ── Load roster for the selected class ─────────────────────────────
  let loadId = 0;

  async function loadStudents() {
    const id = ++loadId; // only the newest choice may fill the page
    $("stError").style.display = "none";
    const select = $("classSelect");
    const idx = select.value;
    if (idx === "") { resetPanels(); showCard("stPrompt", true); $("searchInput").disabled = true; return; }

    const cls = classesCache[parseInt(idx, 10)];
    if (!cls) return;

    resetPanels();
    showCard("stSkeleton", true);
    $("searchInput").value = "";
    $("searchInput").disabled = true;

    const data = await post("fetch_students", {
      class_id: cls.class_id,
      group_id: cls.group_id === null ? "" : cls.group_id,
    });

    if (id !== loadId) return;
    showCard("stSkeleton", false);
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong."); return; }

    currentStudents  = data.students || [];
    filteredStudents = currentStudents;

    const label = (data.class_label || cls.class_label) + (data.group_name || cls.group_name ? " (" + (data.group_name || cls.group_name) + ")" : "");
    $("rosterTitle").textContent = label;

    if (currentStudents.length === 0) {
      showCard("stEmptyRoster", true);
      return;
    }

    $("searchInput").disabled = false;
    showCard("rosterCard", true);
    renderTable();
  }

  // ── Render the student table ────────────────────────────────────────
  function renderTable() {
    const body = $("studentTableBody");
    $("rosterCountBadge").textContent = filteredStudents.length + " of " + currentStudents.length + " student" + (currentStudents.length === 1 ? "" : "s");

    if (filteredStudents.length === 0) {
      body.innerHTML = "";
      showCard("rosterCard", true);
      showCard("stNoResults", true);
      return;
    }
    showCard("stNoResults", false);

    let html = "";
    filteredStudents.forEach((s) => {
      const avatar = '<img src="' + escapeHtml(s.photo_url) + '" class="st-avatar-photo" alt="">';
      const wholeClass = !classesCache[$("classSelect").value]?.group_id;

      html += '<tr data-enrollment-id="' + s.enrollment_id + '">';
      html += '<td><div class="st-student-cell">' + avatar + '<div><div class="st-name">' + escapeHtml(s.full_name) + '</div><div class="st-id">ID ' + escapeHtml(s.student_id) + (wholeClass && s.group_name ? ' &middot; ' + escapeHtml(s.group_name) : '') + '</div>';
      html += '<div class="st-mobile-meta">' +
                (s.roll_number ? '<span><i class="fas fa-hashtag"></i>Roll ' + s.roll_number + '</span>' : '') +
                (s.father_name ? '<span><i class="fas fa-user"></i>' + escapeHtml(s.father_name) + '</span>' : '') +
                (s.phone ? '<span>' + callLink(s.phone) + '</span>' : '') +
              '</div>';
      html += '</div></div></td>';
      html += '<td class="st-muted-cell">' + (s.roll_number || '—') + '</td>';
      html += '<td class="st-muted-cell">' + escapeHtml(s.father_name || '—') + '</td>';
      html += '<td class="st-muted-cell">' + (s.phone ? callLink(s.phone) : '—') + '</td>';
      html += '<td><button type="button" class="btn btn-sm btn-outline st-view-btn" data-view="' + s.enrollment_id + '"><i class="fas fa-eye"></i> View</button></td>';
      html += '</tr>';
    });
    body.innerHTML = html;

    // Whole row is tappable on mobile (card mode); button always works too.
    body.querySelectorAll("tr").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("a") || window.innerWidth > 800) return;
        const eid = parseInt(row.dataset.enrollmentId, 10);
        openStudentModal(eid);
      });
    });
    body.querySelectorAll(".st-view-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openStudentModal(parseInt(btn.dataset.view, 10));
      });
    });
  }

  // ── Live search filter (client-side, instant) ──────────────────────
  $("searchInput").addEventListener("input", () => {
    const q = $("searchInput").value.trim().toLowerCase();
    filteredStudents = !q ? currentStudents : currentStudents.filter((s) =>
      [s.full_name, s.student_id, s.phone, s.phone2].some((v) => String(v || "").toLowerCase().includes(q)) || String(s.roll_number) === q
    );
    renderTable();
  });

  // ── Student detail modal ────────────────────────────────────────────
  function openStudentModal(enrollmentId) {
    const s = currentStudents.find((x) => x.enrollment_id === enrollmentId);
    if (!s) return;

    const root = $("studentModalRoot");
    const avatar = '<img src="' + escapeHtml(s.photo_url) + '" class="st-modal-photo" alt="">';

    function field(value) {
      return value ? escapeHtml(value) : '<span class="muted-val">Not provided</span>';
    }

    root.innerHTML =
      '<div class="st-modal-bd" id="stModalBd" role="dialog" aria-modal="true" aria-labelledby="stModalName">' +
        '<div class="st-modal">' +
          '<div class="st-modal-header">' +
            '<button type="button" class="st-modal-close" id="stModalClose" aria-label="Close"><i class="fas fa-xmark"></i></button>' +
            avatar +
            '<div class="st-modal-name" id="stModalName">' + escapeHtml(s.full_name) + '</div>' +
            '<div class="st-modal-id">ID ' + escapeHtml(s.student_id) + (s.roll_number ? ' &middot; Roll ' + s.roll_number : '') + '</div>' +
          '</div>' +
          '<div class="st-modal-body">' +
            '<div class="st-modal-section-title">Personal Info</div>' +
            '<div class="st-info-grid">' +
              '<div class="st-info-item"><div class="st-info-label">Date of Birth</div><div class="st-info-value' + (s.dob ? '' : ' muted-val') + '">' + field(s.dob) + (s.age !== null && s.dob ? ' (' + s.age + ' yrs)' : '') + '</div></div>' +
              '<div class="st-info-item"><div class="st-info-label">Group</div><div class="st-info-value' + (s.group_name ? '' : ' muted-val') + '">' + escapeHtml(s.group_name || "No group") + '</div></div>' +
            '</div>' +
            '<div class="st-modal-divider"></div>' +
            '<div class="st-modal-section-title">Contact</div>' +
            '<div class="st-info-grid">' +
              '<div class="st-info-item"><div class="st-info-label">Phone</div><div class="st-info-value' + (s.phone ? '' : ' muted-val') + '">' + (s.phone ? callLink(s.phone) : field("")) + '</div></div>' +
              '<div class="st-info-item"><div class="st-info-label">Alt. Phone</div><div class="st-info-value' + (s.phone2 ? '' : ' muted-val') + '">' + (s.phone2 ? callLink(s.phone2) : field("")) + '</div></div>' +
              '<div class="st-info-item full"><div class="st-info-label">Email</div><div class="st-info-value' + (s.email ? '' : ' muted-val') + '">' + field(s.email) + '</div></div>' +
              '<div class="st-info-item full"><div class="st-info-label">Address</div><div class="st-info-value' + (s.address ? '' : ' muted-val') + '">' + field(s.address) + '</div></div>' +
            '</div>' +
            '<div class="st-modal-divider"></div>' +
            '<div class="st-modal-section-title">Parents / Guardian</div>' +
            '<div class="st-info-grid">' +
              '<div class="st-info-item"><div class="st-info-label">Father\'s Name</div><div class="st-info-value' + (s.father_name ? '' : ' muted-val') + '">' + field(s.father_name) + '</div></div>' +
              '<div class="st-info-item"><div class="st-info-label">Mother\'s Name</div><div class="st-info-value' + (s.mother_name ? '' : ' muted-val') + '">' + field(s.mother_name) + '</div></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    const bd = $("stModalBd");
    const onKey = (e) => { if (e.key === "Escape") closeModal(); };
    function closeModal() {
      document.removeEventListener("keydown", onKey);
      bd.classList.add("st-closing");
      setTimeout(() => { root.innerHTML = ""; }, 200);
    }
    $("stModalClose").addEventListener("click", closeModal);
    bd.addEventListener("click", (e) => { if (e.target === bd) closeModal(); });
    document.addEventListener("keydown", onKey);
    $("stModalClose").focus();
  }

  // ── Wire up selector + refresh ─────────────────────────────────────
  $("classSelect").addEventListener("change", loadStudents);

  $("stErrorRetry").addEventListener("click", () => {
    $("stError").style.display = "none";
    if ($("classSelect").value !== "") loadStudents(); else loadClasses();
  });

  // ── Initial load ──────────────────────────────────────────────────────
  loadClasses();

})();
