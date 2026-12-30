<?php
/**
 * EMS Admin — Sessions AJAX Handler
 * All session actions return JSON. Zero page reloads.
 */
require_once __DIR__ . '/../../includes/admin-session.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok' => false, 'msg' => 'Method not allowed.']); exit;
}
if (!csrf_verify()) {
    echo json_encode(['ok' => false, 'msg' => 'Session expired. Please refresh the page.']); exit;
}

csrf_rotate();
$newToken = csrf_token();

function ok(array $data = []): void {
    global $newToken;
    echo json_encode(array_merge(['ok' => true, 'csrf' => $newToken], $data)); exit;
}
function fail(string $msg): void {
    global $newToken;
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => $newToken]); exit;
}
function sv(string $sql, array $p = []): mixed {
    try { $v = dbQuery($sql,$p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}
function fetchSessions(): array {
    try {
        return dbQuery(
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
        )->fetchAll();
    } catch (Throwable $e) { return []; }
}

$action = trim($_POST['action'] ?? '');

// ── CREATE ────────────────────────────────────────────────────────
if ($action === 'create') {
    $year       = (int)($_POST['session_year'] ?? 0);
    $label      = trim($_POST['label']         ?? '');
    $startDate  = trim($_POST['start_date']    ?? '');
    $endDate    = trim($_POST['end_date']      ?? '');
    $setCurrent = (int)($_POST['set_current']  ?? 0);

    if ($year < 2000 || $year > 2099) fail('Year must be between 2000 and 2099.');
    if (empty($label)) $label = 'Session ' . $year;
    if (mb_strlen($label) > 40) fail('Label must be 40 characters or less.');
    if ($startDate && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate)) fail('Invalid start date.');
    if ($endDate   && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate))   fail('Invalid end date.');
    if ($startDate && $endDate && $endDate < $startDate) fail('End date cannot be before start date.');

    $exists = sv("SELECT COUNT(*) FROM sessions WHERE session_year = ?", [$year]);
    if ($exists > 0) fail("Session $year already exists.");

    try {
        db()->beginTransaction();
        if ($setCurrent) dbQuery("UPDATE sessions SET is_current = 0");
        dbQuery(
            "INSERT INTO sessions (session_year, label, is_current, start_date, end_date) VALUES (?,?,?,?,?)",
            [$year, $label, $setCurrent ? 1 : 0, $startDate ?: null, $endDate ?: null]
        );
        $newId = (int)db()->lastInsertId();
        db()->commit();

        log_activity($_SESSION['ems_uid'], 'create_session', 'sessions', (string)$newId,
            ['session_year' => $year, 'label' => $label, 'set_current' => (bool)$setCurrent]);

        ok([
            'sessions' => fetchSessions(),
            'msg'      => "\"$label\" created successfully." . ($setCurrent ? ' Set as current session.' : ''),
        ]);
    } catch (Throwable $e) {
        db()->rollBack();
        error_log('EMS create_session: ' . $e->getMessage());
        fail('A database error occurred. Please try again.');
    }
}

// ── SET CURRENT ───────────────────────────────────────────────────
if ($action === 'set_current') {
    $sid = (int)($_POST['session_id'] ?? 0);
    if ($sid < 1) fail('Invalid session.');

    try {
        db()->beginTransaction();
        dbQuery("UPDATE sessions SET is_current = 0");
        dbQuery("UPDATE sessions SET is_current = 1 WHERE session_id = ?", [$sid]);
        db()->commit();

        $sLabel = (string)(sv("SELECT label FROM sessions WHERE session_id = ?", [$sid]) ?? '');
        log_activity($_SESSION['ems_uid'], 'set_current_session', 'sessions', (string)$sid, ['label' => $sLabel]);

        ok(['sessions' => fetchSessions(), 'msg' => "\"$sLabel\" is now the active session."]);
    } catch (Throwable $e) {
        db()->rollBack();
        error_log('EMS set_current: ' . $e->getMessage());
        fail('Failed to update. Please try again.');
    }
}

// ── EDIT ──────────────────────────────────────────────────────────
if ($action === 'edit') {
    $sid       = (int)($_POST['session_id'] ?? 0);
    $label     = trim($_POST['label']       ?? '');
    $startDate = trim($_POST['start_date']  ?? '');
    $endDate   = trim($_POST['end_date']    ?? '');

    if ($sid < 1)        fail('Invalid session.');
    if (empty($label))   fail('Label cannot be empty.');
    if (mb_strlen($label) > 40) fail('Label must be 40 characters or less.');
    if ($startDate && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate)) fail('Invalid start date.');
    if ($endDate   && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $endDate))   fail('Invalid end date.');
    if ($startDate && $endDate && $endDate < $startDate) fail('End date cannot be before start date.');

    try {
        dbQuery("UPDATE sessions SET label=?, start_date=?, end_date=? WHERE session_id=?",
            [$label, $startDate ?: null, $endDate ?: null, $sid]);
        log_activity($_SESSION['ems_uid'], 'edit_session', 'sessions', (string)$sid, ['label' => $label]);
        ok(['sessions' => fetchSessions(), 'msg' => "Session updated to \"$label\"."]);
    } catch (Throwable $e) {
        error_log('EMS edit_session: ' . $e->getMessage());
        fail('Failed to update. Please try again.');
    }
}

// ── DELETE ────────────────────────────────────────────────────────
if ($action === 'delete') {
    $sid = (int)($_POST['session_id'] ?? 0);
    if ($sid < 1) fail('Invalid session.');

    $isCurrent = (int)(sv("SELECT is_current FROM sessions WHERE session_id=?", [$sid]) ?? 0);
    if ($isCurrent) fail('Cannot delete the active session. Set another session as current first.');

    $hasData = (int)(sv("SELECT COUNT(*) FROM enrollments   WHERE session_id=?", [$sid]) ?? 0)
             + (int)(sv("SELECT COUNT(*) FROM exams          WHERE session_id=?", [$sid]) ?? 0)
             + (int)(sv("SELECT COUNT(*) FROM class_routine  WHERE session_id=?", [$sid]) ?? 0);
    if ($hasData > 0) fail('This session has linked data and cannot be deleted.');

    try {
        $sLabel = (string)(sv("SELECT label FROM sessions WHERE session_id=?", [$sid]) ?? '');
        dbQuery("DELETE FROM sessions WHERE session_id=?", [$sid]);
        log_activity($_SESSION['ems_uid'], 'delete_session', 'sessions', (string)$sid, ['label' => $sLabel]);
        ok(['session_id' => $sid, 'sessions' => fetchSessions(), 'msg' => "\"$sLabel\" deleted."]);
    } catch (Throwable $e) {
        error_log('EMS delete_session: ' . $e->getMessage());
        fail('Failed to delete. Please try again.');
    }
}

fail('Unknown action.');