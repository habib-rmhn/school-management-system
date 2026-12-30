<?php
/**
 * EMS Admin — Assign Teacher to Subjects
 * ─────────────────────────────────────────────────────────────────
 * How it works:
 *  1. Admin picks Session + Class (+ Group if the class has groups)
 *  2. All subjects for that class load as cards — each has a
 *     teacher dropdown showing the currently assigned teacher
 *  3. Admin picks/changes teachers for each subject
 *  4. "Save All" button saves everything in one AJAX call
 *  5. Summary tab shows all assignments across all classes
 *
 * Assignments are stored in class_routine (placeholder rows when
 * no timetable exists yet). The routine builder can later add
 * real time slots — teacher assignments carry over automatically.
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Assign Teachers';
$activeNav  = 'assign-teacher';
$breadcrumb = ['People', ['label' => 'Teachers', 'url' => BASE_URL . '/admin/teachers'], 'Assign Teachers'];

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
      <div class="page-title">Assign Teachers</div>
      <div class="page-sub">
        <i class="fas fa-link"></i>
        Assign a teacher to each subject per class &amp; session
      </div>
    </div>
    <div class="page-actions" id="headerActions" style="display:none">
      <button class="btn btn-primary" onclick="saveAll()" id="headerSaveBtn">
        <i class="fas fa-check"></i> Save All Assignments
      </button>
    </div>
  </div>
</div>

<!-- ══ Page tabs ══════════════════════════════════════════════════ -->
<div class="page-tabs">
  <button class="page-tab active" onclick="switchTab('assign')" id="tabAssign">
    <i class="fas fa-link"></i> Assign
  </button>
  <button class="page-tab" onclick="switchTab('summary')" id="tabSummary">
    <i class="fas fa-table-list"></i> Summary
    <span class="tab-badge" id="summaryBadge">—</span>
  </button>
</div>

<!-- ══ TAB: Assign ════════════════════════════════════════════════ -->
<div id="tabPanelAssign">

  <!-- Selector panel -->
  <div class="selector-panel">

    <div class="sel-group">
      <label><i class="fas fa-calendar-alt"></i> Session</label>
      <select class="sel-ctrl" id="selSession" onchange="triggerAutoLoad()">
        <option value="">— Select Session —</option>
        <?php foreach ($sessions as $s): ?>
          <option value="<?= $s['session_id'] ?>"
                  data-year="<?= $s['session_year'] ?>"
            <?= $s['is_current'] ? 'selected' : '' ?>>
            <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="sel-group">
      <label><i class="fas fa-school"></i> Class</label>
      <select class="sel-ctrl" id="selClass" onchange="onClassChange()">
        <option value="">— Select Class —</option>
        <?php foreach ($classes as $c): ?>
          <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>">
            <?= h($c['label']) ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>

    <div class="sel-group" id="groupSelWrap" style="display:none">
      <label><i class="fas fa-object-group"></i> Group</label>
      <select class="sel-ctrl" id="selGroup" onchange="triggerAutoLoad()">
        <option value="">All Groups</option>
        <?php foreach ($groups as $g): ?>
          <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
        <?php endforeach; ?>
      </select>
    </div>

  </div>

  <!-- Content area -->
  <div id="assignContent">
    <div class="assign-placeholder">
      <i class="fas fa-arrow-up-from-bracket" style="font-size:44px"></i>
      <h3>Select Session &amp; Class</h3>
      <p>Choose a session and class above to see all subjects and assign teachers to each one.</p>
    </div>
  </div>

</div>

<!-- ══ TAB: Summary ═══════════════════════════════════════════════ -->
<div id="tabPanelSummary" style="display:none">
  <div class="selector-panel" style="margin-bottom:22px">
    <div class="sel-group">
      <label><i class="fas fa-calendar-alt"></i> Session</label>
      <select class="sel-ctrl" id="sumSession" onchange="loadSummary()">
        <option value="">— Select Session —</option>
        <?php foreach ($sessions as $s): ?>
          <option value="<?= $s['session_id'] ?>"
            <?= $s['is_current'] ? 'selected' : '' ?>>
            <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
          </option>
        <?php endforeach; ?>
      </select>
    </div>
  </div>
  <div id="summaryContent">
    <div class="assign-placeholder">
      <i class="fas fa-table-list"></i>
      <h3>Summary View</h3>
      <p>Select a session to see all teacher assignments across all classes.</p>
    </div>
  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>