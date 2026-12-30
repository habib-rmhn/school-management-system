<?php
/**
 * EMS Teacher — Dashboard  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Shows: today's classes (live timeline), pending marks entry,
 * quick stats, quick-action tiles, and a recent activity feed.
 *
 * All data loads via AJAX (ajax/dashboard.php) — no page reload.
 * The PHP below renders only the static shell + skeleton loaders;
 * every number and list is filled in by JS after the fetch resolves.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = 'Dashboard';
$activeNav  = 'dashboard';
$breadcrumb = ['Dashboard'];

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-title"><i class="fas fa-house" style="color:var(--primary);margin-right:8px"></i>Dashboard</div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR STATE  (hidden unless the fetch fails)
     ═══════════════════════════════════════════════════════════════ -->
<div id="dashError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="dashErrorText">Something went wrong while loading your dashboard.</span>
  <button type="button" class="btn btn-sm btn-outline" id="dashErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     NO ACTIVE SESSION WARNING (hidden unless flagged by server)
     ═══════════════════════════════════════════════════════════════ -->
<div id="noSessionAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>There's no active academic session set right now. Some information below may be incomplete — please contact your school admin office.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     STAT CARDS  (skeleton → real values after fetch)
     ═══════════════════════════════════════════════════════════════ -->
<div class="stats-grid" id="statsGrid">
<?php foreach ([
    ['today_classes',   'today',      'green',  'fa-chalkboard',     "Today's Classes"],
    ['pending_marks',   'marks',      'amber',  'fa-pencil',         'Marks to Enter'],
    ['my_students',     'students',   'sky',    'fa-users',          'My Students'],
    ['attendance_rate', 'attendance', 'purple', 'fa-calendar-check', 'Attendance This Month'],
] as [$key, $page, $colour, $icon, $label]): ?>
  <a href="<?= BASE_URL ?>/teacher/<?= $page ?>" class="stat-card sc-<?= $colour ?>" data-stat-card="<?= $key ?>">
    <div class="stat-icon si-<?= $colour ?>"><i class="fas <?= $icon ?>"></i></div>
    <div>
      <div class="stat-value skel-value"><span class="skel-line" style="width:44px"></span></div>
      <div class="stat-label"><?= $label ?></div>
    </div>
    <div class="stat-foot"><span class="stat-foot-text">Loading…</span></div>
  </a>
<?php endforeach; ?>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     TODAY'S CLASSES  +  PENDING MARKS  (two columns)
     ═══════════════════════════════════════════════════════════════ -->
<div class="grid-2">

  <!-- Today's Classes -->
  <div class="card">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-sun"></i> Today's Classes</div>
      <a href="<?= BASE_URL ?>/teacher/routine" class="btn btn-sm btn-outline">Full Routine</a>
    </div>
    <div id="todayBody">
      <!-- Skeleton rows while loading -->
      <div class="timeline" id="todaySkeleton">
        <?php for ($i = 0; $i < 3; $i++): ?>
        <div class="tl-item">
          <div class="tl-time"><span class="skel-line" style="width:48px"></span></div>
          <div class="tl-line"><span class="tl-dot"></span><span class="tl-connector"></span></div>
          <div class="tl-body">
            <div class="skel-line" style="width:120px;height:14px;margin-bottom:6px"></div>
            <div class="skel-line" style="width:80px;height:11px"></div>
          </div>
        </div>
        <?php endfor; ?>
      </div>
    </div>
  </div>

  <!-- Pending Marks -->
  <div class="card">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-pencil"></i> Marks to Enter</div>
      <a href="<?= BASE_URL ?>/teacher/marks" class="btn btn-sm btn-outline">See All</a>
    </div>
    <div id="pendingBody">
      <div class="activity-feed" id="pendingSkeleton">
        <?php for ($i = 0; $i < 3; $i++): ?>
        <div class="activity-item">
          <div class="ai-icon" style="background:var(--border-light)"></div>
          <div class="ai-body">
            <div class="skel-line" style="width:70%;height:14px;margin-bottom:6px"></div>
            <div class="skel-line" style="width:40%;height:11px"></div>
          </div>
        </div>
        <?php endfor; ?>
      </div>
    </div>
  </div>

</div>

<!-- ═══════════════════════════════════════════════════════════════
     QUICK ACTIONS  (static — no need to wait for data)
     ═══════════════════════════════════════════════════════════════ -->
<div class="card">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-bolt"></i> Quick Actions</div>
  </div>
  <div class="card-body">
    <div class="quick-grid">
      <a href="<?= BASE_URL ?>/teacher/today" class="quick-card">
        <div class="qc-icon si-green"><i class="fas fa-sun"></i></div>
        <div class="qc-label">Today's Classes</div>
      </a>
      <a href="<?= BASE_URL ?>/teacher/routine" class="quick-card">
        <div class="qc-icon si-sky"><i class="fas fa-calendar-week"></i></div>
        <div class="qc-label">My Routine</div>
      </a>
      <a href="<?= BASE_URL ?>/teacher/attendance" class="quick-card">
        <div class="qc-icon si-teal"><i class="fas fa-calendar-check"></i></div>
        <div class="qc-label">Attendance</div>
      </a>
      <a href="<?= BASE_URL ?>/teacher/marks" class="quick-card">
        <div class="qc-icon si-amber"><i class="fas fa-pencil"></i></div>
        <div class="qc-label">Upload Marks</div>
      </a>
      <a href="<?= BASE_URL ?>/teacher/students" class="quick-card">
        <div class="qc-icon si-purple"><i class="fas fa-users"></i></div>
        <div class="qc-label">Student List</div>
      </a>
      <a href="<?= BASE_URL ?>/teacher/profile" class="quick-card">
        <div class="qc-icon si-gray"><i class="fas fa-user"></i></div>
        <div class="qc-label">My Profile</div>
      </a>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     RECENT ACTIVITY
     ═══════════════════════════════════════════════════════════════ -->
<div class="card">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-clock-rotate-left"></i> Recent Activity</div>
  </div>
  <div id="activityBody">
    <div class="activity-feed" id="activitySkeleton">
      <?php for ($i = 0; $i < 3; $i++): ?>
      <div class="activity-item">
        <div class="ai-icon" style="background:var(--border-light)"></div>
        <div class="ai-body">
          <div class="skel-line" style="width:80%;height:14px;margin-bottom:6px"></div>
          <div class="skel-line" style="width:30%;height:11px"></div>
        </div>
      </div>
      <?php endfor; ?>
    </div>
  </div>
</div>

<!-- CSRF token for AJAX requests -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php

require_once __DIR__ . '/includes/teacher-footer.php';
?>