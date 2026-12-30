/* EMS teacher - marks page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/marks";
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  async function post(action, extra) {
    const body = new URLSearchParams({ action, csrf_token: $("csrfToken").value, ...(extra || {}) });
    let data;
    try {
      data = await (await fetch(AJAX_URL, { method: "POST", body, credentials: "same-origin" })).json();
    } catch (err) {
      return { ok: false, msg: "Something went wrong. Please try again." };
    }
    if (data.csrf) $("csrfToken").value = data.csrf;
    return data;
  }

  let assignments = [];   // every exam subject this teacher can fill
  let config      = null; // the open subject
  let students    = [];   // its students; changed = not saved yet
  let loadId      = 0;    // only the newest choice may fill the page
  let openedIdx   = "";

  const PANELS = ["selectorCard", "schemeCard", "marksPrompt", "marksSkeleton", "marksEmptyRoster", "progressBarWrap", "rosterCard"];
  function show(...ids) {
    PANELS.forEach((id) => { $(id).style.display = ids.includes(id) ? "" : "none"; });
  }
  function showError(msg) {
    $("marksErrorText").textContent = msg;
    $("marksError").style.display = msg ? "flex" : "none";
  }

  const classOf = (a) => a.class_label + (a.group_name ? " (" + a.group_name + ")" : "");

  // ── Grades: the same rules as the server, for the live preview ─────
  function calcGrade(pct) {
    if (pct >= 80) return "A+";
    if (pct >= 70) return "A";
    if (pct >= 60) return "A-";
    if (pct >= 50) return "B";
    if (pct >= 40) return "C";
    if (pct >= 33) return "D";
    return "F";
  }

  const parts = () => ["mcq", "cq"].filter((p) => config["has_" + p]);
  const blank = (v) => v === null || v === "";
  const wrong = (s, p) => !blank(s[p]) && (isNaN(s[p]) || +s[p] < 0 || +s[p] > config[p + "_full_marks"]);

  /** What the server has now: a row counts as changed only when it is different from this. */
  const number   = (v) => (blank(v) ? null : +v);
  const remember = (s) => { s.was = { mcq: number(s.mcq), cq: number(s.cq), absent: s.absent }; };
  const differs  = (s) => s.absent !== s.was.absent || parts().some((p) => number(s[p]) !== s.was[p]);

  /** null = not complete yet */
  function preview(s) {
    if (s.absent) return { total: 0, grade: "F", pass: false };
    if (parts().some((p) => blank(s[p]) || wrong(s, p))) return null;
    let total = 0, full = 0, pass = true;
    parts().forEach((p) => {
      const scale = config[p + "_convert_to"] || config[p + "_full_marks"];
      const mark = Math.round(s[p] / config[p + "_full_marks"] * scale * 100) / 100;
      total += mark; full += scale;
      if (mark / scale * 100 < config.pass_percentage - 0.001) pass = false;
    });
    const pct = full ? total / full * 100 : 0;
    if (pct < config.pass_percentage - 0.001) pass = false;
    return { total: Math.round(total * 100) / 100, grade: pass ? calcGrade(pct) : "F", pass };
  }
  const fullTotal = () => parts().reduce((sum, p) => sum + (config[p + "_convert_to"] || config[p + "_full_marks"]), 0);

  // ── The teacher's exam subjects ────────────────────────────────────
  async function loadAssignments(first) {
    const data = await post("fetch_assignments");
    if (!data.ok) { show(); showError(data.msg || "Something went wrong."); return; }
    showError("");

    $("noSessionAlert").style.display = data.no_session ? "flex" : "none";
    assignments = data.assignments || [];
    $("noAssignmentsAlert").style.display = !data.no_session && !assignments.length ? "flex" : "none";
    fillSelect();
    if (!assignments.length) { show(); return; }

    let note = "";
    if (first) {
      const p = EMS.page;
      let i = p.presetExamSubjectId ? assignments.findIndex((a) => a.exam_subject_id === p.presetExamSubjectId) : -1;
      if (p.presetClassId && p.presetSubjectId) {
        const found = assignments.filter((a) => a.class_id === p.presetClassId && a.subject_id === p.presetSubjectId);
        if (found.length === 1) i = assignments.indexOf(found[0]);
        else if (!found.length) note = "No exam is open for that subject now. These are the exams you can fill:";
      } else if (p.presetExamSubjectId && i < 0) note = "That exam is closed now. These are the exams you can fill:";
      if (i >= 0) { openSubject(i); return; }
    }
    showPicks(note);
  }

  function fillSelect() {
    $("assignSelect").replaceChildren(...assignments.map((a, i) =>
      new Option(a.subject_name + " — " + classOf(a) + " — " + a.exam_name + " [" + a.entered_count + "/" + a.total_students + "]", i)));
    $("assignSelect").value = openedIdx;
  }

  function showPicks(note) {
    loadId++;
    openedIdx = "";
    EMS.unsaved = false;
    $("pickNoteText").textContent = note || "";
    $("pickNote").style.display = note ? "flex" : "none";
    $("pickList").innerHTML = assignments.map((a, i) => {
      const done = a.total_students > 0 && a.entered_count >= a.total_students;
      const pct = a.total_students ? Math.round(a.entered_count / a.total_students * 100) : 0;
      return '<button type="button" class="mk-pick' + (done ? " is-done" : "") + '" data-i="' + i + '">' +
        '<div class="mk-pick-name">' + escapeHtml(a.subject_name) + '</div>' +
        '<div class="mk-pick-class">' + escapeHtml(classOf(a)) + ' &middot; ' + escapeHtml(a.exam_name) + '</div>' +
        '<div class="progress-bar"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="mk-pick-foot"><span>' + (done ? '<i class="fas fa-circle-check"></i> All done' : a.entered_count + ' of ' + a.total_students + ' done') + '</span>' +
        '<span>' + (a.exam_date ? "Exam " + escapeHtml(a.exam_date) : "") + '</span></div></button>';
    }).join("");
    show("marksPrompt");
  }

  // ── Open one subject ───────────────────────────────────────────────
  async function openSubject(i) {
    const a = assignments[i];
    if (!a) return;
    const id = ++loadId;
    openedIdx = String(i);
    $("assignSelect").value = openedIdx;
    EMS.unsaved = false;
    students = [];
    showError("");
    $("lockedAlert").style.display = "none";
    show("selectorCard", "marksSkeleton");

    const data = await post("fetch_marks", { exam_subject_id: a.exam_subject_id });
    if (id !== loadId) return;

    if (!data.ok) {
      if (/published|closed/i.test(data.msg || "")) {
        $("lockedAlertText").textContent = data.msg;
        $("lockedAlert").style.display = "flex";
        openedIdx = "";
        loadAssignments(); // the closed exam leaves the list
        return;
      }
      show("selectorCard");
      showError(data.msg || "Something went wrong.");
      return;
    }

    config   = data.config;
    students = data.students.map((s) => ({ ...s, mcq: s.mcq_raw, cq: s.cq_raw, absent: s.is_absent, saved: s.total_marks !== null, changed: false }));
    students.forEach(remember);

    renderScheme();
    if (!students.length) { show("selectorCard", "schemeCard", "marksEmptyRoster"); return; }

    $("rosterTitle").textContent = config.subject_name + " — " + classOf(config);
    $("rosterCountBadge").textContent = students.length + (students.length === 1 ? " student" : " students");
    renderTable();
    show("selectorCard", "schemeCard", "progressBarWrap", "rosterCard");
  }

  // ── Full marks, pass mark, kind of subject ─────────────────────────
  function renderScheme() {
    const c = config;
    const chip = (label, value) => '<div class="scheme-chip"><span class="sc-label">' + label + '</span><span class="sc-value">' + value + '</span></div>';
    let html = '<div class="scheme-exam-title">' + escapeHtml(c.exam_name) + '</div>' +
      '<div class="scheme-exam-sub">' + escapeHtml(classOf(c)) + ' &middot; ' + escapeHtml(c.subject_name) + (c.subject_code ? ' &middot; Code ' + escapeHtml(c.subject_code) : '') + '</div>';

    parts().forEach((p) => {
      html += chip(p.toUpperCase(), "out of " + c[p + "_full_marks"] + (c[p + "_convert_to"] ? " &rarr; " + c[p + "_convert_to"] : ""));
    });
    html += chip("Pass Mark", c.pass_percentage + "%");
    if (c.exam_date) html += chip("Exam Date", escapeHtml(c.exam_date));

    if (c.is_fourth_subject) {
      html += '<div class="scheme-note scheme-note-amber"><i class="fas fa-circle-info"></i><span>This is a <strong>4th subject</strong>. ' +
        'Good marks add to the GPA, and an F does not fail the student. Enter the marks as usual.</span></div>';
    }
    $("schemeRow").innerHTML = html;
  }

  // ── Table: one row for each student ────────────────────────────────
  function renderTable() {
    $("marksTableHead").innerHTML = "<th>Student</th>" +
      parts().map((p) => "<th>" + p.toUpperCase() + " <small>/ " + config[p + "_full_marks"] + "</small></th>").join("") +
      "<th>Absent</th><th>Total <small>/ " + fullTotal() + "</small></th><th>Grade</th>";

    $("marksTableBody").innerHTML = students.map((s, i) =>
      '<tr data-i="' + i + '"><td><div class="mk-student-cell"><img src="' + escapeHtml(s.photo_url) + '" class="mk-photo" alt="">' +
        '<div><div class="mk-student-name">' + escapeHtml(s.full_name) + '</div>' +
        '<div class="mk-student-meta">' + (s.roll_number ? 'Roll ' + s.roll_number + ' &middot; ' : '') + 'ID ' + escapeHtml(s.student_id) +
        (s.is_excluded ? ' &middot; <strong>Not in this exam</strong>' : '') + '</div></div></div></td>' +
      parts().map((p) => '<td class="mk-mark" data-label="' + p.toUpperCase() + ' / ' + config[p + "_full_marks"] + '">' +
        '<input type="number" inputmode="decimal" class="mk-input" data-part="' + p + '" min="0" max="' + config[p + "_full_marks"] + '" step="0.5" value="' + (s[p] ?? "") + '"' +
        ' aria-label="' + p.toUpperCase() + ' of ' + escapeHtml(s.full_name) + '"></td>').join("") +
      '<td data-label="Absent"><label class="mk-absent"><input type="checkbox"' + (s.absent ? " checked" : "") + ' aria-label="' + escapeHtml(s.full_name) + ' was absent"></label></td>' +
      '<td data-label="Total"><span class="mk-total-cell"></span></td><td data-label="Grade"><span class="mk-grade-badge"></span></td></tr>').join("");
    students.forEach((s, i) => refreshRow(i));
    updateProgress();
  }

  const rowOf = (i) => $("marksTableBody").rows[i];

  function refreshRow(i) {
    const s = students[i], row = rowOf(i), r = preview(s);
    row.classList.toggle("is-changed", s.changed);
    row.querySelectorAll(".mk-input").forEach((inp) => {
      inp.disabled = s.absent;
      inp.classList.toggle("mk-invalid", !s.absent && wrong(s, inp.dataset.part));
    });
    row.querySelector(".mk-total-cell").textContent = r ? (s.absent ? "Absent" : r.total) : "—";
    const badge = row.querySelector(".mk-grade-badge");
    badge.textContent = r ? r.grade : "—";
    badge.className = "mk-grade-badge" + (r ? (r.pass ? " g-pass" : " g-fail") : "");
  }

  function updateProgress() {
    const sit   = students.filter((s) => !s.is_excluded);
    const done  = sit.filter(preview).length;
    ["progressCount", "progressCountBottom"].forEach((id) => { $(id).textContent = done; });
    ["progressTotal", "progressTotalBottom"].forEach((id) => { $(id).textContent = sit.length; });
    $("progressFill").style.width = (sit.length ? Math.round(done / sit.length * 100) : 0) + "%";
    EMS.unsaved = students.some((s) => s.changed);
  }

  $("marksTableBody").addEventListener("input", (e) => {
    const i = +e.target.closest("tr").dataset.i, s = students[i];
    if (e.target.type === "checkbox") {
      s.absent = e.target.checked;
      // A wrong tap must not cost the typed marks: they come back when Absent is switched off.
      if (s.absent) { s.typed = { mcq: s.mcq, cq: s.cq }; s.mcq = s.cq = null; }
      else if (s.typed) { s.mcq = s.typed.mcq; s.cq = s.typed.cq; }
      rowOf(i).querySelectorAll(".mk-input").forEach((inp) => { inp.value = s[inp.dataset.part] ?? ""; });
    } else {
      // Letters in a number box read as empty: mark them as wrong, not as "no mark".
      s[e.target.dataset.part] = e.target.validity.badInput ? "?" : e.target.value;
    }
    s.changed = differs(s);
    refreshRow(i);
    updateProgress();
  });

  // Up and Down go to the student above or below. (In a number box they would change the mark.)
  $("marksTableBody").addEventListener("keydown", (e) => {
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || !e.target.matches(".mk-input")) return;
    e.preventDefault();
    const same = [...$("marksTableBody").querySelectorAll('.mk-input[data-part="' + e.target.dataset.part + '"]:not(:disabled)')];
    const next = same[same.indexOf(e.target) + (e.key === "ArrowDown" ? 1 : -1)];
    if (next) { next.focus(); next.select(); }
  });

  // Enter goes to the next box, and the mouse wheel must not change a mark.
  $("marksTableBody").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.matches(".mk-input")) return;
    e.preventDefault();
    const all = [...$("marksTableBody").querySelectorAll(".mk-input:not(:disabled)")];
    const next = all[all.indexOf(e.target) + 1];
    if (next) { next.focus(); next.select(); } else $("saveBtnBottom").focus();
  });
  $("marksTableBody").addEventListener("wheel", (e) => { if (e.target === document.activeElement) e.target.blur(); }, { passive: true });

  // ── Save the changed rows ──────────────────────────────────────────
  let isSaving = false;

  async function saveMarks() {
    if (isSaving || !students.length) return;
    const rows = students.filter((s) => s.changed);
    if (!rows.length) { showToast("info", "Nothing to Save", "You have not changed any marks."); return; }

    const bad = rows.find((s) => !s.absent && parts().some((p) => wrong(s, p)));
    if (bad) {
      const box = rowOf(students.indexOf(bad)).querySelector(".mk-invalid");
      box.scrollIntoView({ block: "center" });
      box.focus();
      showToast("danger", "Wrong Marks", "Check the marks of " + escapeHtml(bad.full_name) + ". Marks must be a number from 0 to the full marks.");
      return;
    }

    isSaving = true;
    const id = loadId, a = assignments[openedIdx], buttons = [$("saveBtnTop"), $("saveBtnBottom")];
    const boxes = $("marksTableBody").querySelectorAll("input");
    boxes.forEach((b) => { b.disabled = true; }); // nothing may change while saving
    buttons.forEach((b) => { b.disabled = true; b.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving…'; });

    const empty = (s) => !s.absent && parts().every((p) => blank(s[p]));
    const data = await post("save_marks", {
      exam_subject_id: a.exam_subject_id,
      records: JSON.stringify(rows.map((s) => ({
        enrollment_id: s.enrollment_id, absent: s.absent, clear: empty(s) && s.saved,
        mcq_raw: blank(s.mcq) ? null : s.mcq, cq_raw: blank(s.cq) ? null : s.cq,
      }))),
    });

    isSaving = false;
    buttons.forEach((b) => { b.disabled = false; b.innerHTML = '<i class="fas fa-floppy-disk"></i> Save Marks'; });
    if (id !== loadId) return;
    boxes.forEach((b) => { b.disabled = false; });

    if (data.ok) {
      const saved = new Set((data.results || []).map((r) => r.enrollment_id)), cleared = new Set(data.cleared || []);
      students.forEach((s) => {
        if (!saved.has(s.enrollment_id) && !cleared.has(s.enrollment_id)) return;
        s.saved = saved.has(s.enrollment_id);
        s.changed = false;
        remember(s);
      });
      a.entered_count = students.filter((s) => s.saved && !s.is_excluded).length;
      fillSelect();
    }
    students.forEach((s, i) => refreshRow(i));
    updateProgress();

    if (!data.ok) { showToast("danger", "Not Saved", escapeHtml(data.msg || "Something went wrong.")); return; }
    const left = students.filter((s) => s.changed).length;
    const more = left ? " " + left + (left === 1 ? " student has" : " students have") + " only one part filled, so it is not saved yet. Write 0 if a part has no marks." : "";
    if (!data.saved) { showToast(left ? "warning" : "info", left ? "Not Saved" : "Nothing to Save", left ? more.trim() : "All marks are already saved."); return; }
    showToast(left ? "warning" : "success", "Marks Saved", data.total_saved + (data.total_saved === 1 ? " student" : " students") + " saved for " + escapeHtml(data.subject_name) + "." + more);
  }

  $("saveBtnTop").addEventListener("click", saveMarks);
  $("saveBtnBottom").addEventListener("click", saveMarks);

  // ── Moving between subjects ────────────────────────────────────────
  $("pickList").addEventListener("click", (e) => {
    const b = e.target.closest(".mk-pick");
    if (b) openSubject(+b.dataset.i);
  });
  $("assignSelect").addEventListener("change", () => {
    if (EMS.mayLeave()) openSubject(+$("assignSelect").value);
    else $("assignSelect").value = openedIdx;
  });
  $("backBtn").addEventListener("click", () => {
    if (!EMS.mayLeave()) return;
    showError("");
    showPicks();
  });
  $("marksErrorRetry").addEventListener("click", () => {
    if (openedIdx !== "") openSubject(+openedIdx); else loadAssignments(true);
  });

  loadAssignments(true);
})();
