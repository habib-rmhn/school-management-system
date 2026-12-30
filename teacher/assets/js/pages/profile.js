/* EMS teacher - profile page */
(function () {
  "use strict";

  const AJAX_URL = EMS.base + "/teacher/ajax/profile";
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

  // Multipart upload needs its own fetch — URLSearchParams can't carry files.
  async function postFile(action, file) {
    const fd = new FormData();
    fd.append("action", action);
    fd.append("csrf_token", csrfToken);
    fd.append("photo", file);
    let res, data;
    try {
      res  = await fetch(AJAX_URL, { method: "POST", body: fd, credentials: "same-origin" });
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

  function setPhoto(url) {
    // The big photo, the sidebar and the top bar change together.
    document.querySelectorAll("#pfPhoto, .sp-photo, .topbar-avatar-link img").forEach((el) => { el.src = url; });
    $("pfPhoto").style.display = "";
  }

  // ── Load profile ─────────────────────────────────────────────────────
  async function loadProfile() {
    $("profileSkeleton").style.display = "";
    $("profileContent").style.display = "none";
    $("profileError").style.display = "none";

    const data = await post("fetch_profile", {});

    $("profileSkeleton").style.display = "none";

    if (!data) {
      $("profileErrorText").textContent = "Could not reach the server. Please check your connection.";
      $("profileError").style.display = "flex";
      return;
    }
    if (!data.ok) {
      $("profileErrorText").textContent = data.msg || "Something went wrong.";
      $("profileError").style.display = "flex";
      return;
    }

    const p = data.profile;
    $("pfName").textContent = p.full_name || "—";
    $("pfDesignation").textContent = p.designation || "Teacher";
    $("pfUsernameBadge").innerHTML = '<i class="fas fa-user"></i> ' + escapeHtml(p.username);
    $("pfActiveBadge").style.display = p.is_active ? "" : "none";
    $("pfLastLogin").textContent = p.last_login ? "Last login: " + p.last_login : "";

    setPhoto(p.photo_url);

    $("phoneInput").value = p.phone || "";
    $("emailInput").value = p.email || "";

    $("infoFullName").textContent   = p.full_name || "—";
    $("infoDesignation").textContent = p.designation || "—";
    $("infoUsername").textContent   = p.username || "—";
    $("infoJoining").textContent    = p.joining_date || "—";

    $("profileContent").style.display = "";
  }

  // ── Photo upload ──────────────────────────────────────────────────────
  $("pfPhotoEditBtn").addEventListener("click", () => $("photoInput").click());

  $("photoInput").addEventListener("change", async () => {
    const file = $("photoInput").files[0];
    if (!file) return;

    if (!["image/jpeg", "image/png"].includes(file.type)) {
      if (window.showToast) window.showToast("danger", "Invalid File", "Only JPG and PNG photos are allowed.");
      $("photoInput").value = "";
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      if (window.showToast) window.showToast("danger", "File Too Large", "Photo must be smaller than 3MB.");
      $("photoInput").value = "";
      return;
    }

    $("pfPhotoUploading").style.display = "flex";
    const data = await postFile("upload_photo", file);
    $("pfPhotoUploading").style.display = "none";
    $("photoInput").value = "";

    if (!data || !data.ok) {
      if (window.showToast) window.showToast("danger", "Upload Failed", (data && data.msg) || "Could not reach the server. Please try again.");
      return;
    }

    setPhoto(data.photo_url);
    if (window.showToast) window.showToast("success", "Photo Updated", "Your profile photo has been changed.");
  });

  // ── Contact info save ───────────────────────────────────────────────
  $("saveContactBtn").addEventListener("click", async () => {
    const btn = $("saveContactBtn");
    const phone = $("phoneInput").value.trim();
    const email = $("emailInput").value.trim();

    $("phoneHint").style.display = "none";
    $("emailHint").style.display = "none";

    btn.disabled = true;
    const origHtml = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving…';

    const data = await post("update_contact", { phone, email });

    btn.disabled = false;
    btn.innerHTML = origHtml;

    if (!data) {
      if (window.showToast) window.showToast("danger", "Save Failed", "Could not reach the server. Please try again.");
      return;
    }
    if (!data.ok) {
      const msg = data.msg || "Something went wrong.";
      if (msg.toLowerCase().includes("phone")) {
        $("phoneHint").textContent = msg; $("phoneHint").style.display = "block";
      } else if (msg.toLowerCase().includes("email")) {
        $("emailHint").textContent = msg; $("emailHint").style.display = "block";
      }
      if (window.showToast) window.showToast("danger", "Save Failed", msg);
      return;
    }

    if (window.showToast) window.showToast("success", "Contact Info Updated", "Your phone and email have been saved.");
  });

  // ── Change Password modal ───────────────────────────────────────────
  function openPasswordModal() {
    const root = $("pwModalRoot");
    root.innerHTML =
      '<div class="pw-modal-bd" id="pwModalBd" role="dialog" aria-modal="true" aria-labelledby="pwModalTitle">' +
        '<div class="pw-modal">' +
          '<div class="pw-modal-header">' +
            '<button type="button" class="pw-modal-close" id="pwModalClose" aria-label="Close"><i class="fas fa-xmark"></i></button>' +
            '<div class="pw-modal-icon"><i class="fas fa-key"></i></div>' +
            '<div class="pw-modal-title" id="pwModalTitle">Change Password</div>' +
            '<div class="pw-modal-sub">Keep your account secure</div>' +
          '</div>' +
          '<div class="pw-modal-body">' +
            '<div class="pw-server-error" id="pwServerError"><i class="fas fa-circle-exclamation"></i><span id="pwServerErrorText"></span></div>' +

            '<div class="pw-field">' +
              '<label for="pwCurrent">Current Password</label>' +
              '<div class="pw-input-wrap"><input type="password" id="pwCurrent" autocomplete="current-password">' +
                '<button type="button" class="pw-toggle" data-target="pwCurrent"><i class="fas fa-eye"></i></button></div>' +
            '</div>' +

            '<div class="pw-field">' +
              '<label for="pwNew">New Password</label>' +
              '<div class="pw-input-wrap"><input type="password" id="pwNew" autocomplete="new-password">' +
                '<button type="button" class="pw-toggle" data-target="pwNew"><i class="fas fa-eye"></i></button></div>' +
              '<div class="pw-checklist">' +
                '<div class="pw-check-item" id="chkLen"><i class="fas fa-circle"></i> At least 8 characters</div>' +
                '<div class="pw-check-item" id="chkLetter"><i class="fas fa-circle"></i> Contains a letter</div>' +
                '<div class="pw-check-item" id="chkNumber"><i class="fas fa-circle"></i> Contains a number</div>' +
              '</div>' +
            '</div>' +

            '<div class="pw-field">' +
              '<label for="pwConfirm">Confirm New Password</label>' +
              '<div class="pw-input-wrap"><input type="password" id="pwConfirm" autocomplete="new-password">' +
                '<button type="button" class="pw-toggle" data-target="pwConfirm"><i class="fas fa-eye"></i></button></div>' +
              '<div class="pw-match-msg" id="pwMatchMsg"></div>' +
            '</div>' +
          '</div>' +
          '<div class="pw-modal-actions">' +
            '<button type="button" class="btn btn-outline" id="pwCancelBtn">Cancel</button>' +
            '<button type="button" class="btn btn-primary" id="pwSubmitBtn" disabled><i class="fas fa-key"></i> Update Password</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    const bd = $("pwModalBd");
    setTimeout(() => { $("pwCurrent")?.focus(); }, 60);

    const onKey = (e) => { if (e.key === "Escape") closeModal(); };
    function closeModal() {
      document.removeEventListener("keydown", onKey);
      bd.classList.add("pw-closing");
      setTimeout(() => { root.innerHTML = ""; }, 200);
    }
    $("pwModalClose").addEventListener("click", closeModal);
    $("pwCancelBtn").addEventListener("click", closeModal);
    bd.addEventListener("click", (e) => { if (e.target === bd) closeModal(); });
    document.addEventListener("keydown", onKey);

    // Show/hide password toggles
    root.querySelectorAll(".pw-toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $(btn.dataset.target);
        const icon = btn.querySelector("i");
        const isText = input.type === "text";
        input.type = isText ? "password" : "text";
        icon.className = isText ? "fas fa-eye" : "fas fa-eye-slash";
      });
    });

    // Live requirement checklist
    function updateChecklist() {
      const val = $("pwNew").value;
      const lenOk = val.length >= 8;
      const letterOk = /[A-Za-z]/.test(val);
      const numberOk = /[0-9]/.test(val);
      $("chkLen").classList.toggle("met", lenOk);
      $("chkLetter").classList.toggle("met", letterOk);
      $("chkNumber").classList.toggle("met", numberOk);
      updateMatchAndSubmit();
      return lenOk && letterOk && numberOk;
    }

    function updateMatchAndSubmit() {
      const newVal = $("pwNew").value;
      const confirmVal = $("pwConfirm").value;
      const msgEl = $("pwMatchMsg");
      const reqOk = $("pwNew").value.length >= 8 && /[A-Za-z]/.test(newVal) && /[0-9]/.test(newVal);

      if (confirmVal.length === 0) {
        msgEl.classList.remove("show", "ok", "bad");
      } else if (newVal === confirmVal) {
        msgEl.textContent = "Passwords match";
        msgEl.className = "pw-match-msg show ok";
      } else {
        msgEl.textContent = "Passwords do not match";
        msgEl.className = "pw-match-msg show bad";
      }

      const matchOk = confirmVal.length > 0 && newVal === confirmVal;
      const currentOk = $("pwCurrent").value.length > 0;
      $("pwSubmitBtn").disabled = !(reqOk && matchOk && currentOk);
    }

    $("pwNew").addEventListener("input", updateChecklist);
    $("pwConfirm").addEventListener("input", updateMatchAndSubmit);
    $("pwCurrent").addEventListener("input", updateMatchAndSubmit);

    root.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) $("pwSubmitBtn")?.click(); });

    // Submit
    $("pwSubmitBtn").addEventListener("click", async () => {
      const btn = $("pwSubmitBtn");
      $("pwServerError").classList.remove("show");
      $("pwCurrent").classList.remove("pw-invalid");

      btn.disabled = true;
      const origHtml = btn.innerHTML;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Updating…';

      const data = await post("change_password", {
        current_password: $("pwCurrent").value,
        new_password: $("pwNew").value,
        confirm_password: $("pwConfirm").value,
      });

      btn.disabled = false;
      btn.innerHTML = origHtml;

      if (!data) {
        $("pwServerErrorText").textContent = "Could not reach the server. Please check your connection.";
        $("pwServerError").classList.add("show");
        return;
      }
      if (!data.ok) {
        $("pwServerErrorText").textContent = data.msg || "Something went wrong.";
        $("pwServerError").classList.add("show");
        if ((data.msg || "").toLowerCase().includes("current password")) {
          $("pwCurrent").classList.add("pw-invalid");
        }
        return;
      }

      closeModal();
      if (window.showToast) window.showToast("success", "Password Changed", "Your password has been updated successfully.");
    });
  }

  $("openPasswordModalBtn").addEventListener("click", openPasswordModal);

  $("profileErrorRetry").addEventListener("click", loadProfile);

  // ── Initial load ──────────────────────────────────────────────────────
  loadProfile();

})();
