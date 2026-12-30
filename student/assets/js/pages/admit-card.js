/* EMS student - admit card page */
(function () {
  "use strict";
  const { esc, message, pdf, start } = window.StudentExams;

  const card = (ex) => {
    const dates = ex.first ? (ex.first === ex.last ? ex.first : ex.first + " to " + ex.last) : "Dates are not set yet";
    const foot = {
      ready: '<a class="btn btn-primary btn-full" href="' + pdf("admit-card", ex.exam_id) + '"><i class="fas fa-download"></i> Download admit card</a>' +
             (ex.rooms ? "" : '<p class="ex-note"><i class="fas fa-circle-info"></i> Exam rooms are not decided yet. Download again later to see your room.</p>'),
      fees: '<p class="ex-note is-red"><i class="fas fa-lock"></i> Locked until your fees are paid.</p>',
      excluded: '<p class="ex-note is-red"><i class="fas fa-ban"></i> You are not registered for this exam. Please contact the school office.</p>',
      finished: '<p class="ex-note"><i class="fas fa-circle-check"></i> This exam is finished.</p>'
    }[ex.state];
    return '<div class="card ex-card"><div class="ex-name">' + esc(ex.name) + "</div>" +
      '<div class="ex-meta"><i class="fas fa-calendar"></i> ' + esc(dates) + "</div>" +
      '<div class="ex-meta"><i class="fas fa-book"></i> ' + ex.subjects + " subjects</div>" + foot + "</div>";
  };

  start("admit_cards", (data, body) => {
    if (!data.exams.length) { body.innerHTML = message("fa-id-card", "There is no exam for this class yet."); return; }
    const open = data.exams.filter((e) => e.state !== "finished"), done = data.exams.filter((e) => e.state === "finished");
    body.innerHTML =
      (data.balance > 0 && open.length
        ? '<div class="alert alert-danger mb-3"><i class="fas fa-money-bill-wave"></i><span>You have <strong>৳' +
          Number(data.balance).toLocaleString("en-IN") + "</strong> of unpaid fees. Pay it at the school office to get your admit card. " +
          '<a class="ex-link" href="' + EMS.base + '/student/payments">See my fees</a></span></div>' : "") +
      (open.length ? '<div class="ex-grid">' + open.map(card).join("") + "</div>" : message("fa-id-card", "You have no upcoming exam.")) +
      (done.length ? '<details class="ex-done"><summary>Finished exams (' + done.length + ")</summary><div class=\"ex-grid\">" + done.map(card).join("") + "</div></details>" : "");
  });
})();
