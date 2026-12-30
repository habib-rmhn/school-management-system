<?php
/**
 * EMS Student — Class Routine  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Shows the logged-in student's own weekly class schedule.
 * Data is loaded via AJAX (ajax/routine.php) — no page reload.
 *
 * Design notes for a rural Class 6–10 audience:
 *   - Desktop/tablet: a clean weekly grid (period rows × day cols)
 *   - Mobile: one day at a time as a big card list — a wide table
 *     squeezed onto a phone is unreadable for anyone, let alone a
 *     12-year-old. Day tabs let them swipe between days easily.
 *   - "Today" is always highlighted automatically so a student can
 *     find what's next at a glance without thinking.
 *   - If a student has been enrolled in more than one session
 *     (promoted classes), a simple dropdown lets them check a past
 *     class's routine too — defaults to their current active one.
 */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'Class Routine';
$activeNav = 'routine';

require_once __DIR__ . '/includes/student-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="rt-header">
  <div>
    <div class="rt-title"><i class="fas fa-calendar-week"></i> My Class Routine</div>
    <div class="rt-sub" id="rtSubLabel">Loading your schedule…</div>
  </div>
  <div class="rt-session-wrap" id="rtSessionWrap" style="display:none">
    <label class="rt-session-label" for="rtSessionSelect">Class / Session</label>
    <select id="rtSessionSelect" class="filter-select"></select>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING / ERROR / EMPTY STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="rtLoading" class="card">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading your class routine…</p>
  </div>
</div>

<div id="rtError" class="alert alert-danger" style="display:none"></div>

<div id="rtNoEnrollment" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>You don't have any class enrollment on record yet. Please contact your school admin office.</span>
</div>

<div id="rtEmpty" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-calendar-xmark"></i>
    <p>Your class routine hasn't been added by the school yet. Please check back later.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MAIN ROUTINE VIEW (hidden until data loads)
     ═══════════════════════════════════════════════════════════════ -->
<div id="rtContent" style="display:none">

  <!-- ── Today banner — quick glance ───────────────────────────── -->
  <div class="rt-today-banner" id="rtTodayBanner"></div>

  <!-- ── Mobile: Day tabs ───────────────────────────────────────── -->
  <div class="rt-day-tabs" id="rtDayTabs" role="tablist" aria-label="Choose a day"></div>

  <!-- ── Mobile: selected day's classes as cards ───────────────── -->
  <div class="rt-day-cards" id="rtDayCards"></div>

  <!-- ── Desktop: full weekly grid ──────────────────────────────── -->
  <div class="card rt-grid-card">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-table-cells"></i> Full Week View</div>
      <span class="badge badge-blue" id="rtClassBadge"></span>
    </div>
    <div class="table-wrap">
      <table class="ems-table rt-grid-table" id="rtGridTable">
        <thead><tr id="rtGridHead"></tr></thead>
        <tbody id="rtGridBody"></tbody>
      </table>
    </div>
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