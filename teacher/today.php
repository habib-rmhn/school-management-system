<?php
/**
 * EMS Teacher — Today's Classes  v1.0
 * ─────────────────────────────────────────────────────────────────
 * The single most-used page for a teacher: "What do I teach right
 * now, and what's next?" Shows only TODAY's schedule (full week view
 * lives on routine.php) with a live "Now Teaching" banner and one-tap
 * Attendance / Marks buttons on every period card.
 *
 * All data loads via AJAX (ajax/today.php) — no page reload. Status
 * (current / done / upcoming) is computed client-side against
 * Bangladesh time and re-ticks every 20 seconds, so the page stays
 * accurate as the day goes on without needing another server call.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = "Today's Classes";
$activeNav  = 'today';
$breadcrumb = ["Today's Classes"];

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title"><i class="fas fa-sun" style="color:var(--primary);margin-right:8px"></i>Today's Classes</div>
      <div class="page-sub">
        <i class="fas fa-calendar-day"></i> <span id="dateLabel"><?= date('l, d F Y') ?></span>
      </div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR / NO-SESSION STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="todayError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="todayErrorText">Something went wrong while loading your schedule.</span>
  <button type="button" class="btn btn-sm btn-outline" id="todayErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<div id="noSessionAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>There's no active academic session set right now. Please contact your school admin office.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     "NOW TEACHING / NEXT CLASS / DONE" BANNER
     ═══════════════════════════════════════════════════════════════ -->
<div id="nowBanner" class="now-banner now-banner-skel">
  <div class="nb-icon"><span class="skel-line" style="width:24px;height:24px;border-radius:50%"></span></div>
  <div class="nb-text">
    <div class="skel-line" style="width:180px;height:16px;margin-bottom:8px"></div>
    <div class="skel-line" style="width:120px;height:12px"></div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     SUMMARY STRIP
     ═══════════════════════════════════════════════════════════════ -->
<div class="today-summary" id="summaryStrip">
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Total Periods</div>
  </div>
  <div class="ts-divider"></div>
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Completed</div>
  </div>
  <div class="ts-divider"></div>
  <div class="ts-item">
    <div class="ts-value skel-value"><span class="skel-line" style="width:28px"></span></div>
    <div class="ts-label">Remaining</div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PERIOD LIST
     ═══════════════════════════════════════════════════════════════ -->
<div class="card">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-list-check"></i> Full Schedule — Today</div>
    <a href="<?= BASE_URL ?>/teacher/routine" class="btn btn-sm btn-outline">Full Week</a>
  </div>
  <div id="periodsBody">
    <div class="period-list" id="periodsSkeleton">
      <?php for ($i = 0; $i < 4; $i++): ?>
      <div class="period-card">
        <div class="pc-time">
          <span class="skel-line" style="width:46px;height:16px;margin-bottom:6px"></span>
          <span class="skel-line" style="width:40px;height:11px"></span>
        </div>
        <div class="pc-body">
          <span class="skel-line" style="width:140px;height:16px;margin-bottom:8px"></span>
          <span class="skel-line" style="width:100px;height:12px"></span>
        </div>
        <div class="pc-actions">
          <span class="skel-line" style="width:90px;height:36px;border-radius:8px"></span>
        </div>
      </div>
      <?php endfor; ?>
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