/* EMS student - shared by the results, admit card and exam room pages */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);

  window.StudentExams = {
    esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"),

    /* Big icon + one sentence, for "nothing here" and errors. */
    message: (icon, text, extra) =>
      '<div class="card"><div class="empty-state"><i class="fas ' + icon + '"></i><p>' + StudentExams.esc(text) + "</p>" + (extra || "") + "</div></div>",

    /* Address of a PDF for the chosen class. */
    pdf: (type, examId) => EMS.base + "/student/pdf/" + type + "?enrollment_id=" + $("exClass").value + "&exam_id=" + examId,

    /* Loads `action` for the chosen class and gives the answer to render(data). */
    start(action, render) {
      const body = $("exBody"), select = $("exClass");
      if (!body) return;
      let request = 0;
      const load = async () => {
        const mine = ++request;
        body.innerHTML = StudentExams.message("fa-spinner fa-spin", "Loading...");
        const form = new URLSearchParams({ action, enrollment_id: select.value, csrf_token: $("csrfToken").value });
        const res = await fetch(EMS.base + "/student/ajax/exams", { method: "POST", body: form, credentials: "same-origin" });
        const data = await res.json().catch(() => ({ ok: false, msg: "The server had a problem. Please try again." }));
        if (mine !== request) return;          // another class was chosen meanwhile
        if (data.ok) { render(data, body); return; }
        body.innerHTML = StudentExams.message("fa-triangle-exclamation", data.msg, '<button type="button" class="btn btn-primary ex-retry"><i class="fas fa-rotate-right"></i> Try again</button>');
        body.querySelector(".ex-retry").onclick = load;
      };
      select.addEventListener("change", () => { if (location.hash) history.replaceState(null, "", location.pathname); load(); });
      load();
    }
  };
})();
