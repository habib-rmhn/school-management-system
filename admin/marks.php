<?php
/**
 * EMS Admin — Marks Entry  (marks.php)
 *
 * Flow:
 *  1. Admin picks Session → Class → Exam  (filter bar)
 *  2. Subject tabs appear — one tab per subject in the exam
 *  3. Per-subject: student list with MCQ / CQ input cells
 *     Each row shows student photo, name, roll, student-ID
 *     Grade + GPA + status previewed live as admin types
 *  4. Save — AJAX, per-subject batch, auto grade/GPA computed server-side
 *  5. Summary tab shows all-student totals across every subject
 *
 * No page reloads. Full CSRF. Prepared statements. BST timestamps.
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Marks Entry';
$activeNav  = 'marks';
$breadcrumb = ['Examinations', 'Marks Entry'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$allSessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$allClasses  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");

$currentSession = null;
foreach ($allSessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

// If opened from exams.php with ?exam_id=X, preselect
$preExamId = (int)($_GET['exam_id'] ?? 0);

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Marks Entry</div>
      <div class="page-sub">
        <i class="fas fa-pencil"></i>
        Enter student marks — grades &amp; GPA calculated automatically
      </div>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     SELECTOR BAR
     ════════════════════════════════════════════════════════════ -->
<div class="mk-selector">
  <div class="mk-sel-group">
    <label><i class="fas fa-calendar-alt"></i> Session</label>
    <select id="selSession" class="mk-ctrl" onchange="onSessionChange()">
      <option value="">— Select Session —</option>
      <?php foreach ($allSessions as $s): ?>
      <option value="<?= $s['session_id'] ?>"
              <?= ($currentSession && $s['session_id'] == $currentSession['session_id']) ? 'selected' : '' ?>>
        <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
      </option>
      <?php endforeach; ?>
    </select>
  </div>

  <div class="mk-sel-group">
    <label><i class="fas fa-chalkboard"></i> Class</label>
    <select id="selClass" class="mk-ctrl" onchange="onClassChange()" disabled>
      <option value="">— Select Class —</option>
      <?php foreach ($allClasses as $c): ?>
      <option value="<?= $c['class_id'] ?>"><?= h($c['label']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>

  <div class="mk-sel-group">
    <label><i class="fas fa-file-alt"></i> Exam</label>
    <select id="selExam" class="mk-ctrl" onchange="onExamChange()" disabled>
      <option value="">— Select Exam —</option>
    </select>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     MAIN WORK AREA  (hidden until exam loaded)
     ════════════════════════════════════════════════════════════ -->
<div id="workArea" style="display:none">

  <!-- Exam context banner -->
  <div class="exam-banner" id="examBanner"></div>

  <!-- Subject tabs -->
  <div class="subj-tabs-wrap">
    <div class="subj-tabs-rail-col">
      <div class="subj-tabs-scroll" id="subjTabsScroll">
        <div id="subjTabs" style="display:flex"></div>
      </div>
      <div class="subj-tabs-scrollbar" id="subjScrollbar">
        <div class="subj-tabs-scrollbar-thumb" id="subjScrollbarThumb"></div>
      </div>
    </div>
    <div class="stab-summary-wrap" id="subjTabsSummary"></div>
  </div>

  <!-- Marks entry sheet (per-subject) -->
  <div class="sheet-panel" id="sheetPanel">
    <div class="mk-loading">
      <i class="fas fa-spinner spin"></i>
      <p>Loading…</p>
    </div>
  </div>

  <!-- Summary panel (hidden until summary tab) -->
  <div class="summary-panel" id="summaryPanel" style="display:none">
    <div class="mk-loading">
      <i class="fas fa-spinner spin"></i>
      <p>Loading summary…</p>
    </div>
  </div>

</div>

<!-- Initial empty state -->
<div id="emptyState">
  <div class="card">
    <div class="mk-empty">
      <i class="fas fa-pencil mk-empty-icon"></i>
      <h3>Select an Exam to Enter Marks</h3>
      <p>Choose the session, class and exam above. The marks sheet opens by itself.</p>
    </div>
  </div>
</div>

<!-- CSRF token -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">
<!-- Pre-selected exam ID from URL -->
<input type="hidden" id="preExamId" value="<?= $preExamId ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>