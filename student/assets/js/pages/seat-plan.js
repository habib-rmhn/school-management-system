/* EMS student - exam room page */
(function () {
  "use strict";
  const { esc, message, start } = window.StudentExams;

  const row = (s) =>
    '<li class="er-row' + (s.when === "done" ? " is-done" : s.when ? " is-next" : "") + '">' +
      '<div class="er-date">' + (s.day ? "<b>" + esc(s.day) + "</b><span>" + esc(s.month) + "</span>" : "<span>No date</span>") + "</div>" +
      '<div class="er-what"><div class="er-subject">' + esc(s.name) + (s.when && s.when !== "done" ? ' <span class="badge badge-blue">' + s.when + "</span>" : "") + "</div>" +
        '<div class="ex-meta">' + esc([s.week, s.time].filter(Boolean).join(", ") || "Time not set yet") + "</div></div>" +
      '<div class="er-room">' + (s.room ? "<b>" + esc(s.room) + "</b>" + (s.place ? "<span>" + esc(s.place) + "</span>" : "") : "<span>Not decided yet</span>") + "</div>" +
    "</li>";

  const exam = (ex) =>
    '<div class="card"><div class="card-header"><div class="card-title"><i class="fas fa-file-pen"></i> ' + esc(ex.name) + "</div></div>" +
    (ex.excluded
      ? '<div class="card-body"><p class="ex-note is-red"><i class="fas fa-ban"></i> You are not registered for this exam. Please contact the school office.</p></div>'
      : '<ul class="er-list">' + ex.subjects.map(row).join("") + "</ul>") + "</div>";

  start("rooms", (data, body) => {
    const open = data.exams.filter((e) => !e.finished), done = data.exams.filter((e) => e.finished);
    body.innerHTML = (open.length ? open.map(exam).join("") : message("fa-door-open", "You have no upcoming exam.")) +
      (done.length ? '<details class="ex-done"><summary>Finished exams (' + done.length + ")</summary>" + done.map(exam).join("") + "</details>" : "");
  });
})();
