<?php
/**
 * EMS Teacher — Upload Marks  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Enter MCQ/CQ marks for any subject the teacher teaches, in any
 * exam that's still open (draft) for editing. Grades and pass/fail
 * are shown live as the teacher types (instant feedback), but the
 * numbers that actually get saved are always recalculated on the
 * server — the client's preview is just a preview.
 *
 * Once admin publishes an exam, it disappears from the selector here
 * and can no longer be edited (server enforces this even if the page
 * was already open when publish happened).
 *
 * All data loads via AJAX (ajax/marks.php) — no page reload.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = 'Upload Marks';
$activeNav  = 'marks';
$breadcrumb = ['Upload Marks'];

// Pre-selection hints from today.php's "Marks" button (class_id + subject_id).
$presetClassId   = isset($_GET['class_id'])   ? (int)$_GET['class_id']   : null;
$presetSubjectId = isset($_GET['subject_id']) ? (int)$_GET['subject_id'] : null;
$presetExamSubjectId = isset($_GET['exam_subject_id']) ? (int)$_GET['exam_subject_id'] : null; // from the dashboard

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title"><i class="fas fa-pencil" style="color:var(--primary);margin-right:8px"></i>Upload Marks</div>
      <div class="page-sub"><i class="fas fa-circle-info"></i> Choose a subject, write the marks, then press Save</div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR / NO-SESSION / NO-ASSIGNMENTS STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="marksError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="marksErrorText">Something went wrong.</span>
  <button type="button" class="btn btn-sm btn-outline" id="marksErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<div id="noSessionAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>There's no active academic session set right now. Please contact your school admin office.</span>
</div>

<div id="noAssignmentsAlert" class="alert alert-info" style="display:none">
  <i class="fas fa-circle-check"></i>
  <span>You have no exams open for marks entry right now. Once your admin creates one for a subject you teach, it will appear here.</span>
</div>

<div id="lockedAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-lock"></i>
  <span id="lockedAlertText">Marks entry for this exam is closed. Please ask the admin if something must be changed.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     EXAM + SUBJECT SELECTOR
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="selectorCard" style="display:none">
  <div class="card-body">
    <div class="mk-switch">
      <button type="button" class="btn btn-outline" id="backBtn"><i class="fas fa-arrow-left"></i> All Subjects</button>
      <select id="assignSelect" class="form-control" aria-label="Exam and subject"></select>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MARKS SCHEME INFO CARD
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="schemeCard" style="display:none">
  <div class="card-body">
    <div class="scheme-row" id="schemeRow"></div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     SUBJECTS TO CHOOSE FROM (before one is open)
     ═══════════════════════════════════════════════════════════════ -->
<div id="marksPrompt">
  <div class="alert alert-info" id="pickNote" style="display:none"><i class="fas fa-circle-info"></i><span id="pickNoteText"></span></div>
  <div class="mk-picks" id="pickList">
    <div class="card"><div class="empty-state"><i class="fas fa-spinner fa-spin"></i><p>Loading your subjects…</p></div></div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING SKELETON
     ═══════════════════════════════════════════════════════════════ -->
<div id="marksSkeleton" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading student list…</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     EMPTY ROSTER
     ═══════════════════════════════════════════════════════════════ -->
<div id="marksEmptyRoster" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-user-slash"></i>
    <h3>No students in this class</h3>
    <p>There are no active students enrolled for this exam's class.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PROGRESS BAR + SAVE (top)
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="progressBarWrap" style="display:none">
  <div class="mk-progressbar">
    <div class="mk-progress-info">
      <div class="progress-bar"><div class="progress-fill" id="progressFill" style="width:0%"></div></div>
      <div class="mk-progress-text"><b id="progressCount">0</b> of <span id="progressTotal">0</span> students done</div>
    </div>
    <button type="button" class="btn btn-primary" id="saveBtnTop">
      <i class="fas fa-floppy-disk"></i> Save Marks
    </button>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MARKS ENTRY TABLE
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="rosterCard" style="display:none">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-users"></i> <span id="rosterTitle">Student List</span></div>
    <span class="badge badge-green" id="rosterCountBadge"></span>
  </div>
  <div class="table-wrap">
    <table class="ems-table mk-table" id="marksTable">
      <thead><tr id="marksTableHead"></tr></thead>
      <tbody id="marksTableBody"></tbody>
    </table>
  </div>
  <div class="card-footer mk-savebar">
    <div class="mk-progress-text"><b id="progressCountBottom">0</b> of <span id="progressTotalBottom">0</span> students done</div>
    <button type="button" class="btn btn-primary btn-lg" id="saveBtnBottom">
      <i class="fas fa-floppy-disk"></i> Save Marks
    </button>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<!-- CSRF token for AJAX requests -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php
$pageData['presetClassId'] = $presetClassId;
$pageData['presetSubjectId'] = $presetSubjectId;
$pageData['presetExamSubjectId'] = $presetExamSubjectId;


require_once __DIR__ . '/includes/teacher-footer.php';
?>