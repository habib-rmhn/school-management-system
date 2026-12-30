<?php
/**
 * EMS Admin — Attendance Module
 * Mark / Update attendance by class+date, view per-student reports
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Attendance';
$activeNav  = 'attendance';
$breadcrumb = ['Academics', 'Attendance'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$groups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

$currentSession = null;
foreach ($sessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Attendance</div>
      <div class="page-sub">
        <i class="fas fa-calendar-check"></i>
        Mark, update and view student attendance
      </div>
    </div>
    <div class="page-actions" id="headerSaveWrap" style="display:none">
      <button class="btn btn-primary" onclick="saveAttendance()" id="headerSaveBtn">
        <i class="fas fa-check"></i> Save Attendance
      </button>
    </div>
  </div>
</div>

<!-- ══ Page tabs ══════════════════════════════════════════════════ -->
<div class="att-tabs">
  <button class="att-tab active" id="tabMark"   onclick="switchTab('mark')">
    <i class="fas fa-pen-to-square"></i> Mark / Update
  </button>
  <button class="att-tab"        id="tabReport" onclick="switchTab('report')">
    <i class="fas fa-chart-bar"></i> Report
  </button>
</div>

<!-- ══════════════════════════════════════════════════════════════
     TAB: MARK / UPDATE
     ══════════════════════════════════════════════════════════════ -->
<div id="panelMark">

  <!-- Selector row -->
  <div class="att-selector">
    <div class="att-sel-group">
      <label><i class="fas fa-calendar-alt"></i> Session</label>
      <select class="att-ctrl" id="mSession" onchange="onMarkSelectorChange()">
        <option value="">— Session —</option>
        <?php foreach ($sessions as $s): ?>
          <option value="<?= $s['session_id'] ?>" data-year="<?= $s['session_year'] ?>"
            <?= $s['is_current'] ? 'selected' : '' ?>>
            <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="att-sel-group">
      <label><i class="fas fa-school"></i> Class</label>
      <select class="att-ctrl" id="mClass" onchange="onMarkClassChange(); onMarkSelectorChange()">
        <option value="">— Class —</option>
        <?php foreach ($classes as $c): ?>
          <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>">
            <?= h($c['label']) ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="att-sel-group" id="mGroupWrap" style="display:none">
      <label><i class="fas fa-object-group"></i> Group</label>
      <select class="att-ctrl" id="mGroup" onchange="onMarkSelectorChange()">
        <option value="">All Groups</option>
        <?php foreach ($groups as $g): ?>
          <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="att-sel-group">
      <label><i class="fas fa-calendar-day"></i> Date</label>
      <input type="date" class="att-ctrl date-ctrl" id="mDate"
             value="<?= date('Y-m-d') ?>"
             max="<?= date('Y-m-d') ?>"
             onchange="onMarkSelectorChange()">
    </div>

  </div>

  <!-- Calendar strip (shown after class+session selected) -->
  <div id="calendarWrap" style="display:none">
    <div class="cal-wrap">
      <div class="cal-header">
        <div class="cal-title" id="calTitle">—</div>
        <div class="cal-nav">
          <button class="cal-nav-btn" onclick="calNav(-1)" title="Previous month"><i class="fas fa-chevron-left"></i></button>
          <button class="cal-nav-btn" onclick="calNav(1)"  title="Next month"><i class="fas fa-chevron-right"></i></button>
        </div>
      </div>
      <div class="cal-grid" id="calGrid"></div>
    </div>
  </div>

  <!-- Attendance content -->
  <div id="markContent">
    <div class="att-placeholder">
      <i class="fas fa-user-clock"></i>
      <h3>Select Class &amp; Date</h3>
      <p>Choose a session, class and date above to start marking attendance.</p>
    </div>
  </div>

</div><!-- /panelMark -->

<!-- ══════════════════════════════════════════════════════════════
     TAB: REPORT
     ══════════════════════════════════════════════════════════════ -->
<div id="panelReport" style="display:none">

  <div class="att-selector">
    <div class="att-sel-group">
      <label><i class="fas fa-calendar-alt"></i> Session</label>
      <select class="att-ctrl" id="rSession" onchange="onReportChange()">
        <option value="">— Session —</option>
        <?php foreach ($sessions as $s): ?>
          <option value="<?= $s['session_id'] ?>"
            <?= $s['is_current'] ? 'selected' : '' ?>>
            <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="att-sel-group">
      <label><i class="fas fa-school"></i> Class</label>
      <select class="att-ctrl" id="rClass" onchange="onReportClassChange(); onReportChange()">
        <option value="">— Class —</option>
        <?php foreach ($classes as $c): ?>
          <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>">
            <?= h($c['label']) ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="att-sel-group" id="rGroupWrap" style="display:none">
      <label><i class="fas fa-object-group"></i> Group</label>
      <select class="att-ctrl" id="rGroup" onchange="onReportChange()">
        <option value="">All Groups</option>
        <?php foreach ($groups as $g): ?>
          <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
        <?php endforeach; ?>
      </select>
    </div>

  </div>

  <div id="reportContent">
    <div class="att-placeholder">
      <i class="fas fa-chart-bar"></i>
      <h3>Select Session &amp; Class</h3>
      <p>Choose a session and class to view the full attendance report for all students.</p>
    </div>
  </div>

</div><!-- /panelReport -->

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>