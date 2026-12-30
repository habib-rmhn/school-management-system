<?php
/**
 * EMS Admin — Exams Management  (exams.php)
 * All mutations go through ajax/exams.php via AJAX — zero page reloads.
 *
 * What this page covers:
 *  • List all exams (filter by session, class, status)
 *  • Create exam: name → class+session → pick subjects → configure
 *    each subject's MCQ/CQ marks, conversion, exam date/time
 *  • View exam detail (subjects breakdown)
 *  • Publish / unpublish an exam
 *  • Delete a draft exam (only if no marks submitted)
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Exams';
$activeNav  = 'exams';
$breadcrumb = ['Examinations', 'Exams'];

// ── Reference data (dropdowns, preloaded in PHP) ──────────────────
function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$allSessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$allClasses  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$allGroups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

// Default session = current
$currentSession = null;
foreach ($allSessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }
if (!$currentSession && !empty($allSessions)) $currentSession = $allSessions[0];

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Exams</div>
      <div class="page-sub">
        <i class="fas fa-file-alt"></i>
        Create and manage exams — set subjects, marks, schedule &amp; publish results
        <span style="font-size:4px">●</span>
        <span id="hdrStats" style="color:var(--text-muted)">Loading…</span>
      </div>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary" id="btnNewExam" onclick="toggleWizard()">
        <i class="fas fa-plus"></i> Create Exam
      </button>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════════
     CREATE EXAM WIZARD (collapsible)
     ════════════════════════════════════════════════════════════════ -->
<div class="wizard-panel" id="wizardPanel">

  <!-- Step indicator -->
  <div class="wizard-steps">
    <div class="wstep active" id="ws1">
      <div class="wstep-num">1</div>
      <span class="wstep-label">Exam Details</span>
    </div>
    <div class="wstep" id="ws2">
      <div class="wstep-num">2</div>
      <span class="wstep-label">Pick Subjects</span>
    </div>
    <div class="wstep" id="ws3">
      <div class="wstep-num">3</div>
      <span class="wstep-label">Marks &amp; Dates</span>
    </div>
    <div class="wstep" id="ws4">
      <div class="wstep-num">4</div>
      <span class="wstep-label">Review &amp; Create</span>
    </div>
  </div>

  <!-- Step bodies -->
  <div class="wizard-body">

    <!-- ── Step 1: Basic Details ─── -->
    <div class="wstep-section active" id="wsBody1">
      <div class="wizard-section-title"><i class="fas fa-circle-info"></i> Exam Details</div>
      <div class="wiz-grid">

        <div class="form-group mb-0 wiz-span">
          <label class="form-label">Exam Name <span class="req">*</span></label>
          <input type="text" id="wExamName" class="form-control"
                 placeholder="e.g. Mid Term, Final Exam, Half Yearly…"
                 maxlength="60" autocomplete="off"
                 oninput="updateNamePreview()">
          <div class="name-preview" id="namePreview" style="display:none">
            Will be saved as: <strong id="namePreviewText"></strong>
          </div>
          <div class="quick-names">
            <?php foreach (['Half Yearly', 'Annual', 'Pre-Test', 'Test Exam', 'Class Test'] as $n): ?>
            <button type="button" onclick="setExamName('<?= $n ?>')"><?= $n ?></button>
            <?php endforeach; ?>
          </div>
        </div>

        <div class="form-group mb-0">
          <label class="form-label">Session <span class="req">*</span></label>
          <select id="wSession" class="form-control" onchange="updateNamePreview()">
            <option value="">— Select Session —</option>
            <?php foreach ($allSessions as $s): ?>
            <option value="<?= $s['session_id'] ?>"
                    data-year="<?= $s['session_year'] ?>"
                    <?= ($currentSession && $s['session_id'] == $currentSession['session_id']) ? 'selected' : '' ?>>
              <?= h($s['label']) ?> <?= $s['is_current'] ? '(Current)' : '' ?>
            </option>
            <?php endforeach; ?>
          </select>
        </div>

        <div class="form-group mb-0">
          <label class="form-label">Class <span class="req">*</span></label>
          <select id="wClass" class="form-control" onchange="onWizClassChange()">
            <option value="">— Select Class —</option>
            <?php foreach ($allClasses as $c): ?>
            <option value="<?= $c['class_id'] ?>"
                    data-num="<?= $c['class_num'] ?>">
              <?= h($c['label']) ?>
            </option>
            <?php endforeach; ?>
          </select>
        </div>

        <div class="form-group mb-0" id="wGroupWrap" style="display:none">
          <label class="form-label">Group</label>
          <select id="wGroup" class="form-control">
            <option value="each">Every group (one exam for each group)</option>
            <?php foreach ($allGroups as $g): ?>
            <option value="<?= $g['group_id'] ?>">Only <?= h($g['group_name']) ?></option>
            <?php endforeach; ?>
            <option value="">All groups together in one exam</option>
          </select>
          <div class="form-hint"><i class="fas fa-circle-info"></i> "Every group" is best: each group gets its own subjects and its own rank list.</div>
        </div>

      </div>
    </div><!-- /step1 -->

    <!-- ── Step 2: Subject Picker ─── -->
    <div class="wstep-section" id="wsBody2">
      <div class="wizard-section-title"><i class="fas fa-book-open"></i> Select Subjects</div>

      <div class="pick-toolbar">
        <span class="pick-toolbar-label">Untick the subjects that are not in this exam.</span>
        <button class="btn btn-sm btn-outline" type="button" onclick="selectAllSubjects(true)">
          <i class="fas fa-check-double"></i> All
        </button>
        <button class="btn btn-sm btn-outline" type="button" onclick="selectAllSubjects(false)">
          <i class="fas fa-xmark"></i> None
        </button>
        <span class="pick-count-badge" id="pickCountBadge">0</span>
        <span class="pick-toolbar-label">selected</span>
      </div>

      <div id="subjectPickerArea">
        <div class="subject-loading">
          <i class="fas fa-book-open text-muted"></i>
          <p>Select a class in Step 1 first</p>
        </div>
      </div>
    </div><!-- /step2 -->

    <!-- ── Step 3: Configure Marks ─── -->
    <div class="wstep-section" id="wsBody3">
      <div class="wizard-section-title"><i class="fas fa-sliders"></i> Marks &amp; Dates</div>
      <div class="fill-dates">
        <div><label for="fillDate">First exam date</label><input type="date" id="fillDate" class="cfg-input"></div>
        <div><label for="fillTime">Start time</label><input type="time" id="fillTime" class="cfg-input"></div>
        <button type="button" class="btn btn-outline" onclick="fillDates()"><i class="fas fa-wand-magic-sparkles"></i> Fill all dates</button>
        <p>Gives every subject its own day in this order and skips Fridays. You can change any date after that. Dates can also be added later.</p>
      </div>
      <div class="subj-config-list" id="subjConfigList">
        <!-- populated by JS -->
      </div>
    </div><!-- /step3 -->

    <!-- ── Step 4: Review & Confirm ─── -->
    <div class="wstep-section" id="wsBody4">
      <div class="wizard-section-title"><i class="fas fa-circle-check"></i> Review &amp; Create</div>
      <div class="exam-summary-box" id="examSummaryBox">
        <!-- populated by JS -->
      </div>
      <div class="alert alert-info" style="font-size:13px">
        <i class="fas fa-circle-info"></i>
        <div>
          The exam is saved as a <strong>Draft</strong>. Students can not see results yet, and teachers can start to enter marks.
          Next you can make the seat plan and download the admit cards.
        </div>
      </div>
    </div><!-- /step4 -->

  </div><!-- /wizard-body -->

  <!-- Wizard navigation footer -->
  <div class="wizard-nav">
    <button class="btn btn-outline" id="btnWizBack" onclick="wizStep(-1)" style="display:none">
      <i class="fas fa-arrow-left"></i> Back
    </button>
    <div style="display:flex;align-items:center;gap:6px;margin-left:auto">
      <button class="btn btn-outline" onclick="toggleWizard()">
        <i class="fas fa-xmark"></i> Cancel
      </button>
      <button class="btn btn-primary" id="btnWizNext" onclick="wizStep(1)">
        Next <i class="fas fa-arrow-right"></i>
      </button>
    </div>
  </div>

</div><!-- /wizard-panel -->

<!-- ════════════════════════════════════════════════════════════════
     FILTER BAR
     ════════════════════════════════════════════════════════════════ -->
<div class="rs-filterbar">

  <div class="rs-fg">
    <label><i class="fas fa-calendar-alt"></i> Session</label>
    <select id="fSession" class="rs-ctrl" onchange="loadExams()">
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
    <select id="fClass" class="rs-ctrl" onchange="loadExams()">
      <option value="0">All Classes</option>
      <?php foreach ($allClasses as $c): ?>
      <option value="<?= $c['class_id'] ?>"><?= h($c['label']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>

  <!-- Status filter tabs -->
  <div class="rs-status-tabs">
    <button class="rs-stab active" data-status="" onclick="setStatusFilter(this,'')">
      <i class="fas fa-layer-group"></i> All
    </button>
    <button class="rs-stab" data-status="draft" onclick="setStatusFilter(this,'draft')">
      <i class="fas fa-clock"></i> Draft
    </button>
    <button class="rs-stab" data-status="ongoing" onclick="setStatusFilter(this,'ongoing')">
      <i class="fas fa-spinner"></i> On-going
    </button>
    <button class="rs-stab" data-status="published" onclick="setStatusFilter(this,'published')">
      <i class="fas fa-circle-check"></i> Published
    </button>
  </div>

  <!-- Summary count -->
  <span id="examCountLabel" style="font-size:12.5px;font-weight:600;color:var(--text-muted);white-space:nowrap;align-self:flex-end;padding-bottom:2px"></span>
</div>

<!-- Results bar -->
<div class="exam-results-bar">
  <div class="exam-results-count" id="examResultsCount"></div>
</div>

<!-- Exam cards -->
<div class="exams-grid" id="examsGrid">
  <div class="exam-empty">
    <i class="fas fa-spinner spin"></i>
    <h3>Loading exams…</h3>
    <p></p>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════════
     DETAIL DRAWER (exam view)
     ════════════════════════════════════════════════════════════════ -->
<div class="detail-drawer-overlay" id="ddOverlay" onclick="closeDrawer()"></div>
<div class="detail-drawer" id="detailDrawer">
  <div class="dd-header">
    <div style="flex:1;min-width:0">
      <div class="dd-title" id="ddTitle">Exam Details</div>
      <div class="dd-sub" id="ddSub"></div>
    </div>
    <button class="dd-close" onclick="closeDrawer()" title="Close"><i class="fas fa-xmark"></i></button>
  </div>
  <div class="dd-body" id="ddBody">
    <div style="text-align:center;padding:32px;color:var(--text-muted)">
      <i class="fas fa-spinner spin" style="font-size:24px"></i>
    </div>
  </div>
  <div class="dd-footer" id="ddFooter"></div>
</div>

<!-- CSRF holder -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>