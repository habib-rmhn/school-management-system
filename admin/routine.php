<?php
/**
 * EMS Admin — Class Routine Builder
 * Weekly schedule grid. Bangladesh school week: Sat–Thu (6 days).
 * day_of_week: 0=Sat, 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu
 *
 * UX approach:
 *  - Select session + class (+ group if the class has groups)
 *  - Grid renders: rows = periods, columns = days
 *  - Click any empty cell → slot modal to pick subject + teacher + time
 *  - Click a filled cell → edit or delete that slot
 *  - Add Period Row button → adds a new period across all days
 *  - Teacher conflict detection (same teacher, same day+period, different class)
 *  - Full AJAX — no page reloads
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Class Routine';
$activeNav  = 'routine';
$breadcrumb = ['Academic Setup', 'Class Routine'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$groups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Class Routine</div>
      <div class="page-sub">
        <i class="fas fa-calendar-week"></i>
        Build the weekly schedule — Saturday to Thursday
      </div>
    </div>
    <div class="page-actions" id="headerActions" style="display:none">
      <button class="btn btn-outline" onclick="printRoutine()">
        <i class="fas fa-print"></i> Print
      </button>
    </div>
  </div>
</div>

<!-- ══ Selector ═══════════════════════════════════════════════════ -->
<div class="selector-panel">
  <div class="sel-group">
    <label><i class="fas fa-calendar-alt"></i> Session</label>
    <select class="sel-ctrl" id="selSession" onchange="triggerAutoLoad()">
      <option value="">— Select Session —</option>
      <?php foreach ($sessions as $s): ?>
        <option value="<?= $s['session_id'] ?>" data-year="<?= $s['session_year'] ?>"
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
  <div class="sel-group" id="groupWrap" style="display:none">
    <label><i class="fas fa-object-group"></i> Group</label>
    <select class="sel-ctrl" id="selGroup" onchange="triggerAutoLoad()">
      <option value="">All Groups</option>
      <?php foreach ($groups as $g): ?>
        <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>
</div>

<!-- ══ Main content ═══════════════════════════════════════════════ -->
<div id="routineContent">
  <div class="routine-placeholder">
    <i class="fas fa-calendar-week"></i>
    <h3>Select Session &amp; Class</h3>
    <p>Choose a session and class above to see the weekly schedule grid.</p>
  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>