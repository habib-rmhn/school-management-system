<?php
/**
 * EMS Teacher — My Routine  v1.0
 * ─────────────────────────────────────────────────────────────────
 * The teacher's own combined weekly timetable across every class and
 * subject they teach — the full-week reference view. (For "what am I
 * doing right now", see today.php instead — that page owns the live
 * Now/Next banner; this page is a calm, scannable week-at-a-glance.)
 *
 * Desktop/tablet : a clean period-rows × day-columns grid.
 * Mobile         : day tabs + one day's classes as big cards — a
 *                  6-column table squeezed onto a phone helps no one.
 *
 * All data loads via AJAX (ajax/routine.php) — no page reload.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = 'My Routine';
$activeNav  = 'routine';
$breadcrumb = ['My Routine'];

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title"><i class="fas fa-calendar-week" style="color:var(--primary);margin-right:8px"></i>My Routine</div>
      <div class="page-sub" id="routineSub">
        <i class="fas fa-circle-info"></i> Loading your weekly schedule…
      </div>
    </div>
    <div class="page-actions">
      <a href="<?= BASE_URL ?>/teacher/today" class="btn btn-outline">
        <i class="fas fa-sun"></i> Today's Classes
      </a>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR / NO-SESSION STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="routineError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="routineErrorText">Something went wrong while loading your routine.</span>
  <button type="button" class="btn btn-sm btn-outline" id="routineErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<div id="noSessionAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>There's no active academic session set right now. Please contact your school admin office.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     SUMMARY STRIP
     ═══════════════════════════════════════════════════════════════ -->
<div class="today-summary" id="summaryStrip">
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Periods / Week</div>
  </div>
  <div class="ts-divider"></div>
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Classes You Teach</div>
  </div>
  <div class="ts-divider"></div>
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Subjects</div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING SKELETON  (shown until first successful fetch)
     ═══════════════════════════════════════════════════════════════ -->
<div id="trSkeleton" class="card">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading your class routine…</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     EMPTY STATE (no slots at all)
     ═══════════════════════════════════════════════════════════════ -->
<div id="trEmpty" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-calendar-xmark"></i>
    <h3>No routine has been added yet</h3>
    <p>Your school admin hasn't scheduled any classes for you this session. Check back later.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MAIN ROUTINE VIEW (hidden until data loads)
     ═══════════════════════════════════════════════════════════════ -->
<div id="trContent" style="display:none">

  <!-- ── Mobile: Day tabs ───────────────────────────────────────── -->
  <div class="tr-day-tabs" id="trDayTabs" role="tablist" aria-label="Choose a day"></div>

  <!-- ── Mobile: selected day's classes as cards ───────────────── -->
  <div class="tr-day-cards" id="trDayCards"></div>

  <!-- ── Desktop: full weekly grid ──────────────────────────────── -->
  <div class="card tr-grid-card">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-table-cells"></i> Full Week View</div>
      <span class="badge badge-green" id="trWeekBadge"></span>
    </div>
    <div class="table-wrap">
      <table class="ems-table tr-grid-table" id="trGridTable">
        <thead><tr id="trGridHead"></tr></thead>
        <tbody id="trGridBody"></tbody>
      </table>
    </div>
  </div>

</div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<!-- CSRF token for AJAX requests -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php

require_once __DIR__ . '/includes/teacher-footer.php';
?>