<?php
/**
 * EMS Teacher — Student List  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Read-only view of student info for any class the teacher teaches.
 * Per spec, teachers can VIEW student info but never edit it here —
 * editing student records is Admin-only. Tapping a student opens a
 * detail panel with their full profile (contact info, parents,
 * address) without leaving the list.
 *
 * All data loads via AJAX (ajax/students.php) — no page reload.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = 'Student List';
$activeNav  = 'students';
$breadcrumb = ['Student List'];

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title"><i class="fas fa-users" style="color:var(--primary);margin-right:8px"></i>Student List</div>
      <div class="page-sub"><i class="fas fa-circle-info"></i> View student information for your classes</div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR / NO-SESSION / NO-CLASSES STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="stError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="stErrorText">Something went wrong.</span>
  <button type="button" class="btn btn-sm btn-outline" id="stErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<div id="noSessionAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>There's no active academic session set right now. Please contact your school admin office.</span>
</div>

<div id="noClassesAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>You haven't been assigned to any class yet. Please contact your school admin office.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     SUMMARY STRIP
     ═══════════════════════════════════════════════════════════════ -->
<div class="st-summary" id="summaryStrip">
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Classes Assigned</div>
  </div>
  <div class="ts-divider"></div>
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Total Students</div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     CLASS SELECTOR + SEARCH
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="selectorCard">
  <div class="card-body">
    <div class="st-toolbar">
      <div class="form-group st-tb-field">
        <label class="form-label" for="classSelect">Class</label>
        <select id="classSelect" class="form-control" disabled>
          <option value="">Loading your classes…</option>
        </select>
      </div>
      <div class="form-group st-tb-field">
        <label class="form-label" for="searchInput">Search</label>
        <div class="st-search-wrap">
          <i class="fas fa-magnifying-glass"></i>
          <input type="text" id="searchInput" class="form-control" placeholder="Name, roll, ID or phone…" disabled>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PROMPT (before any class is chosen)
     ═══════════════════════════════════════════════════════════════ -->
<div id="stPrompt" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-hand-pointer"></i>
    <h3>Choose a class to begin</h3>
    <p>Pick a class above, and your student list will load automatically.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING SKELETON
     ═══════════════════════════════════════════════════════════════ -->
<div id="stSkeleton" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading student list…</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     EMPTY STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="stEmptyRoster" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-user-slash"></i>
    <h3>No students in this class</h3>
    <p>There are no active students enrolled in this class for the current session.</p>
  </div>
</div>

<div id="stNoResults" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-magnifying-glass"></i>
    <h3>No matches found</h3>
    <p>Try a different name, roll, ID or phone number.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     STUDENT LIST
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="rosterCard" style="display:none">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-users"></i> <span id="rosterTitle">Student List</span></div>
    <span class="badge badge-green" id="rosterCountBadge"></span>
  </div>
  <div class="table-wrap">
    <table class="ems-table st-table" id="studentTable">
      <thead>
        <tr>
          <th>Student</th>
          <th>Roll</th>
          <th>Father's Name</th>
          <th>Phone</th>
          <th></th>
        </tr>
      </thead>
      <tbody id="studentTableBody"></tbody>
    </table>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     STUDENT DETAIL MODAL  (built dynamically by JS, container here)
     ═══════════════════════════════════════════════════════════════ -->
<div id="studentModalRoot"></div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<?php
// Reuse the same CSRF token input pattern established across the portal.
?>
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php

require_once __DIR__ . '/includes/teacher-footer.php';
?>