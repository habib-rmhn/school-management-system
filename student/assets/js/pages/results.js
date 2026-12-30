/* EMS student - results page. The open exam is kept in the address (#exam-12),
   so the phone's back button returns to the list. */
(function () {
  "use strict";
  const { esc, message, pdf, start } = window.StudentExams;
  let exams = [], box = null;

  const n = (v) => (v === null || v === undefined ? "-" : String(Math.round(v * 100) / 100));
  const place = (r) => r.position ? r.position + (["th", "st", "nd", "rd"][(r.position % 100 - 20) % 10] || ["th", "st", "nd", "rd"][r.position % 100] || "th") : "-";
  const tone = (grade) => grade === null ? "none" : grade === "F" ? "bad" : grade.startsWith("A") ? "good" : "mid";
  const status = (r) => r.passed
    ? '<span class="badge badge-green"><i class="fas fa-check"></i> Passed</span>'
    : '<span class="badge badge-red"><i class="fas fa-xmark"></i> Not passed</span>';

  const card = (ex) => {
    const r = ex.result;
    return '<a class="card rs-card" href="#exam-' + ex.exam_id + '">' +
      '<span class="rs-gpa ' + (r ? (r.passed ? "is-pass" : "is-fail") : "") + '"><b>' + (r ? r.gpa.toFixed(2) : "-") + "</b><small>GPA</small></span>" +
      '<span class="rs-card-text"><span class="ex-name">' + esc(ex.name) + "</span>" +
        (r ? '<span class="rs-card-line">' + status(r) + (r.position ? '<span class="ex-meta">Position ' + r.position + " of " + r.of + "</span>" : "") + "</span>"
           : '<span class="ex-meta">You have no marks in this exam.</span>') +
        '<span class="ex-meta">Published ' + esc(ex.published || "-") + "</span></span>" +
      '<i class="fas fa-chevron-right rs-go"></i></a>';
  };

  const subject = (s) => {
    const pct = s.total === null || !s.full ? 0 : Math.min(100, s.total / s.full * 100);
    const parts = [s.mcq === false ? "" : "MCQ " + n(s.mcq), s.cq === false ? "" : "Written " + n(s.cq)].filter(Boolean).join(", ");
    return '<li class="rs-sub t-' + tone(s.grade) + '">' +
      '<div class="rs-sub-name">' + esc(s.name) + (s.fourth ? ' <span class="badge badge-amber">4th subject</span>' : "") + "</div>" +
      (s.total === null
        ? '<div class="rs-sub-marks">No marks</div><div class="rs-grade">-</div>'
        : '<div class="rs-sub-marks"><b>' + n(s.total) + "</b> / " + n(s.full) + '</div><div class="rs-grade">' + esc(s.grade) + "</div>") +
      '<div class="rs-bar"><span style="width:' + pct + '%"></span></div>' +
      (s.total === null ? "" : '<div class="rs-sub-parts">' + parts + '</div><div class="rs-point">Point ' + s.point.toFixed(2) + "</div>") + "</li>";
  };

  const sheet = (ex) => {
    const r = ex.result, failed = ex.subjects.filter((s) => s.passed === false && !s.fourth).map((s) => s.name);
    const full = ex.subjects.reduce((sum, s) => sum + s.full, 0);
    const tile = (label, value) => '<div class="rs-tile"><b>' + value + "</b><span>" + label + "</span></div>";
    return '<div class="rs-tools"><a class="btn btn-outline" href="#"><i class="fas fa-arrow-left"></i> All exams</a>' +
        (r ? '<a class="btn btn-primary" href="' + pdf("marksheet", ex.exam_id) + '"><i class="fas fa-download"></i> Download marksheet</a>' : "") + "</div>" +
      '<div class="card"><div class="rs-top ' + (r ? (r.passed ? "is-pass" : "is-fail") : "") + '">' +
        '<div class="rs-top-name">' + esc(ex.name) + "</div>" +
        '<div class="rs-top-text">' + (!r ? "You have no marks in this exam. Ask your class teacher."
          : r.passed ? "Well done! You passed this exam."
          : failed.length ? "You did not pass in: " + esc(failed.join(", ")) + "." : "You did not pass this exam.") + "</div></div>" +
        (r ? '<div class="rs-tiles">' + tile("GPA", r.gpa.toFixed(2)) + tile("Grade", esc(r.grade)) +
             tile("Total marks", n(r.total) + '<small> / ' + n(full) + "</small>") + tile("Position", place(r) + "<small> of " + r.of + "</small>") + "</div>" : "") +
      "</div>" +
      '<div class="card"><div class="card-header"><div class="card-title"><i class="fas fa-list-check"></i> My marks</div></div>' +
        '<ul class="rs-list">' + ex.subjects.map(subject).join("") + "</ul></div>" +
      (ex.subjects.some((s) => s.fourth)
        ? '<p class="ex-note"><i class="fas fa-circle-info"></i> 4th subject: only the grade point above 2.00 is added to your GPA. You can not fail an exam because of it.</p>' : "");
  };

  function show() {
    if (!box) return;
    const id = (location.hash.match(/^#exam-(\d+)$/) || [])[1];
    const ex = exams.find((e) => String(e.exam_id) === id);
    box.innerHTML = ex ? sheet(ex)
      : exams.length ? '<div class="ex-grid">' + exams.map(card).join("") + "</div>"
      : message("fa-chart-simple", "No result is published for this class yet.");
    document.getElementById("emsMain")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", show);
  start("results", (data, body) => { exams = data.exams; box = body; show(); });
})();
