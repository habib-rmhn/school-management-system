<?php
/**
 * EMS Admin — Publish Results  (results.php)
 *
 * Flow:
 *   1. Filter by Session + Class  →  exam cards appear
 *   2. Click "Review & Publish" on any exam card
 *   3. Full per-student result preview loads (readiness check shown)
 *   4. Admin confirms  →  marks locked, summaries rebuilt, results live
 *   5. Students can see results immediately; teachers can no longer edit
 *
 * Unpublish re-opens marks for editing.
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Publish Results';
$activeNav  = 'results';
$breadcrumb = ['Examinations', 'Publish Results'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$allSessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$allClasses  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");

$currentSession = null;
foreach ($allSessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Publish Results</div>
      <div class="page-sub">
        <i class="fas fa-paper-plane"></i>
        Review marks, lock entries, and publish results to students
      </div>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     FILTER BAR
     ════════════════════════════════════════════════════════════ -->
<div class="rs-filterbar">

  <div class="rs-fg">
    <label><i class="fas fa-calendar-alt"></i> Session</label>
    <select id="selSession" class="rs-ctrl" onchange="onFilter()">
      <option value="0">All Sessions</option>
      <?php foreach ($allSessions as $s): ?>
      <option value="<?= $s['session_id'] ?>"
              <?= ($currentSession && $s['session_id'] == $currentSession['session_id']) ? 'selected' : '' ?>>
        <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
      </option>
      <?php endforeach; ?>
    </select>
  </div>

  <div class="rs-fg">
    <label><i class="fas fa-chalkboard"></i> Class</label>
    <select id="selClass" class="rs-ctrl" onchange="onFilter()">
      <option value="0">All Classes</option>
      <?php foreach ($allClasses as $c): ?>
      <option value="<?= $c['class_id'] ?>"><?= h($c['label']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>

  <!-- Status filter tabs -->
  <div class="rs-status-tabs">
    <button class="rs-stab active" data-status="" onclick="setStatus(this,'')">
      <i class="fas fa-layer-group"></i> All
    </button>
    <button class="rs-stab" data-status="draft" onclick="setStatus(this,'draft')">
      <i class="fas fa-clock"></i> Draft
    </button>
    <button class="rs-stab" data-status="ongoing" onclick="setStatus(this,'ongoing')">
      <i class="fas fa-spinner"></i> On-going
    </button>
    <button class="rs-stab" data-status="published" onclick="setStatus(this,'published')">
      <i class="fas fa-circle-check"></i> Published
    </button>
  </div>

  <!-- Summary count -->
  <span id="totalCount" style="font-size:12.5px;font-weight:600;color:var(--text-muted);white-space:nowrap;align-self:flex-end;padding-bottom:2px"></span>
</div>

<!-- ════════════════════════════════════════════════════════════
     EXAM CARDS
     ════════════════════════════════════════════════════════════ -->
<div id="examsGrid" class="exams-grid">
  <div class="rs-empty" style="grid-column:1/-1">
    <i class="fas fa-spinner spin"></i>
    <h3>Loading exams…</h3><p></p>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     RESULT PREVIEW DRAWER
     ════════════════════════════════════════════════════════════ -->
<div class="preview-overlay" id="pvOverlay" onclick="closePreview()"></div>
<div class="preview-drawer" id="pvDrawer">

  <!-- Header -->
  <div class="pd-header">
    <div class="pd-header-info">
      <div class="pd-title" id="pdTitle">Loading…</div>
      <div class="pd-sub" id="pdSub"></div>
    </div>
    <button class="pd-close" onclick="closePreview()" title="Close"><i class="fas fa-xmark"></i></button>
  </div>

  <!-- Readiness alert -->
  <div class="pd-readiness" id="pdReadiness" style="padding-top:14px"></div>

  <!-- Stats -->
  <div class="pd-stats" id="pdStats"></div>

  <!-- Subject column toggles -->
  <div class="pv-subject-filter" id="pvSubjFilter"></div>

  <!-- Scrollable result table -->
  <div class="pd-body" id="pdBody">
    <div class="pd-loading"><i class="fas fa-spinner spin"></i><p>Loading…</p></div>
  </div>

  <!-- Footer action bar -->
  <div class="pd-footer" id="pdFooter"></div>

</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>