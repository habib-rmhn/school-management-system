<?php
/**
 * EMS Admin — Exams AJAX Handler
 * Actions: fetch_exams, fetch_subjects, create_exam, get_exam,
 *          fetch_exam_available_subjects, update_exam_subject,
 *          add_exam_subject, remove_exam_subject, delete_exam,
 *          start_ongoing, revert_to_draft, publish_exam, unpublish_exam, rename_exam
 *
 * Exam status lifecycle: draft -> ongoing -> published (fully manual, button-driven)
 *   draft     = subjects can be edited, teachers enter marks, admit cards available
 *   ongoing   = teachers can no longer change marks; the admin checks and corrects them
 *   published = students see their results, marks are locked
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/exam-rules.php';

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
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}

function realDate(string $d): bool {
    $t = DateTime::createFromFormat('!Y-m-d', $d);
    return $t && $t->format('Y-m-d') === $d;
}

function validateExamSubjectConfig(array $sub, int $i = 0): array {
    $sid    = (int)($sub['subject_id'] ?? 0);
    $hasCq  = (bool)($sub['has_cq'] ?? false);
    $hasMcq = (bool)($sub['has_mcq'] ?? false);

    if ($sid < 1) fail($i ? "Subject #$i is invalid." : 'Invalid subject.');
    if (!$hasCq && !$hasMcq) fail($i ? "Subject #$i must have at least CQ or MCQ." : 'Subject must have at least CQ or MCQ.');

    $cqFull  = $hasCq  ? (int)($sub['cq_full_marks'] ?? 0) : null;
    $mcqFull = $hasMcq ? (int)($sub['mcq_full_marks'] ?? 0) : null;
    if ($hasCq && $cqFull < 1) fail($i ? "CQ marks required for subject #$i." : 'CQ marks are required.');
    if ($hasMcq && $mcqFull < 1) fail($i ? "MCQ marks required for subject #$i." : 'MCQ marks are required.');

    $cqConvert = ($hasCq && ($sub['cq_convert_to'] ?? '') !== '') ? (int)$sub['cq_convert_to'] : null;
    $mcqConvert = ($hasMcq && ($sub['mcq_convert_to'] ?? '') !== '') ? (int)$sub['mcq_convert_to'] : null;
    if ($cqConvert !== null && $cqConvert < 1) fail('CQ convert marks must be greater than zero.');
    if ($mcqConvert !== null && $mcqConvert < 1) fail('MCQ convert marks must be greater than zero.');
    foreach ([$cqFull, $mcqFull, $cqConvert, $mcqConvert] as $n) if ($n !== null && $n > 200) fail('Marks can not be more than 200.');

    $examDate = trim((string)($sub['exam_date'] ?? '')) ?: null;
    if ($examDate && !realDate($examDate)) fail($i ? "Invalid exam date for subject #$i." : 'Invalid exam date.');

    $startTime = trim((string)($sub['start_time'] ?? '')) ?: null;
    if ($startTime && !preg_match('/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/', $startTime)) fail('Invalid start time.');

    $durationMin = ($sub['duration_min'] ?? '') !== '' ? (int)$sub['duration_min'] : null;
    if ($durationMin !== null && ($durationMin < 10 || $durationMin > 360)) fail('Duration must be between 10 and 360 minutes.');

    $passPct = isset($sub['pass_percentage']) && $sub['pass_percentage'] !== '' ? (float)$sub['pass_percentage'] : 33.00;
    if ($passPct < 1 || $passPct > 100) fail('Pass percentage must be between 1 and 100.');

    return [
        'subject_id' => $sid,
        'has_cq' => $hasCq ? 1 : 0,
        'cq_full_marks' => $cqFull,
        'cq_convert_to' => $cqConvert,
        'has_mcq' => $hasMcq ? 1 : 0,
        'mcq_full_marks' => $mcqFull,
        'mcq_convert_to' => $mcqConvert,
        'exam_date' => $examDate,
        'start_time' => $startTime,
        'duration_min' => $durationMin,
        'pass_percentage' => $passPct,
    ];
}

function examRowForEdit(int $examId): array {
    $exam = dbQuery(
        "SELECT e.exam_id, e.exam_name, e.status, e.class_id, e.session_id, e.group_id,
                c.class_num
         FROM exams e
         JOIN classes c ON c.class_id = e.class_id
         WHERE e.exam_id = ?",
        [$examId]
    )->fetch();
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'draft') fail('Move this exam back to draft before editing subjects.');
    return $exam;
}

function subjectBelongsToExamScope(array $exam, int $subjectId): bool {
    $subject = dbQuery(
        "SELECT subject_id, class_id, group_id, is_active FROM subjects WHERE subject_id = ?",
        [$subjectId]
    )->fetch();
    if (!$subject || !(int)$subject['is_active']) return false;
    if ((int)$subject['class_id'] !== (int)$exam['class_id']) return false;

    $classNum = (int)$exam['class_num'];
    $examGroupId = (int)($exam['group_id'] ?? 0);
    $subjectGroupId = (int)($subject['group_id'] ?? 0);

    if ($classNum < group_from_class()) return $subjectGroupId === 0;
    if ($examGroupId > 0) return $subjectGroupId === 0 || $subjectGroupId === $examGroupId;
    return true; // an "All Groups" exam may hold subjects of every group
}

function examSubjectHasMarks(int $examSubjectId): bool {
    return (int)(sv("SELECT COUNT(*) FROM student_marks WHERE exam_subject_id = ?", [$examSubjectId]) ?? 0) > 0;
}

$action = trim($_POST['action'] ?? '');

// ── Helper: fetch exams list with subject counts ──────────────────
function fetchExams(int $sessionId, int $classId, string $status): array {
    $where  = ['1=1'];
    $params = [];
    if ($sessionId > 0) { $where[] = 'e.session_id=?'; $params[] = $sessionId; }
    if ($classId   > 0) { $where[] = 'e.class_id=?';   $params[] = $classId; }
    if ($status !== '') { $where[] = 'e.status=?';      $params[] = $status; }

    return dbQuery(
        "SELECT e.exam_id, e.exam_name, e.status, e.created_at, e.ongoing_at, e.published_at,
                e.class_id, e.session_id, e.group_id,
                c.label AS class_label, c.class_num,
                sess.label AS session_label, sess.session_year,
                g.group_name,
                su.username AS created_by_name,
                COUNT(DISTINCT es.exam_subject_id) AS subject_count,
                MIN(es.exam_date) AS first_date,
                MAX(es.exam_date) AS last_date,
                SUM(COALESCE(es.cq_convert_to, es.cq_full_marks, 0) +
                    COALESCE(es.mcq_convert_to, es.mcq_full_marks, 0)) AS total_marks
         FROM exams e
         JOIN classes c    ON c.class_id   = e.class_id
         JOIN sessions sess ON sess.session_id = e.session_id
         LEFT JOIN `groups` g ON g.group_id  = e.group_id
         JOIN system_users su ON su.sys_uid = e.created_by
         LEFT JOIN exam_subjects es ON es.exam_id = e.exam_id
         WHERE " . implode(' AND ', $where) . "
         GROUP BY e.exam_id
         ORDER BY e.created_at DESC",
        $params
    )->fetchAll();
}

// ── FETCH EXAMS LIST ──────────────────────────────────────────────
if ($action === 'fetch_exams') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $status    = trim($_POST['status']      ?? '');
    try {
        ok(['exams' => fetchExams($sessionId, $classId, $status)]);
    } catch (Throwable $e) {
        error_log('EMS fetch_exams: ' . $e->getMessage());
        fail('Failed to fetch exams.');
    }
}

// ── FETCH SUBJECTS for a class+group (for exam creation) ──────────
if ($action === 'fetch_subjects') {
    $classId = (int)($_POST['class_id'] ?? 0);
    $groupId = (int)($_POST['group_id'] ?? 0) ?: null;
    if ($classId < 1) fail('Invalid class.');

    try {
        $classNum = (int)(sv("SELECT class_num FROM classes WHERE class_id=?", [$classId]) ?? 0);
        if ($classNum < group_from_class()) $groupId = null;

        $where  = 's.class_id=? AND s.is_active=1';
        $params = [$classId];
        if ($classNum < group_from_class()) {
            $where .= ' AND s.group_id IS NULL';
        } elseif ($groupId) {
            $where  .= ' AND (s.group_id IS NULL OR s.group_id=?)';
            $params[] = $groupId;
        }
        // else: a class with groups and "All Groups" selected — show common + every group's subjects

        $subjects = dbQuery(
            "SELECT s.subject_id, s.subject_name, s.subject_code, s.group_id,
                    s.written_marks, s.mcq_marks, s.exam_duration, s.is_choice,
                    g.group_name
             FROM subjects s
             LEFT JOIN `groups` g ON g.group_id = s.group_id
             WHERE $where
             ORDER BY s.group_id IS NULL DESC, g.group_name, s.subject_name",
            $params
        )->fetchAll();

        // Marks of each subject's newest exam, so the same numbers need not be typed again
        $last = [];
        foreach (dbQuery(
            "SELECT es.subject_id, es.cq_full_marks, es.cq_convert_to, es.mcq_full_marks, es.mcq_convert_to, es.duration_min, es.pass_percentage
             FROM exam_subjects es
             JOIN (SELECT MAX(x.exam_subject_id) AS id FROM exam_subjects x JOIN subjects s ON s.subject_id = x.subject_id
                   WHERE s.class_id = ? GROUP BY x.subject_id) newest ON newest.id = es.exam_subject_id", [$classId]
        )->fetchAll() as $r) $last[$r['subject_id']] = $r;
        foreach ($subjects as &$s) $s['last_exam'] = $last[$s['subject_id']] ?? null;
        unset($s);

        ok(['subjects' => $subjects, 'class_num' => $classNum]);
    } catch (Throwable $e) {
        error_log('EMS fetch_subjects: ' . $e->getMessage());
        fail('Failed to fetch subjects.');
    }
}

// ── GET SINGLE EXAM (for edit/view) ──────────────────────────────
if ($action === 'get_exam') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    try {
        $exam = dbQuery(
            "SELECT e.*, c.label AS class_label, c.class_num,
                    sess.label AS session_label, g.group_name
             FROM exams e
             JOIN classes c ON c.class_id=e.class_id
             JOIN sessions sess ON sess.session_id=e.session_id
             LEFT JOIN `groups` g ON g.group_id=e.group_id
             WHERE e.exam_id=?", [$examId]
        )->fetch();
        if (!$exam) fail('Exam not found.');

        $subjects = dbQuery(
            "SELECT es.*, s.subject_name, s.subject_code, s.group_id, g.group_name
             FROM exam_subjects es
             JOIN subjects s ON s.subject_id=es.subject_id
             LEFT JOIN `groups` g ON g.group_id=s.group_id
             WHERE es.exam_id=?
             ORDER BY es.sort_order, s.subject_name",
            [$examId]
        )->fetchAll();

        foreach ($subjects as &$s) $s['has_marks'] = examSubjectHasMarks((int)$s['exam_subject_id']);
        unset($s);
        ok(['exam' => $exam, 'subjects' => $subjects]);
    } catch (Throwable $e) {
        error_log('EMS get_exam: ' . $e->getMessage());
        fail('Failed to fetch exam.');
    }
}

// ── CREATE EXAM ───────────────────────────────────────────────────
// group_id: a group, empty (one exam for the whole class) or 'each' (one exam for every group).
if ($action === 'create_exam') {
    $examName  = trim($_POST['exam_name']  ?? '');
    $classId   = (int)($_POST['class_id']  ?? 0);
    $sessionId = (int)($_POST['session_id']?? 0);
    $each      = ($_POST['group_id'] ?? '') === 'each';
    $groupId   = (int)($_POST['group_id']  ?? 0) ?: null;

    if ($examName === '') fail('Exam name is required.');
    if ($classId   < 1)   fail('Please select a class.');
    if ($sessionId < 1)   fail('Please select a session.');

    $classRow = dbQuery("SELECT class_num, label FROM classes WHERE class_id=?", [$classId])->fetch();
    if (!$classRow) fail('Invalid class.');
    $sessionYear = (string)(sv("SELECT session_year FROM sessions WHERE session_id=?", [$sessionId]) ?? '');
    if ($sessionYear === '') fail('Invalid session.');
    if ((int)$classRow['class_num'] < group_from_class()) { $groupId = null; $each = false; }

    // Session year is added to the exam name when it is not there yet
    if (!str_contains($examName, $sessionYear)) $examName .= ' ' . $sessionYear;
    if (mb_strlen($examName) > 80) fail('Exam name too long (max 80 characters).');

    $subjectData = json_decode((string)($_POST['subjects'] ?? ''), true);
    if (!is_array($subjectData) || !$subjectData) fail('Please configure at least one subject.');

    // Every subject is checked once; only the checked values are saved
    $scope = ['class_id' => $classId, 'class_num' => $classRow['class_num'], 'group_id' => $groupId];
    $configs = [];
    foreach (array_values($subjectData) as $i => $sub) {
        if (!is_array($sub)) fail('Subject #' . ($i + 1) . ' is not valid.');
        $cfg = validateExamSubjectConfig($sub, $i + 1);
        if (isset($configs[$cfg['subject_id']])) fail('Subject #' . ($i + 1) . ' is in the list two times.');
        if (!subjectBelongsToExamScope($scope, $cfg['subject_id'])) fail('Subject #' . ($i + 1) . ' does not belong to this class or group.');
        $configs[$cfg['subject_id']] = $cfg;
    }
    // Listed in exam order: by date and time, subjects without a date last
    uasort($configs, fn($x, $y) => [$x['exam_date'] ?? '9999', $x['start_time'] ?? '99'] <=> [$y['exam_date'] ?? '9999', $y['start_time'] ?? '99']);

    // The exams to make: [group_id, group name]
    $targets = [[$groupId, $groupId ? (string)sv("SELECT group_name FROM `groups` WHERE group_id=?", [$groupId]) : '']];
    if ($groupId && $targets[0][1] === '') fail('Invalid group.');
    if ($each) {
        $targets = dbQuery(
            "SELECT g.group_id, g.group_name FROM `groups` g
             WHERE EXISTS (SELECT 1 FROM enrollments en WHERE en.group_id = g.group_id AND en.class_id = ? AND en.session_id = ?)
             ORDER BY g.group_id", [$classId, $sessionId]
        )->fetchAll(PDO::FETCH_NUM);
        if (!$targets) $targets = dbQuery("SELECT group_id, group_name FROM `groups` ORDER BY group_id")->fetchAll(PDO::FETCH_NUM);
    }
    $made = [];
    foreach ($targets as [$gid, $gname]) {
        $clash = sv("SELECT COUNT(*) FROM exams WHERE exam_name=? AND class_id=? AND session_id=? AND (group_id <=> ? OR group_id IS NULL OR ? IS NULL)",
            [$examName, $classId, $sessionId, $gid, $gid]);
        if ($clash) fail("\"$examName\" already exists for {$classRow['label']}" . ($gname ? " ($gname)" : '') . '. Please use another name.');
        $subs = array_filter($configs, fn($c) => subjectBelongsToExamScope(['group_id' => $gid] + $scope, $c['subject_id']));
        if ($subs) $made[] = [$gid, $gname, array_values($subs)];
    }

    try {
        db()->beginTransaction();
        $examId = 0;
        foreach ($made as [$gid, $gname, $subs]) {
            dbQuery(
                "INSERT INTO exams (exam_name, class_id, session_id, group_id, status, created_by, created_at)
                 VALUES (?, ?, ?, ?, 'draft', ?, NOW())",
                [$examName, $classId, $sessionId, $gid, $_SESSION['ems_uid']]
            );
            $examId = (int)db()->lastInsertId();
            foreach ($subs as $i => $c) {
                dbQuery(
                    "INSERT INTO exam_subjects
                        (exam_id, subject_id, has_mcq, mcq_full_marks, mcq_convert_to,
                         has_cq, cq_full_marks, cq_convert_to, pass_percentage,
                         exam_date, start_time, duration_min, sort_order)
                     VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?,?)",
                    [$examId, $c['subject_id'], $c['has_mcq'], $c['mcq_full_marks'], $c['mcq_convert_to'],
                     $c['has_cq'], $c['cq_full_marks'], $c['cq_convert_to'], $c['pass_percentage'],
                     $c['exam_date'], $c['start_time'], $c['duration_min'], $i]
                );
            }
        }
        db()->commit();
    } catch (Throwable $e) {
        if (db()->inTransaction()) db()->rollBack();
        error_log('EMS create_exam: ' . $e->getMessage());
        fail('Something went wrong. The exam was not created, please try again.');
    }

    log_activity($_SESSION['ems_uid'], 'create_exam', 'exams', (string)$examId,
        ['name' => $examName, 'class' => $classRow['label'], 'class_id' => $classId, 'session_id' => $sessionId, 'exams' => count($made)]);
    ok(['exam_id' => $examId, 'created' => count($made),
        'msg' => "\"$examName\" is ready for {$classRow['label']}" . (count($made) > 1 ? ': ' . implode(', ', array_column($made, 1)) : ($made[0][1] ? " ({$made[0][1]})" : '')) . '.']);
}

// ── RENAME EXAM ───────────────────────────────────────────────────
// The groups of a class share one exam name (4th subjects are found by it), so all of them are renamed together.
if ($action === 'rename_exam') {
    $exam = exam_load((int)($_POST['exam_id'] ?? 0));
    $name = trim($_POST['exam_name'] ?? '');
    if (!$exam) fail('Exam not found.');
    if ($name === '') fail('Exam name is required.');
    if (!str_contains($name, (string)$exam['session_year'])) $name .= ' ' . $exam['session_year'];
    if (mb_strlen($name) > 80) fail('Exam name too long (max 80 characters).');
    if ($name === $exam['exam_name']) ok(['msg' => 'The name is the same as before.']);

    $key = [$exam['class_id'], $exam['session_id']];
    // Changing only capital letters is allowed: the database sees both names as the same.
    if (sv("SELECT COUNT(*) FROM exams WHERE class_id=? AND session_id=? AND exam_name=? AND exam_name<>?", [...$key, $name, $exam['exam_name']])) {
        fail("\"$name\" already exists for {$exam['class_label']}. Please use another name.");
    }
    try {
        $n = dbQuery("UPDATE exams SET exam_name=? WHERE class_id=? AND session_id=? AND exam_name=?", [$name, ...$key, $exam['exam_name']])->rowCount();
        log_activity($_SESSION['ems_uid'], 'edit_exam', 'exams', (string)$exam['exam_id'], ['name' => $name, 'old_name' => $exam['exam_name']]);
        ok(['msg' => "The new name is \"$name\"" . ($n > 1 ? " (all $n groups)." : '.')]);
    } catch (Throwable $e) {
        error_log('EMS rename_exam: ' . $e->getMessage());
        fail('Something went wrong. The name was not changed.');
    }
}

// ── SUBJECTS that can still be added to an exam ──────────────────
if ($action === 'fetch_exam_available_subjects') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    try {
        $exam = examRowForEdit($examId);

        $where = [
            's.class_id = ?',
            's.is_active = 1',
            'NOT EXISTS (SELECT 1 FROM exam_subjects es WHERE es.exam_id = ? AND es.subject_id = s.subject_id)',
        ];
        $params = [(int)$exam['class_id'], $examId];

        if ((int)$exam['class_num'] < group_from_class()) {
            $where[] = 's.group_id IS NULL';
        } elseif (!empty($exam['group_id'])) {
            $where[] = '(s.group_id IS NULL OR s.group_id = ?)';
            $params[] = (int)$exam['group_id'];
        }
        // else: an exam with "All Groups" — show common + every group's subjects

        $subjects = dbQuery(
            "SELECT s.subject_id, s.subject_name, s.subject_code, s.group_id,
                    s.written_marks, s.mcq_marks, s.exam_duration, s.is_choice,
                    g.group_name
             FROM subjects s
             LEFT JOIN `groups` g ON g.group_id = s.group_id
             WHERE " . implode(' AND ', $where) . "
             ORDER BY s.group_id IS NULL DESC, g.group_name, s.subject_name",
            $params
        )->fetchAll();

        ok(['subjects' => $subjects]);
    } catch (Throwable $e) {
        error_log('EMS fetch_exam_available_subjects: ' . $e->getMessage());
        fail('Failed to fetch available subjects.');
    }
}

if ($action === 'update_exam_subject') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    $examSubjectId = (int)($_POST['exam_subject_id'] ?? 0);
    $rawConfig = $_POST['config'] ?? '';
    if ($examId < 1 || $examSubjectId < 1) fail('Invalid subject.');

    $config = json_decode($rawConfig, true);
    if (!is_array($config)) fail('Invalid subject configuration.');

    try {
        $exam = examRowForEdit($examId);
        $current = dbQuery(
            "SELECT * FROM exam_subjects WHERE exam_subject_id = ? AND exam_id = ?",
            [$examSubjectId, $examId]
        )->fetch();
        if (!$current) fail('Exam subject not found.');
        $config['subject_id'] = (int)$current['subject_id'];
        $cfg = validateExamSubjectConfig($config);
        if (!subjectBelongsToExamScope($exam, (int)$cfg['subject_id'])) fail('Subject does not belong to this exam class/group.');

        // Once marks are given, their full marks must stay. Date, time and duration may still change.
        if (examSubjectHasMarks($examSubjectId)) {
            foreach (['has_mcq', 'mcq_full_marks', 'mcq_convert_to', 'has_cq', 'cq_full_marks', 'cq_convert_to', 'pass_percentage'] as $k) {
                if ((float)$cfg[$k] !== (float)$current[$k]) fail('Marks are already given in this subject, so only the date, time and duration can be changed.');
            }
        }

        dbQuery(
            "UPDATE exam_subjects
             SET has_mcq = ?, mcq_full_marks = ?, mcq_convert_to = ?,
                 has_cq = ?, cq_full_marks = ?, cq_convert_to = ?,
                 pass_percentage = ?, exam_date = ?, start_time = ?, duration_min = ?
             WHERE exam_subject_id = ? AND exam_id = ?",
            [
                $cfg['has_mcq'], $cfg['mcq_full_marks'], $cfg['mcq_convert_to'],
                $cfg['has_cq'], $cfg['cq_full_marks'], $cfg['cq_convert_to'],
                $cfg['pass_percentage'], $cfg['exam_date'], $cfg['start_time'], $cfg['duration_min'],
                $examSubjectId, $examId,
            ]
        );

        log_activity($_SESSION['ems_uid'], 'update_exam_subject', 'exam_subjects', (string)$examSubjectId, [
            'exam_id' => $examId,
            'subject_id' => (int)$cfg['subject_id'],
        ]);

        ok(['msg' => 'Subject configuration updated.']);
    } catch (Throwable $e) {
        error_log('EMS update_exam_subject: ' . $e->getMessage());
        fail('Failed to update subject.');
    }
}

if ($action === 'add_exam_subject') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    $rawConfig = $_POST['config'] ?? '';
    if ($examId < 1) fail('Invalid exam.');

    $config = json_decode($rawConfig, true);
    if (!is_array($config)) fail('Invalid subject configuration.');

    try {
        $exam = examRowForEdit($examId);
        $cfg = validateExamSubjectConfig($config);
        if (!subjectBelongsToExamScope($exam, (int)$cfg['subject_id'])) fail('Subject does not belong to this exam class/group.');

        $exists = (int)(sv("SELECT COUNT(*) FROM exam_subjects WHERE exam_id = ? AND subject_id = ?", [$examId, (int)$cfg['subject_id']]) ?? 0);
        if ($exists) fail('This subject is already selected for the exam.');

        $sortOrder = (int)(sv("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM exam_subjects WHERE exam_id = ?", [$examId]) ?? 0);

        dbQuery(
            "INSERT INTO exam_subjects
                (exam_id, subject_id, has_mcq, mcq_full_marks, mcq_convert_to,
                 has_cq, cq_full_marks, cq_convert_to, pass_percentage,
                 exam_date, start_time, duration_min, sort_order)
             VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?,?)",
            [
                $examId, (int)$cfg['subject_id'], $cfg['has_mcq'], $cfg['mcq_full_marks'], $cfg['mcq_convert_to'],
                $cfg['has_cq'], $cfg['cq_full_marks'], $cfg['cq_convert_to'], $cfg['pass_percentage'],
                $cfg['exam_date'], $cfg['start_time'], $cfg['duration_min'], $sortOrder,
            ]
        );
        $examSubjectId = (int)db()->lastInsertId();

        log_activity($_SESSION['ems_uid'], 'add_exam_subject', 'exam_subjects', (string)$examSubjectId, [
            'exam_id' => $examId,
            'subject_id' => (int)$cfg['subject_id'],
        ]);

        ok(['msg' => 'Subject added to exam.', 'exam_subject_id' => $examSubjectId]);
    } catch (Throwable $e) {
        error_log('EMS add_exam_subject: ' . $e->getMessage());
        fail('Failed to add subject.');
    }
}

if ($action === 'remove_exam_subject') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    $examSubjectId = (int)($_POST['exam_subject_id'] ?? 0);
    if ($examId < 1 || $examSubjectId < 1) fail('Invalid subject.');

    try {
        $exam = examRowForEdit($examId);
        $row = dbQuery(
            "SELECT es.exam_subject_id, es.subject_id, s.subject_name
             FROM exam_subjects es
             JOIN subjects s ON s.subject_id = es.subject_id
             WHERE es.exam_subject_id = ? AND es.exam_id = ?",
            [$examSubjectId, $examId]
        )->fetch();
        if (!$row) fail('Exam subject not found.');

        $subjectCount = (int)(sv("SELECT COUNT(*) FROM exam_subjects WHERE exam_id = ?", [$examId]) ?? 0);
        if ($subjectCount <= 1) fail('At least one subject must remain in the exam.');
        if (examSubjectHasMarks($examSubjectId)) fail('Cannot remove this subject because marks have already been submitted.');

        dbQuery("DELETE FROM exam_subjects WHERE exam_subject_id = ? AND exam_id = ?", [$examSubjectId, $examId]);

        log_activity($_SESSION['ems_uid'], 'remove_exam_subject', 'exam_subjects', (string)$examSubjectId, [
            'exam_id' => $examId,
            'subject_id' => (int)$row['subject_id'],
            'subject_name' => $row['subject_name'],
        ]);

        ok(['msg' => '"' . $row['subject_name'] . '" removed from exam.']);
    } catch (Throwable $e) {
        error_log('EMS remove_exam_subject: ' . $e->getMessage());
        fail('Failed to remove subject.');
    }
}

// ── DELETE EXAM ───────────────────────────────────────────────────
if ($action === 'delete_exam') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    $exam = dbQuery("SELECT exam_name, status FROM exams WHERE exam_id=?", [$examId])->fetch();
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'draft') fail('Cannot delete an exam that is on-going or published. Move it back to draft first.');

    // Check if marks have been submitted
    $hasMarks = (int)(sv("SELECT COUNT(*) FROM student_marks sm JOIN exam_subjects es ON es.exam_subject_id=sm.exam_subject_id WHERE es.exam_id=?", [$examId]) ?? 0);
    if ($hasMarks > 0) fail("Cannot delete: $hasMarks mark records exist. Remove marks first.");

    try {
        $name = $exam['exam_name'];
        dbQuery("DELETE FROM exams WHERE exam_id=?", [$examId]); // cascades to exam_subjects
        log_activity($_SESSION['ems_uid'], 'delete_exam', 'exams', (string)$examId, ['name' => $name]);
        ok(['exam_id' => $examId, 'msg' => "\"$name\" deleted."]);
    } catch (Throwable $e) {
        error_log('EMS delete_exam: ' . $e->getMessage());
        fail('Failed to delete exam.');
    }
}

// ── PHASE TRANSITIONS: draft -> ongoing -> published (and back) ───
// draft -> ongoing (closes marks entry for teachers)
if ($action === 'start_ongoing') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    $exam = dbQuery("SELECT exam_name, status, session_id FROM exams WHERE exam_id=?", [$examId])->fetch();
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'draft') fail('Exam is already on-going or published.');

    $subCount = (int)(sv("SELECT COUNT(*) FROM exam_subjects WHERE exam_id=?", [$examId]) ?? 0);
    if ($subCount < 1) fail('Cannot start: no subjects configured for this exam.');

    try {
        dbQuery("UPDATE exams SET status='ongoing', ongoing_at=NOW() WHERE exam_id=?", [$examId]);
        log_activity($_SESSION['ems_uid'], 'start_ongoing_exam', 'exams', (string)$examId, ['name' => $exam['exam_name']]);
        ok(['msg' => "\"" . $exam['exam_name'] . "\" is now on-going. Teachers can no longer change its marks."]);
    } catch (Throwable $e) {
        error_log('EMS start_ongoing: ' . $e->getMessage());
        fail('Failed to start on-going phase.');
    }
}

// ongoing -> draft (opens marks entry for teachers again; marks are kept)
if ($action === 'revert_to_draft') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    $exam = dbQuery("SELECT exam_name, status, session_id FROM exams WHERE exam_id=?", [$examId])->fetch();
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'ongoing') fail('Only an on-going exam can be reverted to draft.');

    try {
        dbQuery("UPDATE exams SET status='draft', ongoing_at=NULL WHERE exam_id=?", [$examId]);
        log_activity($_SESSION['ems_uid'], 'revert_exam_to_draft', 'exams', (string)$examId, ['name' => $exam['exam_name']]);
        ok(['msg' => "\"" . $exam['exam_name'] . "\" moved back to draft. Teachers can enter marks again."]);
    } catch (Throwable $e) {
        error_log('EMS revert_to_draft: ' . $e->getMessage());
        fail('Failed to revert exam to draft.');
    }
}

// ── PUBLISH / UNPUBLISH RESULTS (ongoing <-> published) ────────────
if ($action === 'publish_exam') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    $exam   = exam_load($examId);
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] === 'published') fail('Exam is already published.');
    if ($exam['status'] === 'draft') fail('Move the exam to On-going before publishing results.');
    if (!exam_subjects($examId)) fail('This exam has no subjects, so it cannot be published.');

    $missing = exam_missing_marks($exam);
    if ($missing && !(int)($_POST['force'] ?? 0)) {
        ok(['needs_confirm' => true, 'missing_count' => count($missing), 'missing_list' => array_slice($missing, 0, 5)]);
    }
    try {
        $count = exam_publish($examId);
        log_activity($_SESSION['ems_uid'], 'publish_exam', 'exams', (string)$examId, ['name' => $exam['exam_name'], 'rebuilt' => $count]);
        ok(['msg' => "\"{$exam['exam_name']}\" results published: $count student(s) ranked."]);
    } catch (Throwable $e) {
        error_log('EMS publish_exam: ' . $e->getMessage());
        fail('Something went wrong. Results were not published, please try again.');
    }
}

if ($action === 'unpublish_exam') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    $exam   = exam_load($examId);
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'published') fail('Exam is not published.');
    try {
        exam_unpublish($examId);
        log_activity($_SESSION['ems_uid'], 'unpublish_exam', 'exams', (string)$examId, ['name' => $exam['exam_name']]);
        ok(['msg' => "\"{$exam['exam_name']}\" is hidden from students again. You can change the marks now."]);
    } catch (Throwable $e) {
        error_log('EMS unpublish_exam: ' . $e->getMessage());
        fail('Something went wrong. Nothing was changed, please try again.');
    }
}

fail('Unknown action.');