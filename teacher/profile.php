<?php
/**
 * EMS Teacher — My Profile  v1.0
 * ─────────────────────────────────────────────────────────────────
 * A teacher can self-service: their own profile photo, their own
 * phone/email, and their own password (via a popup modal). Identity
 * fields — full name, designation, joining date, username — stay
 * read-only here and can only be changed by the school admin, same
 * as every other identity-record rule in this system.
 *
 * All data loads via AJAX (ajax/profile.php) — no page reload.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = 'My Profile';
$activeNav  = 'profile';
$breadcrumb = ['My Profile'];

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title"><i class="fas fa-user" style="color:var(--primary);margin-right:8px"></i>My Profile</div>
      <div class="page-sub"><i class="fas fa-circle-info"></i> View and manage your account details</div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR STATE
     ═══════════════════════════════════════════════════════════════ -->
<div id="profileError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="profileErrorText">Something went wrong while loading your profile.</span>
  <button type="button" class="btn btn-sm btn-outline" id="profileErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING SKELETON
     ═══════════════════════════════════════════════════════════════ -->
<div id="profileSkeleton" class="card">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading your profile…</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MAIN CONTENT (hidden until loaded)
     ═══════════════════════════════════════════════════════════════ -->
<div id="profileContent" style="display:none">

  <!-- ── Profile hero card ─────────────────────────────────────────── -->
  <div class="card pf-hero-card">
    <div class="pf-hero">
      <div class="pf-photo-wrap">
        <img id="pfPhoto" class="pf-photo" alt="" style="display:none">
        <button type="button" class="pf-photo-edit-btn" id="pfPhotoEditBtn" title="Change photo" aria-label="Change photo">
          <i class="fas fa-camera"></i>
        </button>
        <input type="file" id="photoInput" accept="image/jpeg,image/png" style="display:none">
        <div class="pf-photo-uploading" id="pfPhotoUploading" style="display:none">
          <i class="fas fa-spinner fa-spin"></i>
        </div>
      </div>
      <div class="pf-hero-info">
        <div class="pf-name" id="pfName">—</div>
        <div class="pf-designation" id="pfDesignation">—</div>
        <div class="pf-badges">
          <span class="badge badge-green" id="pfActiveBadge"><i class="fas fa-circle"></i> Active</span>
          <span class="badge badge-gray" id="pfUsernameBadge">—</span>
        </div>
        <div class="pf-lastlogin" id="pfLastLogin"></div>
      </div>
    </div>
  </div>

  <div class="grid-2">

    <!-- ── Contact info (editable) ───────────────────────────────── -->
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="fas fa-address-card"></i> Contact Info</div>
      </div>
      <div class="card-body">
        <div class="alert alert-info" style="margin-bottom:18px">
          <i class="fas fa-circle-info"></i>
          <span>You can update your own phone and email here — the school uses them to reach you.</span>
        </div>
        <div class="form-group">
          <label class="form-label" for="phoneInput">Phone Number</label>
          <input type="text" id="phoneInput" class="form-control" placeholder="e.g. 01700000000">
          <div class="form-hint" id="phoneHint" style="display:none"></div>
        </div>
        <div class="form-group">
          <label class="form-label" for="emailInput">Email Address</label>
          <input type="email" id="emailInput" class="form-control" placeholder="e.g. you@example.com">
          <div class="form-hint" id="emailHint" style="display:none"></div>
        </div>
        <button type="button" class="btn btn-primary" id="saveContactBtn">
          <i class="fas fa-floppy-disk"></i> Save Changes
        </button>
      </div>
    </div>

    <!-- ── Account info (read-only) ──────────────────────────────── -->
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="fas fa-id-badge"></i> Account Info</div>
      </div>
      <div class="card-body">
        <div class="pf-info-grid">
          <div class="pf-info-item">
            <div class="pf-info-label">Full Name</div>
            <div class="pf-info-value" id="infoFullName">—</div>
          </div>
          <div class="pf-info-item">
            <div class="pf-info-label">Designation</div>
            <div class="pf-info-value" id="infoDesignation">—</div>
          </div>
          <div class="pf-info-item">
            <div class="pf-info-label">Username</div>
            <div class="pf-info-value" id="infoUsername">—</div>
          </div>
          <div class="pf-info-item">
            <div class="pf-info-label">Joining Date</div>
            <div class="pf-info-value" id="infoJoining">—</div>
          </div>
        </div>
        <div class="alert alert-warning" style="margin-top:18px;margin-bottom:0">
          <i class="fas fa-lock"></i>
          <span>These details are managed by your school admin. Contact the admin office to request a change.</span>
        </div>
      </div>
    </div>

  </div>

  <!-- ── Security ───────────────────────────────────────────────────── -->
  <div class="card">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-shield-halved"></i> Security</div>
    </div>
    <div class="card-body">
      <div class="pf-security-row">
        <div>
          <div class="pf-security-label">Password</div>
          <div class="pf-security-sub">Do not tell your password to anyone. Change it if someone else knows it.</div>
        </div>
        <button type="button" class="btn btn-outline" id="openPasswordModalBtn">
          <i class="fas fa-key"></i> Change Password
        </button>
      </div>
    </div>
  </div>

</div><!-- /#profileContent -->

<!-- ═══════════════════════════════════════════════════════════════
     CHANGE PASSWORD MODAL ROOT (built dynamically by JS)
     ═══════════════════════════════════════════════════════════════ -->
<div id="pwModalRoot"></div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<!-- CSRF token for AJAX requests -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php

require_once __DIR__ . '/includes/teacher-footer.php';
?>