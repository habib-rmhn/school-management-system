<?php
/**
 * EMS Admin — Sessions Management (AJAX, no page reload)
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Sessions';
$activeNav  = 'sessions';
$breadcrumb = ['Academic Setup', 'Sessions'];

// Initial data — JS owns state after load
function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$initialSessions = safeRows(
    "SELECT s.session_id, s.session_year, s.label, s.is_current,
            s.start_date, s.end_date,
            COUNT(DISTINCT e.enrollment_id)  AS total_enrollments,
            COUNT(DISTINCT CASE WHEN e.status='active' THEN e.enrollment_id END) AS active_enrollments,
            COUNT(DISTINCT ex.exam_id)       AS exam_count,
            COUNT(DISTINCT cr.routine_id)    AS routine_count
     FROM sessions s
     LEFT JOIN enrollments   e  ON e.session_id  = s.session_id
     LEFT JOIN exams          ex ON ex.session_id  = s.session_id
     LEFT JOIN class_routine  cr ON cr.session_id  = s.session_id
     GROUP BY s.session_id
     ORDER BY s.session_year DESC"
);

// Existing years for quick-pill disabled state
$existingYears = array_column($initialSessions, 'session_year');

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Academic Sessions</div>
      <div class="page-sub">
        <i class="fas fa-rotate"></i>
        Manage academic years &amp; set the active session
        <span style="font-size:4px">●</span>
        <span id="hdrCount" style="color:var(--text-muted)">—</span>
      </div>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary" onclick="openCreateModal()">
        <i class="fas fa-plus"></i> New Session
      </button>
    </div>
  </div>
</div>

<!-- ══ Current session banner (dynamic) ══════════════════════════ -->
<div id="bannerWrap"></div>

<!-- ══ Sessions list (dynamic) ═══════════════════════════════════ -->
<div style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
  <div style="font-size:13px;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em">
    All Sessions
  </div>
  <div style="font-size:12.5px;color:var(--text-muted)">
    <i class="fas fa-circle-info"></i>
    Only one session can be active at a time
  </div>
</div>

<div id="sessionList">
  <div style="text-align:center;padding:48px;color:var(--text-muted)">
    <i class="fas fa-spinner spin" style="font-size:28px"></i>
    <p style="margin-top:12px">Loading sessions…</p>
  </div>
</div>

<!-- Info note -->
<div class="alert alert-info" style="margin-top:20px">
  <i class="fas fa-circle-info"></i>
  <div>
    <strong>How sessions work:</strong>
    Sessions are permanent records — they are never deleted once they have data.
    Each year, create the new session and click <strong>"Set as Current"</strong>.
    All previous data stays fully accessible in student histories and reports.
    Empty sessions (no enrollments, exams, or routines) can be deleted.
  </div>
</div>

<!-- CSRF token -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php $pageData = ['year' => (int)date('Y'), 'sessions' => array_values($initialSessions), 'existingYears' => array_map('intval', $existingYears)]; ?>

<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>