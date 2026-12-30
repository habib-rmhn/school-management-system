/* EMS teacher - attendance page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/attendance";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken = getToken();

  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  const PRESET_CLASS_ID = EMS.page.presetClassId;
  const PRESET_GROUP_ID = EMS.page.presetGroupId;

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

  let currentStudents = [];   // [{enrollment_id, student_id, full_name, roll_number, photo_url, status}]
  let classesCache    = [];

  function showCard(id, show) {
    const el = $(id);
    if (el) el.style.display = show ? "" : "none";
  }

  function showError(msg) {
    $("attErrorText").textContent = msg;
    $("attError").style.display = "flex";
  }

  function resetPanels() {
    showCard("attPrompt", false);
    showCard("attSkeleton", false);
    showCard("attEmptyRoster", false);
    showCard("bulkBarWrap", false);
    showCard("rosterCard", false);
    $("alreadyMarkedAlert").style.display = "none";
    $("fridayAlert").style.display = "none";
    $("attError").style.display = "none";
  }

  // ── Load the teacher's class list into the dropdown ────────────────
  async function loadClasses() {
    const data = await post("fetch_classes", {});
    $("attError").style.display = "none";
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong."); return; }

    $("noSessionAlert").style.display = data.no_session ? "flex" : "none";
    classesCache = data.classes || [];

    const select = $("classSelect");
    select.innerHTML = "";
    select.disabled = false;

    if (classesCache.length === 0) {
      select.innerHTML = '<option value="">No classes assigned</option>';
      select.disabled = true;
      $("noClassesAlert").style.display = "flex";
      resetPanels();
      return;
    }

    select.appendChild(new Option("Select a class…", ""));
    classesCache.forEach((c, idx) => {
      const label = c.class_label + (c.group_name ? " (" + c.group_name + ")" : "");
      const opt = new Option(label, idx);
      select.appendChild(opt);
    });

    if (classesCache.length === 1) { select.value = "0"; loadStudents(); return; }

    // Try to honour ?class_id=&group_id= from Today's Classes / Dashboard
    if (PRESET_CLASS_ID !== null) {
      const match = classesCache.findIndex((c) =>
        c.class_id === PRESET_CLASS_ID &&
        (c.group_id || 0) === (PRESET_GROUP_ID || 0)
      );
      if (match !== -1) {
        select.value = String(match);
        loadStudents();
        return;
      }
    }

    resetPanels();
    showCard("attPrompt", true);
  }

  // ── Load roster for the selected class + date ───────────────────────
  let loadId = 0;
  let opened = { cls: "", date: "" }; // what the list on the page belongs to

  // Another class or date: ask first when the open list has unsaved changes.
  function changeList() {
    if (EMS.mayLeave()) { loadStudents(); return; }
    $("classSelect").value = opened.cls;
    $("dateInput").value = opened.date;
  }

  async function loadStudents() {
    const id = ++loadId; // only the newest choice may fill the page
    EMS.unsaved = false;
    currentStudents = [];
    const select = $("classSelect");
    const idx = select.value;
    if (idx === "") { resetPanels(); showCard("attPrompt", true); return; }

    const cls = classesCache[parseInt(idx, 10)];
    if (!cls) return;

    resetPanels();
    showCard("attSkeleton", true);

    const dateVal = $("dateInput").value;
    opened = { cls: idx, date: dateVal };
    const data = await post("fetch_students", {
      class_id: cls.class_id,
      group_id: cls.group_id === null ? "" : cls.group_id,
      att_date: dateVal,
    });

    if (id !== loadId) return;
    showCard("attSkeleton", false);
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong."); return; }

    if (new Date(dateVal + "T00:00:00").getDay() === 5) $("fridayAlert").style.display = "flex";
    currentStudents = data.students || [];

    const label = (data.class_label || cls.class_label) + (data.group_name || cls.group_name ? " (" + (data.group_name || cls.group_name) + ")" : "");
    $("rosterTitle").textContent = label;

    if (currentStudents.length) {
      if (data.already_marked && data.marked_info) showTaken(data.marked_info);
      else {
        $("alreadyMarkedText").innerHTML = "Attendance is <strong>not taken yet</strong> for this day. Tap the students who are absent or late, press <strong>Others Present</strong> for the rest, then press <strong>Save</strong>.";
        $("alreadyMarkedAlert").style.display = "flex";
      }
    }

    if (currentStudents.length === 0) {
      showCard("attEmptyRoster", true);
      return;
    }

    showCard("bulkBarWrap", true);
    showCard("rosterCard", true);
    $("rosterCountBadge").textContent = currentStudents.length + " student" + (currentStudents.length === 1 ? "" : "s");

    renderRoster();
  }

  function showTaken(info) {
    $("alreadyMarkedText").innerHTML = "Attendance is <strong>already saved</strong> for this day, by <strong>" + escapeHtml(info.by) +
      "</strong> at <strong>" + escapeHtml(info.at) + "</strong>. You can change it and save again.";
    $("alreadyMarkedAlert").style.display = "flex";
  }

  // ── Render the student roster rows ──────────────────────────────────
  function renderRoster() {
    const wrap = $("rosterBody");
    let html = "";
    currentStudents.forEach((s) => {
      html += '<div class="att-row" data-enrollment-id="' + s.enrollment_id + '">';
      html += '<img src="' + escapeHtml(s.photo_url) + '" class="att-avatar-photo" alt="">';
      html += '<div class="att-info">';
      html += '<div class="att-name">' + escapeHtml(s.full_name) + '</div>';
      html += '<div class="att-meta">ID ' + escapeHtml(s.student_id) + (s.roll_number ? ' &middot; Roll ' + s.roll_number : '') + (s.group_name ? ' &middot; ' + escapeHtml(s.group_name) : '') + '</div>';
      html += '</div>';
      html += '<div class="att-seg" data-enrollment-id="' + s.enrollment_id + '">';
      [["present", "Present", "fa-check"], ["absent", "Absent", "fa-xmark"], ["late", "Late", "fa-clock"]].forEach(([key, label, icon]) => {
        const on = s.status === key;
        html += '<button type="button" class="att-seg-btn st-' + key + (on ? " active" : "") + '" data-status="' + key + '" aria-pressed="' + on + '">' +
          '<i class="fas ' + icon + '"></i><span>' + label + '</span></button>';
      });
      html += '</div>';
      html += '</div>';
    });
    wrap.innerHTML = html;

    wrap.querySelectorAll(".att-seg").forEach((seg) => {
      seg.querySelectorAll(".att-seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const eid = parseInt(seg.dataset.enrollmentId, 10);
          const status = btn.dataset.status;
          const student = currentStudents.find((s) => s.enrollment_id === eid);
          if (!student || student.status === status) return;
          student.status = status;
          EMS.unsaved = true;
          seg.querySelectorAll(".att-seg-btn").forEach((b) => { b.classList.toggle("active", b === btn); b.setAttribute("aria-pressed", b === btn); });
          seg.closest(".att-row").classList.remove("is-missing");
          updateCounts();
        });
      });
    });

    updateCounts();
  }

  // ── Live P/A/L counters ──────────────────────────────────────────────
  function updateCounts() {
    const counts = { present: 0, absent: 0, late: 0, none: 0 };
    currentStudents.forEach((s) => { counts[s.status || "none"]++; });
    ["cntPresent", "cntAbsent", "cntLate", "cntNone"].forEach((id, i) => {
      const key = ["present", "absent", "late", "none"][i];
      const el = $(id); if (el) el.textContent = counts[key];
      const elB = $(id + "Bottom"); if (elB) elB.textContent = counts[key];
    });
    document.querySelectorAll(".acp-none").forEach((p) => { p.style.display = counts.none ? "" : "none"; });
    const word = someMarked() ? "Others " : "All ";
    $("markAllPresentBtn").querySelector("span").textContent = word + "Present";
    $("markAllAbsentBtn").querySelector("span").textContent = word + "Absent";
  }

  // ── Bulk actions ──────────────────────────────────────────────────────
  // Some marked, some not: the buttons fill only the ones that are left.
  function someMarked() {
    const left = currentStudents.filter((s) => !s.status).length;
    return left > 0 && left < currentStudents.length;
  }
  function markAll(status) {
    const onlyLeft = someMarked();
    currentStudents.forEach((s) => { if (!onlyLeft || !s.status) s.status = status; });
    EMS.unsaved = true;
    renderRoster();
  }
  $("markAllPresentBtn").addEventListener("click", () => markAll("present"));
  $("markAllAbsentBtn").addEventListener("click", () => markAll("absent"));

  // ── Save ────────────────────────────────────────────────────────────
  let isSaving = false;

  async function saveAttendance() {
    if (isSaving || currentStudents.length === 0) return;

    const left = currentStudents.filter((s) => !s.status);
    if (left.length) {
      const rows = left.map((s) => document.querySelector('.att-row[data-enrollment-id="' + s.enrollment_id + '"]'));
      rows.forEach((r) => r.classList.add("is-missing"));
      rows[0].scrollIntoView({ behavior: "smooth", block: "center" });
      showToast("warning", "Not saved yet", left.length + (left.length === 1 ? " student is" : " students are") + " not marked. Please mark every student first.");
      return;
    }
    isSaving = true;

    const select = $("classSelect");
    const cls = classesCache[parseInt(select.value, 10)];
    if (!cls) { isSaving = false; return; }

    [$("saveBtnTop"), $("saveBtnBottom")].forEach((b) => {
      if (b) { b.disabled = true; b.dataset.origHtml = b.innerHTML; b.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving…'; }
    });

    const forList = loadId;
    const records = currentStudents.map((s) => ({ enrollment_id: s.enrollment_id, status: s.status }));

    const data = await post("save_attendance", {
      class_id: cls.class_id,
      group_id: cls.group_id === null ? "" : cls.group_id,
      att_date: $("dateInput").value,
      records: JSON.stringify(records),
    });

    [$("saveBtnTop"), $("saveBtnBottom")].forEach((b) => {
      if (b) { b.disabled = false; b.innerHTML = b.dataset.origHtml; }
    });
    isSaving = false;

    if (!data) {
      if (window.showToast) window.showToast("danger", "Save Failed", "Could not reach the server. Please try again.");
      return;
    }
    if (!data.ok) {
      if (window.showToast) window.showToast("danger", "Save Failed", data.msg || "Something went wrong.");
      return;
    }

    const msg = data.counts.present + " present, " + data.counts.absent + " absent, " + data.counts.late + " late — " + data.class_label + ".";
    if (window.showToast) window.showToast("success", "Attendance Saved", msg);

    if (forList === loadId) { EMS.unsaved = false; showTaken({ by: "You", at: data.marked_info.at }); }
  }

  $("saveBtnTop").addEventListener("click", saveAttendance);
  $("saveBtnBottom").addEventListener("click", saveAttendance);

  // ── Wire up class/date change + refresh ──────────────────────────────
  $("classSelect").addEventListener("change", changeList);
  $("dateInput").addEventListener("change", changeList);

  $("attErrorRetry").addEventListener("click", () => {
    $("attError").style.display = "none";
    if ($("classSelect").value !== "") loadStudents(); else loadClasses();
  });

  // ── Initial load ──────────────────────────────────────────────────────
  loadClasses();

})();
