<?php
/**
 * EMS Student — My Attendance  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Shows the logged-in student's own attendance as a simple monthly
 * calendar. Data is loaded via AJAX (ajax/attendance.php) — no page
 * reload when changing months or class sessions.
 *
 * Design notes for a rural Class 6–10 audience:
 *   - A calendar is the most universally understood way to show
 *     "which days was I here" — no table headers to parse, no
 *     jargon. Green day = present, red = absent, amber = late,
 *     grey = no school record for that day (weekend/holiday/future).
 *   - Big month navigation arrows + a "This Month" button so a
 *     student never gets lost browsing past months.
 *   - Two simple stat cards up top: this month's % and overall %
 *     for the whole class session — answers the question a student
 *     actually has ("am I doing okay?") without making them count.
 *   - If a student has multiple enrollments (promoted classes), a
 *     dropdown lets them check a past class's attendance too.
 */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'My Attendance';
$activeNav = 'attendance';

require_once __DIR__ . '/includes/student-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="at-header">
  <div>
    <div class="at-title"><i class="fas fa-calendar-check"></i> My Attendance</div>
    <div class="at-sub" id="atSubLabel">Loading your attendance…</div>
  </div>
  <div class="at-session-wrap" id="atSessionWrap" style="display:none">
    <label class="at-session-label" for="atSessionSelect">Class / Session</label>
    <select id="atSessionSelect" class="filter-select"></select>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING / ERROR / EMPTY STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="atLoading" class="card">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading your attendance…</p>
  </div>
</div>

<div id="atError" class="alert alert-danger" style="display:none"></div>

<div id="atNoEnrollment" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>You don't have any class enrollment on record yet. Please contact your school admin office.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MAIN ATTENDANCE VIEW (hidden until data loads)
     ═══════════════════════════════════════════════════════════════ -->
<div id="atContent" style="display:none">

  <!-- ── Summary stat cards ─────────────────────────────────────── -->
  <div class="stats-grid at-stats-grid">
    <div class="stat-card" id="atMonthStatCard">
      <div class="stat-icon si-blue"><i class="fas fa-calendar-day"></i></div>
      <div class="stat-text">
        <div class="stat-value" id="atMonthPct">—</div>
        <div class="stat-label" id="atMonthLabel">This month</div>
      </div>
    </div>
    <div class="stat-card">
      <div class="stat-icon si-green"><i class="fas fa-check"></i></div>
      <div class="stat-text">
        <div class="stat-value" id="atMonthPresent">—</div>
        <div class="stat-label">Days present</div>
      </div>
    </div>
    <div class="stat-card">
      <div class="stat-icon si-red"><i class="fas fa-xmark"></i></div>
      <div class="stat-text">
        <div class="stat-value" id="atMonthAbsent">—</div>
        <div class="stat-label">Days absent</div>
      </div>
    </div>
    <div class="stat-card">
      <div class="stat-icon si-purple"><i class="fas fa-star"></i></div>
      <div class="stat-text">
        <div class="stat-value" id="atOverallPct">—</div>
        <div class="stat-label">Whole year</div>
      </div>
    </div>
  </div>

  <!-- ── Calendar card ───────────────────────────────────────────── -->
  <div class="card">
    <div class="card-header at-cal-header">
      <div class="card-title"><i class="fas fa-calendar"></i> <span id="atClassBadgeText">Calendar</span></div>
      <div class="at-month-nav">
        <button type="button" class="at-nav-btn" id="atPrevMonth" aria-label="Previous month">
          <i class="fas fa-chevron-left"></i>
        </button>
        <div class="at-month-label" id="atMonthYearLabel">—</div>
        <button type="button" class="at-nav-btn" id="atNextMonth" aria-label="Next month">
          <i class="fas fa-chevron-right"></i>
        </button>
        <button type="button" class="btn btn-sm btn-outline at-today-btn" id="atTodayBtn">Latest</button>
      </div>
    </div>

    <div class="card-body">
      <!-- Weekday header (Bangladesh week: Sat → Thu, Friday off) -->
      <div class="at-cal-weekdays">
        <div>Sat</div><div>Sun</div><div>Mon</div><div>Tue</div><div>Wed</div><div>Thu</div><div class="at-fri">Fri</div>
      </div>
      <div class="at-cal-grid" id="atCalGrid"></div>

      <!-- Legend -->
      <div class="at-legend">
        <div class="at-legend-item"><span class="at-dot at-dot-present"></span> Present</div>
        <div class="at-legend-item"><span class="at-dot at-dot-late"></span> Late</div>
        <div class="at-legend-item"><span class="at-dot at-dot-absent"></span> Absent</div>
        <div class="at-legend-item"><span class="at-dot at-dot-today"></span> Today</div>
        <div class="at-legend-item"><span class="at-dot at-dot-none"></span> No record / Friday</div>
      </div>
    </div>
  </div>

  <!-- ── Tap-to-see-detail panel (mobile-friendly, replaces tooltip) ── -->
  <div class="card" id="atDetailCard" style="display:none">
    <div class="card-body" id="atDetailBody"></div>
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