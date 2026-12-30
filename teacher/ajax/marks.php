<?php
/**
 * EMS Teacher — Upload Marks AJAX Handler
 * ─────────────────────────────────────────────────────────────────
 * Actions:
 *   fetch_assignments – list of (exam + subject) combos this teacher
 *                       may enter marks for: only DRAFT exams, only
 *                       subjects they actually teach in that class.
 *   fetch_marks        – roster + existing raw marks for one
 *                       exam_subject, plus its MCQ/CQ configuration.
 *   save_marks         – bulk upsert. Grade/GPA/pass-fail are always
 *                       computed HERE, server-side — the client's
 *                       live preview is for feedback only and is
 *                       never trusted.
 *
 * Business rules enforced (per spec):
 *   - Marks are only editable while the exam is still 'draft'.
 *     Once admin publishes, this endpoint refuses all writes.
 *   - A subject with both MCQ and CQ requires a student to pass each
 *     part separately AND the combined total, all at pass_percentage.
 *   - Raw marks may be entered on a different scale than the final
 *     total (e.g. out of 30) and are converted to the configured
 *     scale (e.g. scaled to 50) before grading.
 *   - A row is only saved once every applicable component (MCQ if
 *     used, CQ if used) has a valid value — partial rows are skipped
 *     so "marked_count" elsewhere in the system keeps meaning
 *     "fully entered", not "touched".
 */
require_once __DIR__ . '/../../includes/teacher-session.php';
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
$myUid    = $_SESSION['ems_uid'];

function ok(array $data = []): void {
    global $newToken;
    echo json_encode(array_merge(['ok' => true, 'csrf' => $newToken], $data)); exit;
}
function fail(string $msg): void {
    global $newToken;
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => $newToken]); exit;
}

function tsafeRow(string $sql, array $p = []): ?array {
    try { $r = dbQuery($sql, $p)->fetch(); return $r ?: null; }
    catch (Throwable $e) { error_log('EMS teacher marks tsafeRow: ' . $e->getMessage()); return null; }
}
function tsafeAll(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); }
    catch (Throwable $e) { error_log('EMS teacher marks tsafeAll: ' . $e->getMessage()); return []; }
}
function tsafeVal(string $sql, array $p = []): mixed {
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { error_log('EMS teacher marks tsafeVal: ' . $e->getMessage()); return null; }
}

// Loads one exam_subject + its parent exam, or null if it doesn't exist.
function loadExamSubject(int $examSubjectId): ?array {
    return tsafeRow(
        "SELECT es.exam_subject_id, es.exam_id, es.subject_id,
                es.has_mcq, es.mcq_full_marks, es.mcq_convert_to,
                es.has_cq, es.cq_full_marks, es.cq_convert_to,
                es.pass_percentage, es.exam_date,
                ex.exam_name, ex.class_id, ex.group_id AS exam_group_id, ex.session_id, ex.status AS exam_status,
                c.label AS class_label, g.group_name,
                sub.subject_name, sub.subject_code, sub.is_choice, sub.group_id AS subj_group_id
         FROM exam_subjects es
         JOIN exams ex     ON ex.exam_id     = es.exam_id
         JOIN classes c    ON c.class_id     = ex.class_id
         LEFT JOIN `groups` g ON g.group_id    = ex.group_id
         JOIN subjects sub ON sub.subject_id = es.subject_id
         WHERE es.exam_subject_id = ?",
        [$examSubjectId]
    );
}

// Confirms this teacher actually teaches this subject in this class this session.
function teacherOwnsSubject(string $uid, int $sessionId, int $classId, int $subjectId): bool {
    return tsafeVal(
        "SELECT 1 FROM class_routine
         WHERE teacher_uid = ? AND session_id = ? AND class_id = ? AND subject_id = ? LIMIT 1",
        [$uid, $sessionId, $classId, $subjectId]
    ) !== null;
}

/** Students who sit this exam subject. The same rule as the admin pages and the results. */
function subjectRoster(array $es): array {
    static $cache = [];
    $exam = ['exam_id' => $es['exam_id'], 'class_id' => $es['class_id'], 'session_id' => $es['session_id'], 'group_id' => $es['exam_group_id']];
    $all  = $cache[$es['exam_id']] ??= exam_students($exam);
    return array_values(array_filter($all, fn($st) => exam_subject_applies($st, $es, (int)$es['exam_group_id'])));
}

/** Stops with a clear reason when teachers may not change marks any more. */
function requireOpenExam(array $es): void {
    if ($es['exam_status'] === 'draft') return;
    fail($es['exam_status'] === 'published'
        ? 'The results of this exam are published, so marks can no longer be changed.'
        : 'Marks entry for this exam is closed. Please ask the admin to open it again.');
}

$action = trim($_POST['action'] ?? '');

// ── Current academic session (used to scope every action below) ────
$session = tsafeRow("SELECT session_id, session_year FROM sessions WHERE is_current = 1 LIMIT 1");
$sid     = $session['session_id']   ?? null;
$sYear   = $session['session_year'] ?? null;

// ═══════════════════════════════════════════════════════════════════
//  ACTION: fetch_assignments
// ═══════════════════════════════════════════════════════════════════
if ($action === 'fetch_assignments') {
    if ($sid === null) {
        ok(['no_session' => true, 'assignments' => []]);
    }

    $rows = tsafeAll(
        "SELECT es.exam_subject_id, ex.exam_id, ex.exam_name, ex.class_id, ex.group_id AS exam_group_id, es.subject_id,
                c.label AS class_label, g.group_name, sub.subject_name, sub.subject_code, es.exam_date,
                ex.session_id, sub.is_choice, sub.group_id AS subj_group_id,
                es.has_mcq, es.mcq_full_marks, es.has_cq, es.cq_full_marks
         FROM exam_subjects es
         JOIN exams   ex  ON ex.exam_id     = es.exam_id
         JOIN subjects sub ON sub.subject_id = es.subject_id
         JOIN classes  c  ON c.class_id      = ex.class_id
         LEFT JOIN `groups` g ON g.group_id    = ex.group_id
         WHERE ex.status = 'draft' AND ex.session_id = ?
         AND EXISTS (
             SELECT 1 FROM class_routine cr
             WHERE cr.teacher_uid = ? AND cr.session_id = ex.session_id
             AND cr.class_id = ex.class_id AND cr.subject_id = es.subject_id
         )
         ORDER BY (es.exam_date IS NULL) ASC, es.exam_date ASC, ex.exam_name ASC",
        [$sid, $myUid]
    );

    ok([
        'no_session'   => false,
        'session_year' => $sYear,
        'assignments'  => array_map(function ($r) {
            $have  = array_flip(array_column(tsafeAll("SELECT enrollment_id FROM student_marks WHERE exam_subject_id = ? AND total_marks IS NOT NULL", [$r['exam_subject_id']]), 'enrollment_id'));
            $sit   = array_filter(subjectRoster($r), fn($st) => !(int)$st['is_excluded']);
            return [
                'exam_subject_id' => (int)$r['exam_subject_id'],
                'exam_id'         => (int)$r['exam_id'],
                'class_id'        => (int)$r['class_id'],
                'subject_id'      => (int)$r['subject_id'],
                'exam_name'       => $r['exam_name'],
                'class_label'     => $r['class_label'],
                'group_name'      => $r['group_name'],
                'subject_name'    => $r['subject_name'],
                'subject_code'    => $r['subject_code'],
                'exam_date'       => $r['exam_date'] ? date('d M Y', strtotime($r['exam_date'])) : null,
                'total_students'  => count($sit),
                'entered_count'   => count(array_filter($sit, fn($st) => isset($have[$st['enrollment_id']]))),
            ];
        }, $rows),
    ]);
}

// ═══════════════════════════════════════════════════════════════════
//  ACTION: fetch_marks
// ═══════════════════════════════════════════════════════════════════
if ($action === 'fetch_marks') {
    if ($sid === null) fail('There is no active academic session right now.');

    $examSubjectId = (int)($_POST['exam_subject_id'] ?? 0);
    if ($examSubjectId < 1) fail('Please choose an exam and subject.');

    $es = loadExamSubject($examSubjectId);
    if (!$es) fail('That exam subject could not be found.');
    if ((int)$es['session_id'] !== (int)$sid) fail('That exam belongs to a different session.');
    requireOpenExam($es);
    if (!teacherOwnsSubject($myUid, (int)$sid, (int)$es['class_id'], (int)$es['subject_id'])) {
        fail('You are not assigned to teach this subject in this class.');
    }

    $roster = subjectRoster($es);

    $students = [];
    if (!empty($roster)) {
        $enrollmentIds = array_column($roster, 'enrollment_id');
        $placeholders  = implode(',', array_fill(0, count($enrollmentIds), '?'));

        $existingRows = tsafeAll(
            "SELECT enrollment_id, mcq_marks_raw, cq_marks_raw, total_marks, grade, grade_point, subject_status, is_locked
             FROM student_marks
             WHERE exam_subject_id = ? AND enrollment_id IN ($placeholders)",
            array_merge([$examSubjectId], $enrollmentIds)
        );
        $existingByEnrollment = [];
        foreach ($existingRows as $er) { $existingByEnrollment[(int)$er['enrollment_id']] = $er; }

        foreach ($roster as $r) {
            $eid = (int)$r['enrollment_id'];
            $ex  = $existingByEnrollment[$eid] ?? null;
            $students[] = [
                'enrollment_id'  => $eid,
                'student_id'     => $r['student_id'],
                'full_name'      => $r['full_name'],
                'is_fourth'      => (int)$r['fourth_subject_id'] === (int)$es['subject_id'],
                'roll_number'    => $r['roll_number'] !== null ? (int)$r['roll_number'] : null,
                'mcq_raw'        => $ex && $ex['mcq_marks_raw'] !== null ? (float)$ex['mcq_marks_raw'] : null,
                'cq_raw'         => $ex && $ex['cq_marks_raw']  !== null ? (float)$ex['cq_marks_raw']  : null,
                'total_marks'    => $ex && $ex['total_marks']   !== null ? (float)$ex['total_marks']   : null,
                'grade'          => $ex['grade'] ?? null,
                'grade_point'    => $ex && $ex['grade_point'] !== null ? (float)$ex['grade_point'] : null,
                'subject_status' => $ex['subject_status'] ?? null,
                // No marks but a total of 0 = the student was absent (the admin page saves it the same way).
                'is_absent'      => $ex && $ex['total_marks'] !== null && $ex['mcq_marks_raw'] === null && $ex['cq_marks_raw'] === null,
                'is_excluded'    => (bool)(int)$r['is_excluded'],
                'photo_url'      => student_photo($r['photo_path'], $r['gender']),
                'is_locked'      => $ex ? (bool)$ex['is_locked'] : false,
            ];
        }
    }

    ok([
        'no_session' => false,
        'config' => [
            'exam_subject_id'  => (int)$es['exam_subject_id'],
            'exam_name'        => $es['exam_name'],
            'class_label'      => $es['class_label'],
            'group_name'       => $es['group_name'],
            'subject_name'     => $es['subject_name'],
            'subject_code'     => $es['subject_code'],
            'is_choice'        => (bool)$es['is_choice'],
            // is_fourth_subject = true when this is an other-group choice subject
            // that students take as their 4th (bonus) subject.
            // For these, subject F does NOT fail the student overall;
            // only GP above 2.00 contributes as a bonus to their GPA.
            'is_fourth_subject'=> (bool)$es['is_choice'] && ((int)$es['subj_group_id'] !== (int)$es['exam_group_id']),
            'has_mcq'          => (bool)$es['has_mcq'],
            'mcq_full_marks'   => $es['mcq_full_marks']   !== null ? (float)$es['mcq_full_marks']   : null,
            'mcq_convert_to'   => $es['mcq_convert_to']   !== null ? (float)$es['mcq_convert_to']   : null,
            'has_cq'           => (bool)$es['has_cq'],
            'cq_full_marks'    => $es['cq_full_marks']    !== null ? (float)$es['cq_full_marks']    : null,
            'cq_convert_to'    => $es['cq_convert_to']    !== null ? (float)$es['cq_convert_to']    : null,
            'pass_percentage'  => (float)$es['pass_percentage'],
            'exam_date'        => $es['exam_date'] ? date('d M Y', strtotime($es['exam_date'])) : null,
        ],
        'students' => $students,
    ]);
}

// ═══════════════════════════════════════════════════════════════════
//  ACTION: save_marks
// ═══════════════════════════════════════════════════════════════════
if ($action === 'save_marks') {
    if ($sid === null) fail('There is no active academic session right now.');

    $examSubjectId = (int)($_POST['exam_subject_id'] ?? 0);
    $recordsRaw    = $_POST['records'] ?? '';

    if ($examSubjectId < 1) fail('Please choose an exam and subject.');

    $es = loadExamSubject($examSubjectId);
    if (!$es) fail('That exam subject could not be found.');
    if ((int)$es['session_id'] !== (int)$sid) fail('That exam belongs to a different session.');
    requireOpenExam($es);
    if (!teacherOwnsSubject($myUid, (int)$sid, (int)$es['class_id'], (int)$es['subject_id'])) {
        fail('You are not assigned to teach this subject in this class.');
    }

    $records = json_decode($recordsRaw, true);
    if (!is_array($records) || empty($records)) fail('No marks were submitted.');

    $hasMcq   = (bool)$es['has_mcq'];
    $hasCq    = (bool)$es['has_cq'];
    $mcqFull  = $es['mcq_full_marks'] !== null ? (float)$es['mcq_full_marks'] : null;
    $cqFull   = $es['cq_full_marks']  !== null ? (float)$es['cq_full_marks']  : null;

    // ── Rebuild the valid, active roster server-side ─────────────────
    // Uses the same choice-subject filtering as fetch_marks so a teacher
    // can never accidentally save marks for a student who doesn't take
    // this subject (e.g. a student whose eliminated_subject_id matches).
    $validEnrollmentIds = array_map('intval', array_column(subjectRoster($es), 'enrollment_id'));
    $validSet = array_flip($validEnrollmentIds);

    // ── Skip any rows already locked (published mid-session, defensive) ──
    $lockedSet = [];
    if (!empty($validEnrollmentIds)) {
        $placeholders = implode(',', array_fill(0, count($validEnrollmentIds), '?'));
        $lockedRows = tsafeAll(
            "SELECT enrollment_id FROM student_marks
             WHERE exam_subject_id = ? AND is_locked = 1 AND enrollment_id IN ($placeholders)",
            array_merge([$examSubjectId], $validEnrollmentIds)
        );
        foreach ($lockedRows as $lr) { $lockedSet[(int)$lr['enrollment_id']] = true; }
    }

    $toSave  = [];   // eid => [mcq_raw, cq_raw, mcq_conv, cq_conv, total, grade, gp, status]
    $toClear = [];   // rows the teacher emptied again
    $skippedIncomplete = 0;
    $skippedInvalid    = 0;
    $skippedLocked     = 0;

    foreach ($records as $rec) {
        if (!is_array($rec)) continue;
        $eid = (int)($rec['enrollment_id'] ?? 0);
        if (!isset($validSet[$eid])) continue; // not a real active roster member — silently ignore

        if (isset($lockedSet[$eid])) { $skippedLocked++; continue; }

        if (!empty($rec['absent'])) {
            $toSave[$eid] = ['mcq_raw' => null, 'cq_raw' => null, 'mcq_conv' => null, 'cq_conv' => null,
                             'total' => 0, 'grade' => 'F', 'gp' => 0.00, 'status' => 'fail'];
            continue;
        }
        if (!empty($rec['clear'])) { $toClear[] = $eid; continue; }

        $mcqRawIn = $rec['mcq_raw'] ?? null;
        $cqRawIn  = $rec['cq_raw']  ?? null;
        if (($mcqRawIn !== null && $mcqRawIn !== '' && !is_numeric($mcqRawIn)) || ($cqRawIn !== null && $cqRawIn !== '' && !is_numeric($cqRawIn))) { $skippedInvalid++; continue; }
        $mcqRaw   = ($mcqRawIn === null || $mcqRawIn === '') ? null : (float)$mcqRawIn;
        $cqRaw    = ($cqRawIn  === null || $cqRawIn  === '') ? null : (float)$cqRawIn;

        // Every applicable component must be present to save this row at all.
        if ($hasMcq && $mcqRaw === null) { $skippedIncomplete++; continue; }
        if ($hasCq  && $cqRaw  === null) { $skippedIncomplete++; continue; }

        // Range validation for whichever components are configured.
        if ($hasMcq && $mcqFull !== null && ($mcqRaw < 0 || $mcqRaw > $mcqFull)) { $skippedInvalid++; continue; }
        if ($hasCq  && $cqFull  !== null && ($cqRaw  < 0 || $cqRaw  > $cqFull))  { $skippedInvalid++; continue; }

        $m = exam_compute_marks($es, $mcqRaw, $cqRaw);
        $toSave[$eid] = [
            'mcq_raw' => $m['mcq_marks_raw'], 'cq_raw' => $m['cq_marks_raw'],
            'mcq_conv' => $m['mcq_marks_converted'], 'cq_conv' => $m['cq_marks_converted'],
            'total' => $m['total_marks'], 'grade' => $m['grade'], 'gp' => $m['grade_point'], 'status' => $m['subject_status'],
        ];
    }

    if (!$toSave && !$toClear) {
        ok([
            'saved' => false, 'total_saved' => 0,
            'skipped_incomplete' => $skippedIncomplete, 'skipped_invalid' => $skippedInvalid, 'skipped_locked' => $skippedLocked,
            'msg' => 'No rows were complete enough to save yet.',
        ]);
    }

    // ── Mark vs update, for the activity log ──────────────────────────
    $touched       = array_merge(array_keys($toSave), $toClear);
    $placeholders  = implode(',', array_fill(0, count($touched), '?'));
    $existingCount = (int)(tsafeVal(
        "SELECT COUNT(*) FROM student_marks WHERE exam_subject_id = ? AND enrollment_id IN ($placeholders)",
        array_merge([$examSubjectId], $touched)
    ) ?? 0);
    $actionType = $existingCount > 0 ? 'update_marks' : 'submit_marks';

    try {
        $pdo = db();
        $pdo->beginTransaction();

        $stmt = $pdo->prepare(
            "INSERT INTO student_marks
                (enrollment_id, exam_subject_id, mcq_marks_raw, mcq_marks_converted, cq_marks_raw, cq_marks_converted,
                 total_marks, grade, grade_point, subject_status, submitted_by, submitted_at, is_locked)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), 0)
             ON DUPLICATE KEY UPDATE
                mcq_marks_raw = VALUES(mcq_marks_raw), mcq_marks_converted = VALUES(mcq_marks_converted),
                cq_marks_raw  = VALUES(cq_marks_raw),  cq_marks_converted  = VALUES(cq_marks_converted),
                total_marks = VALUES(total_marks), grade = VALUES(grade), grade_point = VALUES(grade_point),
                subject_status = VALUES(subject_status), updated_at = NOW()"
        );

        foreach ($toSave as $eid => $v) {
            $stmt->execute([
                $eid, $examSubjectId, $v['mcq_raw'], $v['mcq_conv'], $v['cq_raw'], $v['cq_conv'],
                $v['total'], $v['grade'], $v['gp'], $v['status'], $myUid,
            ]);
        }

        foreach ($toClear as $eid) {
            dbQuery("DELETE FROM student_marks WHERE exam_subject_id = ? AND enrollment_id = ? AND is_locked = 0", [$examSubjectId, $eid]);
        }

        exam_after_marks_change((int)$es['exam_id'], $touched);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('EMS teacher save_marks: ' . $e->getMessage());
        fail('Failed to save marks. Please try again.');
    }

    log_activity($myUid, $actionType, 'exam_subject', (string)$examSubjectId, [
        'class_label'  => $es['exam_name'] . ' — ' . $es['class_label'] . ($es['group_name'] ? ' (' . $es['group_name'] . ')' : ''),
        'subject_name' => $es['subject_name'],
        'count'        => count($touched),
        'session_year' => $sYear,
    ]);

    ok([
        'saved'              => true,
        'action'             => $actionType,
        'total_saved'        => count($touched),
        'cleared'            => $toClear,
        'skipped_incomplete' => $skippedIncomplete,
        'skipped_invalid'    => $skippedInvalid,
        'skipped_locked'     => $skippedLocked,
        'exam_name'          => $es['exam_name'],
        'subject_name'       => $es['subject_name'],
        'results' => array_map(function ($v, $eid) {
            return ['enrollment_id' => $eid, 'total' => $v['total'], 'grade' => $v['grade'], 'grade_point' => $v['gp'], 'status' => $v['status']];
        }, $toSave, array_keys($toSave)),
    ]);
}

fail('Unknown action.');