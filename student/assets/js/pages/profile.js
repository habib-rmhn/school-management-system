/* EMS student - profile page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/student/ajax/profile";
  function getToken() { return document.getElementById("csrfToken")?.value || ""; }
  let csrfToken = getToken();

  const $ = (id) => document.getElementById(id);
  const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  async function post(action, extra) {
    const body = new URLSearchParams({ action, csrf_token: csrfToken, ...(extra || {}) });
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
    ["prLoading","prError","prContent"].forEach(elId => {
      const el = $(elId);
      if (el) el.style.display = (elId === id) ? "" : "none";
    });
  }

  function showError(msg) {
    EMS.failed($("prError"), msg, loadProfile);
    showOnly("prError");
  }

  function fmtDate(d) {
    if (!d) return null;
    return new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day:"numeric", month:"long", year:"numeric" });
  }

  function setField(id, value, emptyText) {
    const el = $(id);
    if (value === null || value === undefined || value === "") {
      el.textContent = emptyText || "Not provided";
      el.classList.add("is-empty");
    } else {
      el.textContent = value;
      el.classList.remove("is-empty");
    }
  }

  // ── Load profile ────────────────────────────────────────────────
  async function loadProfile() {
    showOnly("prLoading");
    const data = await post("fetch_profile", {});
    if (!data || !data.ok) { showError((data && data.msg) || "Something went wrong."); return; }

    renderProfile(data.profile, data.enrollment);
    showOnly("prContent");
  }

  function renderProfile(p, enroll) {
    $("prName").textContent = p.full_name;
    $("prMeta").textContent = "Student ID: " + p.student_id;

    const badges = [];
    if (enroll) {
      badges.push(enroll.class_label);
      if (enroll.group_name) badges.push(enroll.group_name);
      badges.push("Session " + enroll.session_year);
      if (enroll.status !== "active") badges.push("Not a current class");
    }
    $("prBadges").innerHTML = badges.map(b => '<span class="pr-id-badge">' + escapeHtml(b) + '</span>').join("");

    setField("fName", p.full_name);
    setField("fStudentId", p.student_id);
    setField("fDob", fmtDate(p.date_of_birth));
    setField("fSscBatch", p.ssc_batch);

    if (enroll) {
      setField("fClass", enroll.class_label);
      setField("fGroup", enroll.group_name, "No group");
      setField("fSession", enroll.session_year ? "Session " + enroll.session_year : null);
      setField("fRoll", enroll.roll_number);
    } else {
      setField("fClass", null, "No class enrollment on record");
      setField("fGroup", null);
      setField("fSession", null);
      setField("fRoll", null);
    }

    setField("fPhone", p.phone);
    setField("fPhone2", p.phone2);
    setField("fEmail", p.email);
    setField("fAddress", p.address);
    setField("fFather", p.father_name);
    setField("fMother", p.mother_name);

    const loginNote = $("prLoginNote");
    if (p.last_login) {
      const dt = new Date(p.last_login.replace(" ", "T"));
      loginNote.textContent = "Last login: " + dt.toLocaleDateString("en-GB", { day:"numeric", month:"short", year:"numeric" }) +
        " at " + dt.toLocaleTimeString("en-US", { hour:"numeric", minute:"2-digit" });
    } else {
      loginNote.textContent = "";
    }
  }

  // ── Password modal open/close ───────────────────────────────────
  const pwdModal  = $("pwdModal");
  const pwdForm   = $("pwdForm");
  const pwdAlert  = $("pwdAlert");
  const pwdSubmit = $("pwdSubmitBtn");

  function openPwdModal() {
    pwdForm.reset();
    pwdAlert.style.display = "none";
    document.querySelectorAll(".pr-pwd-input").forEach(i => i.classList.remove("is-invalid"));
    pwdModal.classList.add("show");
    setTimeout(() => $("pwdCurrent").focus(), 50);
  }
  function closePwdModal() {
    pwdModal.classList.remove("show");
  }

  $("prOpenPwdModal").addEventListener("click", openPwdModal);
  $("pwdCancelBtn").addEventListener("click", closePwdModal);
  pwdModal.addEventListener("click", (e) => { if (e.target === pwdModal) closePwdModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pwdModal.classList.contains("show")) closePwdModal(); });

  // ── Password show/hide toggles ──────────────────────────────────
  document.querySelectorAll(".pr-pwd-toggle").forEach(btn => {
    btn.addEventListener("click", () => {
      const input = $(btn.dataset.target);
      const isText = input.type === "text";
      input.type = isText ? "password" : "text";
      btn.innerHTML = isText ? '<i class="fas fa-eye"></i>' : '<i class="fas fa-eye-slash"></i>';
    });
  });

  function showPwdAlert(msg, isSuccess) {
    pwdAlert.style.display = "flex";
    pwdAlert.className = "pr-pwd-alert " + (isSuccess ? "is-success" : "is-error");
    pwdAlert.innerHTML = '<i class="fas ' + (isSuccess ? "fa-circle-check" : "fa-circle-exclamation") + '"></i><span>' + escapeHtml(msg) + '</span>';
  }

  // ── Submit password change ──────────────────────────────────────
  pwdForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const current = $("pwdCurrent").value;
    const next    = $("pwdNew").value;
    const confirm = $("pwdConfirm").value;

    document.querySelectorAll(".pr-pwd-input").forEach(i => i.classList.remove("is-invalid"));

    if (!current) { showPwdAlert("Please enter your current password.", false); $("pwdCurrent").classList.add("is-invalid"); return; }
    if (next.length < 6) { showPwdAlert("New password must be at least 6 characters.", false); $("pwdNew").classList.add("is-invalid"); return; }
    if (next !== confirm) { showPwdAlert("New password and confirmation do not match.", false); $("pwdConfirm").classList.add("is-invalid"); return; }
    if (next === current) { showPwdAlert("New password must be different from your current password.", false); $("pwdNew").classList.add("is-invalid"); return; }

    pwdSubmit.disabled = true;
    pwdSubmit.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Updating…';

    const data = await post("change_password", {
      current_password: current,
      new_password: next,
      confirm_password: confirm,
    });

    pwdSubmit.disabled = false;
    pwdSubmit.innerHTML = '<i class="fas fa-check"></i> Update Password';

    if (!data) { showPwdAlert("Could not reach the server. Please check your connection.", false); return; }

    if (!data.ok) {
      showPwdAlert(data.msg || "Something went wrong.", false);
      if (/current password/i.test(data.msg || "")) $("pwdCurrent").classList.add("is-invalid");
      return;
    }

    showPwdAlert(data.msg || "Password updated successfully.", true);
    pwdForm.reset();
    setTimeout(closePwdModal, 1600);
  });

  loadProfile();
})();
