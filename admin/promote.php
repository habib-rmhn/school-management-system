<?php
/**
 * EMS Admin — Class Upgrade / Promotion Wizard
 * Year-end promotion: move students from one class+session to the next
 *
 * Flow:
 *  Step 1 — Admin selects: From Session, Class, To Session → Load Preview
 *  Step 2 — Review each student: suggested action based on exam results
 *           Admin can override: Promote / Failed / Left
 *           Going to a class with groups: assign a group per student
 *  Step 3 — Confirm & Execute → bulk AJAX → results summary
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Class Upgrade';
$activeNav  = 'promote';
$breadcrumb = ['People', 'Class Upgrade'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$groups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

$currentSession = null; $nextId = 0;
foreach ($sessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }
// Sessions are newest first, so the last later year found is the very next one.
foreach ($sessions as $s) if ($currentSession && $s['session_year'] > $currentSession['session_year']) $nextId = $s['session_id'];

// How far this year's upgrade is, class by class
$progress = [];
if ($currentSession && $nextId) {
    foreach (safeRows(
        "SELECT e.class_id, COUNT(*) AS total,
                SUM(e.status = 'active' AND NOT EXISTS (SELECT 1 FROM enrollments n WHERE n.sys_uid = e.sys_uid AND n.session_id = ?)) AS waiting,
                SUM(e.status = 'failed' AND EXISTS (SELECT 1 FROM enrollments n WHERE n.sys_uid = e.sys_uid AND n.session_id = ? AND n.class_id = e.class_id AND n.status = 'active')) AS stayed
         FROM enrollments e WHERE e.session_id = ? GROUP BY e.class_id", [$nextId, $nextId, $currentSession['session_id']]
    ) as $r) $progress[$r['class_id']] = $r;
}

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Class Upgrade</div>
      <div class="page-sub">
        <i class="fas fa-arrow-trend-up"></i>
        At the end of the year, move every student to the next class
      </div>
    </div>
  </div>
</div>

<!-- ══ Wizard step indicators ════════════════════════════════════ -->
<div class="wizard-steps" id="wizardSteps">
  <div class="wz-step active" id="ws1">
    <div class="wz-num">1</div>
    <span class="wz-label">Select Classes</span>
  </div>
  <div class="wz-step" id="ws2">
    <div class="wz-num">2</div>
    <span class="wz-label">Review &amp; Decide</span>
  </div>
  <div class="wz-step" id="ws3">
    <div class="wz-num">3</div>
    <span class="wz-label">Done</span>
  </div>
</div>

<!-- ══ Step 1: Selector ═══════════════════════════════════════════ -->
<div id="step1Panel">
  <?php if ($currentSession && !$nextId): ?>
  <div class="alert alert-warning">
    <i class="fas fa-triangle-exclamation"></i>
    <div><strong>The next session is not made yet.</strong> Please create the session after <?= h($currentSession['label']) ?> first, then come back here.
      <a href="<?= BASE_URL ?>/admin/sessions" style="font-weight:700">Go to Sessions</a></div>
  </div>
  <?php elseif ($progress): ?>
  <div class="prm-classes">
    <?php foreach ($classes as $c): $p = $progress[$c['class_id']] ?? null; if (!$p) continue; $wait = (int)$p['waiting']; ?>
    <button type="button" class="prm-class<?= $wait ? '' : ' done' ?>" data-class="<?= $c['class_id'] ?>" onclick="pickClass(<?= $c['class_id'] ?>)">
      <strong><?= h($c['label']) ?></strong>
      <span><?= $wait ? $wait . ' student' . ($wait === 1 ? '' : 's') . ' waiting' : '<i class="fas fa-circle-check"></i> Done' ?><?= (int)$p['stayed'] ? ' · ' . (int)$p['stayed'] . ' stayed' : '' ?></span>
    </button>
    <?php endforeach; ?>
  </div>
  <?php endif; ?>
  <div class="prm-selector">
    <div style="margin-bottom:16px">
      <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:4px">
        <i class="fas fa-users" style="color:var(--primary)"></i>
        Which class?
      </div>
      <div style="font-size:13px;color:var(--text-muted)">
        <?= $progress ? 'Tap a class above, or choose the class and years here.' : 'Choose one class, this year and the next year.' ?>
      </div>
    </div>

    <div class="prm-selector-grid">
      <!-- From session -->
      <div class="prm-sel-group">
        <label><i class="fas fa-calendar-alt"></i> From Session</label>
        <select class="prm-ctrl" id="fromSession" onchange="onFromSession()">
          <option value="">— Select session —</option>
          <?php foreach ($sessions as $s): ?>
            <option value="<?= $s['session_id'] ?>" data-year="<?= $s['session_year'] ?>"
              <?= $s['is_current'] ? 'selected' : '' ?>>
              <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
            </option>
          <?php endforeach; ?>
        </select>
      </div>

      <!-- Class -->
      <div class="prm-sel-group">
        <label><i class="fas fa-school"></i> Class</label>
        <select class="prm-ctrl" id="fromClass" onchange="onSelectorChange()">
          <option value="">— Select class —</option>
          <?php foreach ($classes as $c): ?>
            <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>">
              <?= h($c['label']) ?>
            </option>
          <?php endforeach; ?>
        </select>
      </div>

      <!-- Arrow -->
      <div class="prm-arrow"><i class="fas fa-arrow-right"></i></div>

      <!-- To session -->
      <div class="prm-sel-group">
        <label><i class="fas fa-calendar-check"></i> To Session (Next Year)</label>
        <select class="prm-ctrl" id="toSession" onchange="onSelectorChange()">
          <option value="">— Select session —</option>
          <?php foreach ($sessions as $s): ?>
            <option value="<?= $s['session_id'] ?>" data-year="<?= $s['session_year'] ?>"<?= $s['session_id'] == $nextId ? ' selected' : '' ?>>
              <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
            </option>
          <?php endforeach; ?>
        </select>
      </div>
    </div>

    <div style="margin-top:16px">
      <button class="btn btn-primary btn-lg" id="loadPreviewBtn" disabled onclick="loadPreview()">
        <i class="fas fa-eye"></i> Show Students
      </button>
    </div>
  </div>

  <div class="prm-info-banner">
    <i class="fas fa-circle-info"></i>
    <p>
      <strong>How it works:</strong>
      The last published exam decides the first choice, and you can change it for any student.
      <span style="color:var(--green);font-weight:600">Next class</span>: the student goes up.
      <span style="color:var(--red);font-weight:600">Stays</span>: the student reads the same class again next year. You can still upgrade the student later: choose the same class again.
      <strong>Left</strong>: the student does not come back. Old classes, marks and fees are kept.
      <br><?php
        foreach ($classes as $c) if ((int)$c['class_num'] >= group_from_class()) { echo 'From ', h($c['label']), ', choose a <strong>group</strong> for each student. '; break; }
        if ($classes) echo 'In ', h(end($classes)['label']), ', students finish school.';
      ?>
    </p>
  </div>
</div>

<!-- ══ Step 2: Review students ════════════════════════════════════ -->
<div id="step2Panel" style="display:none">

  <!-- Breadcrumb back -->
  <div style="margin-bottom:16px">
    <button class="btn btn-ghost btn-sm" onclick="goBack()">
      <i class="fas fa-arrow-left"></i> Change selection
    </button>
    <span id="step2Title" style="font-size:15px;font-weight:700;color:var(--text);margin-left:10px">—</span>
  </div>

  <!-- Summary stats -->
  <div class="prm-stats" id="prmStats"></div>

  <!-- Bulk actions -->
  <div class="bulk-bar">
    <span class="bulk-bar-label" id="bulkLabel">Set all to:</span>
    <button class="bulk-btn bulk-btn-promote" onclick="setAll('passed')">
      <i class="fas fa-circle-check"></i> Next class
    </button>
    <button class="bulk-btn bulk-btn-failed" onclick="setAll('failed')">
      <i class="fas fa-circle-xmark"></i> Stays
    </button>
    <button class="bulk-btn bulk-btn-left" onclick="setAll('left')">
      <i class="fas fa-door-open"></i> Left
    </button>
    <select id="prmShow" class="prm-show" onchange="filterCards()" aria-label="Show">
      <option value="">Show everyone</option>
      <option value="up">Going up</option>
      <option value="failed">Staying</option>
      <option value="left">Left school</option>
      <option value="noresult">No result yet</option>
      <option value="todo">Group or subject missing</option>
    </select>
    <div class="prm-search-wrap">
      <i class="fas fa-magnifying-glass"></i>
      <input type="text" id="prmSearch" placeholder="Name, roll or ID…" oninput="filterCards()" autocomplete="off">
    </div>
  </div>

  <div class="alert alert-info" id="stayNote" style="display:none"><i class="fas fa-circle-info"></i><span id="stayNoteText"></span></div>

  <!-- Student cards -->
  <div class="prm-grid" id="prmGrid"></div>
  <div class="empty-state" id="prmNone" style="display:none"><i class="fas fa-user-slash"></i><p>No student matches. Change the search or choose "Show everyone".</p></div>

  <!-- Confirm bar -->
  <div class="prm-confirm-bar">
    <div class="prm-confirm-summary" id="confirmSummary"></div>
    <button class="btn btn-outline btn-lg" onclick="goBack()">
      <i class="fas fa-arrow-left"></i> Back
    </button>
    <button class="btn btn-primary btn-lg" id="confirmBtn" onclick="confirmPromotion()">
      <i class="fas fa-check"></i> Save Class Upgrade
    </button>
  </div>
</div>

<!-- ══ Step 3: Result ═════════════════════════════════════════════ -->
<div id="step3Panel" style="display:none"></div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php $pageData = ['groups' => $groups]; ?>

<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>