<?php
/**
 * EMS Student — My Profile  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Shows the logged-in student's own profile (read-only — only the
 * school admin can edit personal details) and lets them change
 * their own password via a popup modal that requires their current
 * password first. Data loads via AJAX (ajax/profile.php) — no page
 * reload anywhere on this page.
 *
 * Design notes for a rural Class 6–10 audience:
 *   - Profile info is grouped into clearly labelled cards (Personal,
 *     Family, Contact, Academic) instead of one long list — easier
 *     to scan, easier to find one specific fact quickly.
 *   - Every field has a plain-language label and a fallback "Not
 *     provided" instead of an empty blank, so the page never looks
 *     broken when a field is genuinely empty in the database.
 *   - The password-change modal shows/hides each field individually
 *     (not one global toggle) so a student can double check what
 *     they typed without exposing all three fields at once.
 *   - Clear inline password rules (min 6 characters) shown up front
 *     rather than discovered only after a failed submit.
 */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'My Profile';
$activeNav = 'profile';

require_once __DIR__ . '/includes/student-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="pr-header">
  <div>
    <div class="pr-title"><i class="fas fa-user"></i> My Profile</div>
    <div class="pr-sub">View your information and manage your account</div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING / ERROR STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="prLoading" class="card">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading your profile…</p>
  </div>
</div>

<div id="prError" class="alert alert-danger" style="display:none"></div>

<!-- ═══════════════════════════════════════════════════════════════
     MAIN PROFILE VIEW (hidden until data loads)
     ═══════════════════════════════════════════════════════════════ -->
<div id="prContent" style="display:none">

  <!-- ── Identity banner ─────────────────────────────────────────── -->
  <div class="pr-id-banner">
    <img src="<?= h($avatarUrl) ?>" alt="My Photo" class="pr-id-photo">
    <div class="pr-id-text">
      <div class="pr-id-name" id="prName">—</div>
      <div class="pr-id-meta" id="prMeta">—</div>
      <div class="pr-id-badges" id="prBadges"></div>
    </div>
    <button type="button" class="btn btn-outline pr-change-pwd-btn" id="prOpenPwdModal">
      <i class="fas fa-key"></i> Change Password
    </button>
  </div>

  <!-- ── Info card grid ──────────────────────────────────────────── -->
  <div class="pr-info-grid">

    <div class="card pr-info-card">
      <div class="card-header">
        <div class="card-title"><i class="fas fa-id-card"></i> Personal Information</div>
      </div>
      <div class="card-body">
        <div class="pr-field"><span class="pr-field-label">Full Name</span><span class="pr-field-value" id="fName">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Student ID</span><span class="pr-field-value" id="fStudentId">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Date of Birth</span><span class="pr-field-value" id="fDob">—</span></div>
        <div class="pr-field"><span class="pr-field-label">SSC Batch</span><span class="pr-field-value" id="fSscBatch">—</span></div>
      </div>
    </div>

    <div class="card pr-info-card">
      <div class="card-header">
        <div class="card-title"><i class="fas fa-graduation-cap"></i> Academic Information</div>
      </div>
      <div class="card-body">
        <div class="pr-field"><span class="pr-field-label">Current Class</span><span class="pr-field-value" id="fClass">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Group</span><span class="pr-field-value" id="fGroup">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Session</span><span class="pr-field-value" id="fSession">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Roll Number</span><span class="pr-field-value" id="fRoll">—</span></div>
      </div>
    </div>

    <div class="card pr-info-card">
      <div class="card-header">
        <div class="card-title"><i class="fas fa-phone"></i> Contact Information</div>
      </div>
      <div class="card-body">
        <div class="pr-field"><span class="pr-field-label">Phone Number</span><span class="pr-field-value" id="fPhone">—</span></div>
        <div class="pr-field"><span class="pr-field-label">2nd Phone Number</span><span class="pr-field-value" id="fPhone2">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Email Address</span><span class="pr-field-value" id="fEmail">—</span></div>
        <div class="pr-field pr-field-full"><span class="pr-field-label">Address</span><span class="pr-field-value" id="fAddress">—</span></div>
      </div>
    </div>

    <div class="card pr-info-card">
      <div class="card-header">
        <div class="card-title"><i class="fas fa-people-roof"></i> Family Information</div>
      </div>
      <div class="card-body">
        <div class="pr-field"><span class="pr-field-label">Father's Name</span><span class="pr-field-value" id="fFather">—</span></div>
        <div class="pr-field"><span class="pr-field-label">Mother's Name</span><span class="pr-field-value" id="fMother">—</span></div>
      </div>
    </div>

  </div>

  <!-- ── Login info footer note ──────────────────────────────────── -->
  <div class="pr-login-note" id="prLoginNote"></div>

</div>

<!-- ═══════════════════════════════════════════════════════════════
     CHANGE PASSWORD MODAL
     ═══════════════════════════════════════════════════════════════ -->
<div class="ems-modal-overlay" id="pwdModal" role="dialog" aria-modal="true" aria-labelledby="pwdModalTitle">
  <div class="ems-modal pr-pwd-modal">
    <div class="ems-modal-icon pr-pwd-icon"><i class="fas fa-key"></i></div>
    <div class="ems-modal-title" id="pwdModalTitle">Change Password</div>
    <div class="ems-modal-text">Enter your current password and choose a new one.</div>

    <form id="pwdForm" class="pr-pwd-form" novalidate>

      <div class="pr-pwd-alert" id="pwdAlert" style="display:none"></div>

      <div class="pr-pwd-group">
        <label class="pr-pwd-label" for="pwdCurrent">Current Password</label>
        <div class="pr-pwd-input-wrap">
          <input type="password" id="pwdCurrent" class="pr-pwd-input" autocomplete="current-password" placeholder="Enter current password">
          <button type="button" class="pr-pwd-toggle" data-target="pwdCurrent" aria-label="Show password"><i class="fas fa-eye"></i></button>
        </div>
      </div>

      <div class="pr-pwd-group">
        <label class="pr-pwd-label" for="pwdNew">New Password</label>
        <div class="pr-pwd-input-wrap">
          <input type="password" id="pwdNew" class="pr-pwd-input" autocomplete="new-password" placeholder="At least 6 characters">
          <button type="button" class="pr-pwd-toggle" data-target="pwdNew" aria-label="Show password"><i class="fas fa-eye"></i></button>
        </div>
        <div class="pr-pwd-hint"><i class="fas fa-circle-info"></i> Must be at least 6 characters</div>
      </div>

      <div class="pr-pwd-group">
        <label class="pr-pwd-label" for="pwdConfirm">Confirm New Password</label>
        <div class="pr-pwd-input-wrap">
          <input type="password" id="pwdConfirm" class="pr-pwd-input" autocomplete="new-password" placeholder="Re-enter new password">
          <button type="button" class="pr-pwd-toggle" data-target="pwdConfirm" aria-label="Show password"><i class="fas fa-eye"></i></button>
        </div>
      </div>

      <div class="ems-modal-actions">
        <button type="button" class="btn btn-outline" id="pwdCancelBtn">Cancel</button>
        <button type="submit" class="btn btn-primary" id="pwdSubmitBtn">
          <i class="fas fa-check"></i> Update Password
        </button>
      </div>
    </form>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<!-- CSRF token for AJAX requests (matches admin panel convention) -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php

require_once __DIR__ . '/includes/student-footer.php';
?>