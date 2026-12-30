<?php
/**
 * EMS Admin — Subjects AJAX Handler
 * Returns JSON for all subject actions.
 * Called exclusively by subjects.php via fetch().
 */
require_once __DIR__ . '/../../includes/admin-session.php';

header('Content-Type: application/json; charset=utf-8');

// Only POST allowed
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok' => false, 'msg' => 'Method not allowed.']); exit;
}

// CSRF
if (!csrf_verify()) {
    echo json_encode(['ok' => false, 'msg' => 'Session expired. Please refresh the page.']); exit;
}

// Rotate CSRF token and send new one back with every response
csrf_rotate();
$newToken = csrf_token();

$action = trim($_POST['action'] ?? '');

// ── Helpers ───────────────────────────────────────────────────────
function ok(array $data = []): void {
    global $newToken;
    echo json_encode(array_merge(['ok' => true, 'csrf' => $newToken], $data));
    exit;
}
function fail(string $msg): void {
    global $newToken;
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => $newToken]);
    exit;
}
function safeVal(string $sql, array $p = []): mixed {
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}

/**
 * Parses written_marks, mcq_marks, exam_duration, is_choice from POST.
 * $groupId here is the FINAL resolved group_id (null unless a specific group
 * was chosen for a subject), so is_choice is forced to null when
 * not applicable — never trust the client toggle alone.
 * Returns ['written_marks'=>?int,'mcq_marks'=>?int,'exam_duration'=>?int,'is_choice'=>?int] or calls fail().
 */
function parseExamInfo(?int $groupId): array {
    $writtenRaw  = trim($_POST['written_marks'] ?? '');
    $mcqRaw      = trim($_POST['mcq_marks'] ?? '');
    $durationRaw = trim($_POST['exam_duration'] ?? '');
    $choiceRaw   = trim($_POST['is_choice'] ?? '');

    $written = null;
    if ($writtenRaw !== '') {
        if (!is_numeric($writtenRaw) || (int)$writtenRaw < 0 || (int)$writtenRaw > 32767) fail('Written marks must be a valid positive number.');
        $written = (int)$writtenRaw;
    }

    $mcq = null;
    if ($mcqRaw !== '') {
        if (!is_numeric($mcqRaw) || (int)$mcqRaw < 0 || (int)$mcqRaw > 32767) fail('MCQ marks must be a valid positive number.');
        $mcq = (int)$mcqRaw;
    }

    // Exam duration is stored in total minutes (int) so other pages can compute exam end times, etc.
    $duration = null;
    if ($durationRaw !== '') {
        if (!is_numeric($durationRaw) || (int)$durationRaw <= 0 || (int)$durationRaw > 1440) fail('Exam duration must be a valid number of minutes (1-1440).');
        $duration = (int)$durationRaw;
    }

    // is_choice only ever applies once a SPECIFIC group is selected (group subjects);
    // force null otherwise regardless of what the client sent.
    $isChoice = null;
    if ($groupId !== null && ($choiceRaw === '0' || $choiceRaw === '1')) {
        $isChoice = (int)$choiceRaw;
    }

    return [
        'written_marks' => $written,
        'mcq_marks'     => $mcq,
        'exam_duration' => $duration,
        'is_choice'     => $isChoice,
    ];
}

// ── CREATE ────────────────────────────────────────────────────────
if ($action === 'create') {
    $classId = (int)($_POST['class_id']    ?? 0);
    $groupId = (int)($_POST['group_id']    ?? 0) ?: null;
    $name    = trim($_POST['subject_name'] ?? '');
    $code    = strtoupper(trim($_POST['subject_code'] ?? '')) ?: null;

    if ($classId < 1)    fail('Please select a class.');
    if (empty($name))    fail('Subject name is required.');
    if (mb_strlen($name) > 80) fail('Subject name is too long (max 80 characters).');
    if ($code && strlen($code) > 10) fail('Subject code max 10 characters.');

    $classRow = dbQuery("SELECT class_num, label FROM classes WHERE class_id=?", [$classId])->fetch();
    if (!$classRow) fail('Invalid class.');

    if ((int)$classRow['class_num'] < group_from_class()) $groupId = null;

    $exam = parseExamInfo($groupId);

    // Duplicate name
    $dup = safeVal("SELECT COUNT(*) FROM subjects WHERE class_id=? AND group_id<=>? AND subject_name=? AND is_active=1", [$classId, $groupId, $name]);
    if ($dup > 0) fail("\"$name\" already exists for this class/group.");

    // Subject code is informational — same code (e.g. 101 for Bangla) can appear in multiple classes.

    try {
        dbQuery("INSERT INTO subjects (subject_name, subject_code, class_id, group_id, written_marks, mcq_marks, exam_duration, is_choice, is_active) VALUES (?,?,?,?,?,?,?,?,1)",
            [$name, $code, $classId, $groupId, $exam['written_marks'], $exam['mcq_marks'], $exam['exam_duration'], $exam['is_choice']]);
        $newId = (int)db()->lastInsertId();

        // Fetch group name for response
        $groupName = null;
        if ($groupId) {
            $groupName = safeVal("SELECT group_name FROM `groups` WHERE group_id=?", [$groupId]);
        }

        log_activity($_SESSION['ems_uid'], 'create_subject', 'subjects', (string)$newId,
            ['name' => $name, 'class_id' => $classId]);

        ok([
            'subject'    => [
                'subject_id'    => $newId,
                'subject_name'  => $name,
                'subject_code'  => $code,
                'class_id'      => $classId,
                'class_num'     => (int)$classRow['class_num'],
                'class_label'   => $classRow['label'],
                'group_id'      => $groupId,
                'group_name'    => $groupName,
                'written_marks' => $exam['written_marks'],
                'mcq_marks'     => $exam['mcq_marks'],
                'exam_duration' => $exam['exam_duration'],
                'is_choice'     => $exam['is_choice'],
                'is_active'     => 1,
                'exam_count'    => 0,
                'routine_count' => 0,
            ],
            'msg' => "\"$name\" added successfully.",
        ]);
    } catch (Throwable $e) {
        error_log('EMS create_subject: ' . $e->getMessage());
        fail('Database error. Please try again.');
    }
}

// ── EDIT ──────────────────────────────────────────────────────────
if ($action === 'edit') {
    $subjectId = (int)($_POST['subject_id']   ?? 0);
    $groupId   = (int)($_POST['group_id']     ?? 0) ?: null;
    $name      = trim($_POST['subject_name']  ?? '');
    $code      = strtoupper(trim($_POST['subject_code'] ?? '')) ?: null;

    if ($subjectId < 1) fail('Invalid subject.');
    if (empty($name))   fail('Subject name is required.');
    if (mb_strlen($name) > 80) fail('Name too long (max 80 characters).');
    if ($code && strlen($code) > 10) fail('Code max 10 characters.');

    $sub = dbQuery("SELECT s.*, c.class_num FROM subjects s JOIN classes c ON c.class_id=s.class_id WHERE s.subject_id=?", [$subjectId])->fetch();
    if (!$sub) fail('Subject not found.');

    $classId  = (int)$sub['class_id'];
    $classNum = (int)$sub['class_num'];
    if ($classNum < group_from_class()) $groupId = null;

    $exam = parseExamInfo($groupId);

    // Dupe name check (exclude self)
    $dup = safeVal("SELECT COUNT(*) FROM subjects WHERE class_id=? AND group_id<=>? AND subject_name=? AND subject_id!=? AND is_active=1",
        [$classId, $groupId, $name, $subjectId]);
    if ($dup > 0) fail("\"$name\" already exists for this class/group.");

    // Code is informational — no uniqueness enforced.

    try {
        dbQuery("UPDATE subjects SET subject_name=?, subject_code=?, group_id=?, written_marks=?, mcq_marks=?, exam_duration=?, is_choice=? WHERE subject_id=?",
            [$name, $code, $groupId, $exam['written_marks'], $exam['mcq_marks'], $exam['exam_duration'], $exam['is_choice'], $subjectId]);

        $groupName = $groupId ? safeVal("SELECT group_name FROM `groups` WHERE group_id=?", [$groupId]) : null;

        log_activity($_SESSION['ems_uid'], 'edit_subject', 'subjects', (string)$subjectId, ['name' => $name]);

        ok([
            'subject_id'    => $subjectId,
            'subject_name'  => $name,
            'subject_code'  => $code,
            'group_id'      => $groupId,
            'group_name'    => $groupName,
            'written_marks' => $exam['written_marks'],
            'mcq_marks'     => $exam['mcq_marks'],
            'exam_duration' => $exam['exam_duration'],
            'is_choice'     => $exam['is_choice'],
            'msg'           => "\"$name\" updated successfully.",
        ]);
    } catch (Throwable $e) {
        error_log('EMS edit_subject: ' . $e->getMessage());
        fail('Failed to update. Please try again.');
    }
}

// ── TOGGLE ACTIVE ─────────────────────────────────────────────────
if ($action === 'toggle') {
    $subjectId = (int)($_POST['subject_id'] ?? 0);
    if ($subjectId < 1) fail('Invalid subject.');

    $sub = dbQuery("SELECT subject_name, is_active FROM subjects WHERE subject_id=?", [$subjectId])->fetch();
    if (!$sub) fail('Subject not found.');

    $newActive = $sub['is_active'] ? 0 : 1;

    if ($newActive === 0) {
        $inUse = (int)(safeVal("SELECT COUNT(*) FROM exam_subjects WHERE subject_id=?", [$subjectId]) ?? 0);
        if ($inUse > 0) fail("Cannot deactivate: used in $inUse exam(s). Remove from those exams first.");
    }

    dbQuery("UPDATE subjects SET is_active=? WHERE subject_id=?", [$newActive, $subjectId]);
    log_activity($_SESSION['ems_uid'], 'toggle_subject', 'subjects', (string)$subjectId,
        ['name' => $sub['subject_name'], 'active' => $newActive]);

    ok([
        'subject_id' => $subjectId,
        'is_active'  => $newActive,
        'msg'        => '"' . $sub['subject_name'] . '" ' . ($newActive ? 'activated.' : 'deactivated.'),
    ]);
}

// ── DELETE ────────────────────────────────────────────────────────
if ($action === 'delete') {
    $subjectId = (int)($_POST['subject_id'] ?? 0);
    if ($subjectId < 1) fail('Invalid subject.');

    $sub = dbQuery("SELECT subject_name FROM subjects WHERE subject_id=?", [$subjectId])->fetch();
    if (!$sub) fail('Subject not found.');

    $inExams    = (int)(safeVal("SELECT COUNT(*) FROM exam_subjects  WHERE subject_id=?", [$subjectId]) ?? 0);
    $inRoutines = (int)(safeVal("SELECT COUNT(*) FROM class_routine  WHERE subject_id=?", [$subjectId]) ?? 0);
    if ($inExams + $inRoutines > 0) {
        $parts = [];
        if ($inExams    > 0) $parts[] = "$inExams exam(s)";
        if ($inRoutines > 0) $parts[] = "$inRoutines routine slot(s)";
        fail('Cannot delete: used in ' . implode(', ', $parts) . '. Deactivate it instead.');
    }

    dbQuery("DELETE FROM subjects WHERE subject_id=?", [$subjectId]);
    log_activity($_SESSION['ems_uid'], 'delete_subject', 'subjects', (string)$subjectId,
        ['name' => $sub['subject_name']]);

    ok(['subject_id' => $subjectId, 'msg' => '"' . $sub['subject_name'] . '" deleted.']);
}

// ── FETCH ALL (for initial load / refresh) ────────────────────────
if ($action === 'fetch') {
    $rows = dbQuery(
        "SELECT s.subject_id, s.subject_name, s.subject_code, s.is_active,
                s.class_id, s.group_id,
                s.written_marks, s.mcq_marks, s.exam_duration, s.is_choice,
                c.class_num, c.label AS class_label,
                g.group_name,
                (SELECT COUNT(*) FROM exam_subjects  es WHERE es.subject_id = s.subject_id) AS exam_count,
                (SELECT COUNT(*) FROM class_routine  cr WHERE cr.subject_id = s.subject_id) AS routine_count
         FROM subjects s
         JOIN classes c ON c.class_id = s.class_id
         LEFT JOIN `groups` g ON g.group_id = s.group_id
         ORDER BY c.class_num, g.group_id IS NULL DESC, g.group_name, s.subject_name"
    )->fetchAll();
    ok(['subjects' => $rows]);
}

fail('Unknown action.');