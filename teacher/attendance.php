<?php
/**
 * EMS Teacher — Attendance  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Mark or update attendance for any class the teacher is assigned
 * to, on any date. Nobody is marked until the teacher does it. For
 * speed: tap the few who are Absent or Late, then "Others Present"
 * marks everyone who is left. Saving needs every student marked.
 *
 * All data loads via AJAX (ajax/attendance.php) — no page reload.
 * Arriving from today.php's "Attendance" button pre-selects the
 * right class via ?class_id=&group_id= query parameters.
 */
require_once __DIR__ . '/../includes/teacher-session.php';

$pageTitle  = 'Attendance';
$activeNav  = 'attendance';
$breadcrumb = ['Attendance'];

// Pre-selection hints from today.php / dashboard.php quick links.
$presetClassId = isset($_GET['class_id']) ? (int)$_GET['class_id'] : null;
$presetGroupRaw = $_GET['group_id'] ?? '';
$presetGroupId = ($presetGroupRaw === '' || $presetGroupRaw === 'null') ? null : (int)$presetGroupRaw;

$todayIso = date('Y-m-d');

require_once __DIR__ . '/includes/teacher-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title"><i class="fas fa-calendar-check" style="color:var(--primary);margin-right:8px"></i>Attendance</div>
      <div class="page-sub"><i class="fas fa-circle-info"></i> Mark or update attendance for any of your classes</div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ERROR / NO-SESSION / NO-CLASSES STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="attError" class="alert alert-danger" style="display:none">
  <i class="fas fa-circle-exclamation"></i>
  <span id="attErrorText">Something went wrong.</span>
  <button type="button" class="btn btn-sm btn-outline" id="attErrorRetry" style="margin-left:auto">
    <i class="fas fa-rotate"></i> Try Again
  </button>
</div>

<div id="noSessionAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>There's no active academic session set right now. Please contact your school admin office.</span>
</div>

<div id="noClassesAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>You haven't been assigned to any class yet. Please contact your school admin office.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     CLASS + DATE SELECTOR
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="selectorCard">
  <div class="card-body">
    <div class="att-toolbar">
      <div class="form-group att-tb-field">
        <label class="form-label" for="classSelect">Class</label>
        <select id="classSelect" class="form-control" disabled>
          <option value="">Loading your classes…</option>
        </select>
      </div>
      <div class="form-group att-tb-field att-tb-date">
        <label class="form-label" for="dateInput">Date</label>
        <input type="date" id="dateInput" class="form-control" value="<?= h($todayIso) ?>" max="<?= h($todayIso) ?>">
      </div>
    </div>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     ALREADY MARKED BANNER (info) — shown when a record exists for
     the selected class+date
     ═══════════════════════════════════════════════════════════════ -->
<div id="alreadyMarkedAlert" class="alert alert-info" style="display:none">
  <i class="fas fa-clock-rotate-left"></i>
  <span id="alreadyMarkedText"></span>
</div>

<div id="fridayAlert" class="alert alert-warning" style="display:none">
  <i class="fas fa-calendar-xmark"></i>
  <span>This day is a <strong>Friday</strong>. The school is closed on Friday, so please check the date.</span>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PROMPT (before any class is chosen)
     ═══════════════════════════════════════════════════════════════ -->
<div id="attPrompt" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-hand-pointer"></i>
    <h3>Choose a class to begin</h3>
    <p>Pick a class and a date above, and your student list will load automatically.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING SKELETON
     ═══════════════════════════════════════════════════════════════ -->
<div id="attSkeleton" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading student list…</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     EMPTY ROSTER
     ═══════════════════════════════════════════════════════════════ -->
<div id="attEmptyRoster" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-user-slash"></i>
    <h3>No students in this class</h3>
    <p>There are no active students enrolled in this class for the current session.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     BULK ACTIONS + LIVE COUNTS
     ═══════════════════════════════════════════════════════════════ -->
<div class="card att-bulkbar-card" id="bulkBarWrap" style="display:none">
  <div class="att-bulkbar">
    <div class="att-bulk-actions">
      <button type="button" class="btn btn-sm btn-outline" id="markAllPresentBtn">
        <i class="fas fa-check"></i> <span>All Present</span>
      </button>
      <button type="button" class="btn btn-sm btn-outline" id="markAllAbsentBtn">
        <i class="fas fa-xmark"></i> <span>All Absent</span>
      </button>
    </div>
    <div class="att-counts" id="attCounts">
      <span class="att-count-pill acp-present"><i class="fas fa-check"></i> <b id="cntPresent">0</b> Present</span>
      <span class="att-count-pill acp-absent"><i class="fas fa-xmark"></i> <b id="cntAbsent">0</b> Absent</span>
      <span class="att-count-pill acp-late"><i class="fas fa-clock"></i> <b id="cntLate">0</b> Late</span>
      <span class="att-count-pill acp-none"><b id="cntNone">0</b> Not marked</span>
    </div>
    <button type="button" class="btn btn-primary" id="saveBtnTop">
      <i class="fas fa-floppy-disk"></i> Save Attendance
    </button>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     STUDENT LIST
     ═══════════════════════════════════════════════════════════════ -->
<div class="card" id="rosterCard" style="display:none">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-users"></i> <span id="rosterTitle">Student List</span></div>
    <span class="badge badge-green" id="rosterCountBadge"></span>
  </div>
  <div id="rosterBody"></div>
  <div class="card-footer att-savebar">
    <div class="att-counts" id="attCountsBottom">
      <span class="att-count-pill acp-present"><i class="fas fa-check"></i> <b id="cntPresentBottom">0</b> Present</span>
      <span class="att-count-pill acp-absent"><i class="fas fa-xmark"></i> <b id="cntAbsentBottom">0</b> Absent</span>
      <span class="att-count-pill acp-late"><i class="fas fa-clock"></i> <b id="cntLateBottom">0</b> Late</span>
      <span class="att-count-pill acp-none"><b id="cntNoneBottom">0</b> Not marked</span>
    </div>
    <button type="button" class="btn btn-primary btn-lg" id="saveBtnBottom">
      <i class="fas fa-floppy-disk"></i> Save Attendance
    </button>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<!-- CSRF token for AJAX requests -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php
// ── Page-specific JS — passed to the footer's $pageJs slot ────────
$pageData['presetClassId'] = $presetClassId;
$pageData['presetGroupId'] = $presetGroupId;


require_once __DIR__ . '/includes/teacher-footer.php';
?>