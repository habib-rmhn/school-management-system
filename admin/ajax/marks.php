<?php
/**
 * EMS Admin — Marks Entry AJAX Handler  (admin/ajax/marks.php)
 *
 * Actions:
 *   fetch_exams_for_marks   — list exams (with session/class filter)
 *   fetch_marks_sheet       — students + existing marks for exam+subject
 *   fetch_subject_progress  — per-subject entered/total counts (tab dots)
 *   save_marks              — insert/update marks, compute grade/GPA, log
 *   clear_subject_marks     — wipe one subject's marks (admin only)
 *   get_exam_summary        — per-student totals for an exam
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/exam-rules.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok' => false, 'msg' => 'Method not allowed.']); exit;
}
if (!csrf_verify()) {
    echo json_encode(['ok' => false, 'msg' => 'Session expired. Please refresh.']); exit;
}

csrf_rotate();
$newToken = csrf_token();

function ok(array $d = []): void  { global $newToken; echo json_encode(array_merge(['ok'=>true,'csrf'=>$newToken],$d)); exit; }
function fail(string $m): void    { global $newToken; echo json_encode(['ok'=>false,'msg'=>$m,'csrf'=>$newToken]); exit; }
function sv(string $sql,array $p=[]): mixed { try{$v=dbQuery($sql,$p)->fetchColumn();return $v!==false?$v:null;}catch(Throwable $e){return null;} }
function rows(string $sql,array $p=[]): array { try{return dbQuery($sql,$p)->fetchAll();}catch(Throwable $e){return [];} }

$action = trim($_POST['action'] ?? '');
$uid    = $_SESSION['ems_uid'];

/** Students who sit one subject of an exam, tagged main / fourth / compulsory for the row badge. */
function subjectRoster(array $exam, array $subject, ?array $everyone = null): array {
    $out = [];
    foreach ($everyone ?? exam_students($exam) as $st) {
        if (!exam_subject_applies($st, $subject, (int)($exam['group_id'] ?? 0))) continue;
        $sid = (int)$subject['subject_id'];
        $st['subject_role'] = (int)$st['fourth_subject_id'] === $sid ? 'fourth'
            : ((int)$subject['is_choice'] && (int)$st['main_subject_id'] === $sid ? 'main' : 'compulsory');
        $out[] = $st;
    }
    return $out;
}

// ═════════════════════════════════════════════════════════════════
// ACTION: fetch_exams_for_marks
// Returns exams list for marks page selector
// ═════════════════════════════════════════════════════════════════
if ($action === 'fetch_exams_for_marks') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $where     = ['1=1'];
    $params    = [];
    if ($sessionId > 0) { $where[] = 'e.session_id=?'; $params[] = $sessionId; }
    if ($classId   > 0) { $where[] = 'e.class_id=?';   $params[] = $classId; }
    try {
        $exams = rows(
            "SELECT e.exam_id, e.exam_name, e.status, e.session_id, e.class_id,
                    c.label AS class_label, sess.label AS session_label, sess.session_year,
                    e.group_id, g.group_name,
                    COUNT(DISTINCT es.exam_subject_id) AS subject_count
             FROM exams e
             JOIN classes c ON c.class_id=e.class_id
             JOIN sessions sess ON sess.session_id=e.session_id
             LEFT JOIN `groups` g ON g.group_id=e.group_id
             LEFT JOIN exam_subjects es ON es.exam_id=e.exam_id
             WHERE " . implode(' AND ',$where) . "
             GROUP BY e.exam_id
             ORDER BY sess.session_year DESC, e.created_at DESC",
            $params
        );
        ok(['exams' => $exams]);
    } catch (Throwable $e) {
        fail('Failed to fetch exams.');
    }
}

// ═════════════════════════════════════════════════════════════════
// ACTION: fetch_marks_sheet
// Returns students + subjects + existing marks for exam+subject
// ═════════════════════════════════════════════════════════════════
if ($action === 'fetch_marks_sheet') {
    $examId     = (int)($_POST['exam_id']     ?? 0);
    $subjectIdx = (int)($_POST['subject_idx'] ?? 0); // 0-based index into exam_subjects
    if ($examId < 1) fail('Invalid exam.');

    try {
        $exam = exam_load($examId);
        if (!$exam) fail('Exam not found.');
        $subjects = exam_subjects($examId);
        if (!$subjects) fail('No subjects configured for this exam.');

        // Clamp subject index
        if ($subjectIdx < 0 || $subjectIdx >= count($subjects)) $subjectIdx = 0;
        $curSubj = $subjects[$subjectIdx];
        $esId    = (int)$curSubj['exam_subject_id'];

        $students = subjectRoster($exam, $curSubj);

        // Get existing marks for this subject
        $existingMarks = [];
        if (!empty($students)) {
            $eIds   = array_column($students, 'enrollment_id');
            $placeholders = implode(',', array_fill(0, count($eIds), '?'));
            $mRows  = rows(
                "SELECT * FROM student_marks
                 WHERE exam_subject_id=? AND enrollment_id IN ($placeholders)",
                array_merge([$esId], $eIds)
            );
            foreach ($mRows as $m) {
                $existingMarks[(int)$m['enrollment_id']] = $m;
            }
        }

        ok([
            'exam'           => $exam,
            'subjects'       => $subjects,
            'subject_idx'    => $subjectIdx,
            'current_subject'=> $curSubj,
            'students'       => $students,
            'marks'          => $existingMarks,
        ]);
    } catch (Throwable $e) {
        error_log('EMS fetch_marks_sheet: ' . $e->getMessage());
        fail('Failed to load marks sheet.');
    }
}

// ═════════════════════════════════════════════════════════════════
// ACTION: fetch_subject_progress
// Returns, for every subject in the exam, how many eligible students
// already have a saved mark (total_marks IS NOT NULL) vs. the total
// eligible student count — computed straight from the DB so the
// subject-tab progress dots are accurate for every admin on every
// page load, not just the tab that happens to be open right now.
// ═════════════════════════════════════════════════════════════════
if ($action === 'fetch_subject_progress') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    try {
        $exam = exam_load($examId);
        if (!$exam) fail('Exam not found.');
        $subjects = exam_subjects($examId);
        $everyone = exam_students($exam, $subjects);
        $have = [];
        foreach (rows(
            "SELECT sm.exam_subject_id, sm.enrollment_id FROM student_marks sm
             JOIN exam_subjects es ON es.exam_subject_id=sm.exam_subject_id
             WHERE es.exam_id=? AND sm.total_marks IS NOT NULL", [$examId]) as $m) {
            $have[(int)$m['exam_subject_id']][(int)$m['enrollment_id']] = true;
        }
        $progress = [];
        foreach ($subjects as $es) {
            $esId = (int)$es['exam_subject_id'];
            $ids  = array_column(array_filter(subjectRoster($exam, $es, $everyone), fn($st) => !(int)$st['is_excluded']), 'enrollment_id');
            $progress[$esId] = [
                'total'   => count($ids),
                'entered' => count(array_filter($ids, fn($id) => isset($have[$esId][(int)$id]))),
            ];
        }

        ok([
            'total_students' => null, // deprecated — per-subject totals now in progress
            'entered'        => $progress,
        ]);
    } catch (Throwable $e) {
        error_log('EMS fetch_subject_progress: ' . $e->getMessage());
        fail('Failed to load subject progress.');
    }
}

// ═════════════════════════════════════════════════════════════════
// ACTION: save_marks
// Accepts JSON array of { enrollment_id, mcq_raw, cq_raw, absent, clear }: only the
// rows that were changed. A row with one part missing is left out and reported back.
// Computes grade/GPA inline, upserts student_marks, rebuilds summary
// ═════════════════════════════════════════════════════════════════
if ($action === 'save_marks') {
    $examSubjectId = (int)($_POST['exam_subject_id'] ?? 0);
    $marksJson     = trim($_POST['marks_data'] ?? '');

    if ($examSubjectId < 1)   fail('Invalid exam subject.');
    if (empty($marksJson))    fail('No marks data received.');

    $marksData = json_decode($marksJson, true);
    if (!is_array($marksData)) fail('Invalid marks format.');

    // Load exam subject config
    $es = dbQuery(
        "SELECT es.*, s.subject_name, s.is_choice, s.group_id AS subj_group_id
         FROM exam_subjects es JOIN subjects s ON s.subject_id=es.subject_id
         WHERE es.exam_subject_id=?", [$examSubjectId]
    )->fetch();
    if (!$es) fail('Exam subject not found.');
    $exam   = exam_load((int)$es['exam_id']);
    $roster = array_column(subjectRoster($exam, $es), 'full_name', 'enrollment_id');

    // The admin can change marks at any time, even after publishing. Check everything first, then save.
    $toSave = []; $toClear = []; $incomplete = [];
    foreach ($marksData as $row) {
        if (!is_array($row)) continue;
        $enrollId = (int)($row['enrollment_id'] ?? 0);
        if (!isset($roster[$enrollId])) continue; // does not sit this subject
        if (!empty($row['absent'])) {
            $toSave[$enrollId] = ['mcq_marks_raw' => null, 'mcq_marks_converted' => null, 'cq_marks_raw' => null, 'cq_marks_converted' => null,
                'total_marks' => 0, 'grade' => 'F', 'grade_point' => 0.00, 'subject_status' => 'fail'];
            continue;
        }
        if (!empty($row['clear'])) { $toClear[] = $enrollId; continue; }
        $raw = ['mcq' => null, 'cq' => null];
        foreach (['mcq', 'cq'] as $part) {
            $v = $row["{$part}_raw"] ?? '';
            if (!(int)$es["has_$part"] || $v === '' || $v === null) continue;
            $max = (float)$es["{$part}_full_marks"];
            if (!is_numeric($v) || $v < 0 || $v > $max) {
                fail(strtoupper($part) . " marks of {$roster[$enrollId]} must be between 0 and " . (int)$max . '. Nothing was saved.');
            }
            $raw[$part] = (float)$v;
        }
        // Like the teacher page: MCQ and CQ are both needed. No marks in one part is written as 0.
        if (((int)$es['has_mcq'] && $raw['mcq'] === null) || ((int)$es['has_cq'] && $raw['cq'] === null)) { $incomplete[] = $enrollId; continue; }
        $toSave[$enrollId] = exam_compute_marks($es, $raw['mcq'], $raw['cq']);
    }

    if (!$toSave && !$toClear) {
        ok(['saved' => 0, 'marks' => [], 'cleared' => [], 'incomplete' => $incomplete, 'msg' => 'Nothing to save.']);
    }

    try {
        db()->beginTransaction();
        $locked = $exam['status'] === 'published' ? 1 : 0;
        foreach ($toSave as $enrollId => $m) {
            dbQuery(
                "INSERT INTO student_marks
                     (enrollment_id, exam_subject_id, mcq_marks_raw, mcq_marks_converted, cq_marks_raw, cq_marks_converted,
                      total_marks, grade, grade_point, subject_status, submitted_by, submitted_at, is_locked)
                 VALUES (?,?, ?,?, ?,?, ?,?,?,?, ?,NOW(),?)
                 ON DUPLICATE KEY UPDATE
                     mcq_marks_raw=VALUES(mcq_marks_raw), mcq_marks_converted=VALUES(mcq_marks_converted),
                     cq_marks_raw=VALUES(cq_marks_raw), cq_marks_converted=VALUES(cq_marks_converted),
                     total_marks=VALUES(total_marks), grade=VALUES(grade), grade_point=VALUES(grade_point),
                     subject_status=VALUES(subject_status), submitted_by=VALUES(submitted_by),
                     updated_at=NOW(), is_locked=VALUES(is_locked)",
                [$enrollId, $examSubjectId, $m['mcq_marks_raw'], $m['mcq_marks_converted'], $m['cq_marks_raw'], $m['cq_marks_converted'],
                 $m['total_marks'], $m['grade'], $m['grade_point'], $m['subject_status'], $uid, $locked]
            );
        }
        foreach ($toClear as $enrollId) {
            dbQuery("DELETE FROM student_marks WHERE exam_subject_id=? AND enrollment_id=?", [$examSubjectId, $enrollId]);
        }
        $affected = $toSave + array_fill_keys($toClear, null);
        $saved    = count($affected);

        // Rebuild result summaries for affected students
        $examId = (int)$es['exam_id'];
        exam_after_marks_change($examId, array_keys($affected));

        db()->commit();

        // Resolve sys_uids for all affected students (for activity log history)
        $affectedStudentUids = [];
        if (!empty($affected)) {
            $eIdsForLog  = array_keys($affected);
            $logPlaceholders = implode(',', array_fill(0, count($eIdsForLog), '?'));
            $uidRows = rows(
                "SELECT sys_uid FROM enrollments WHERE enrollment_id IN ($logPlaceholders)",
                $eIdsForLog
            );
            foreach ($uidRows as $r) $affectedStudentUids[] = $r['sys_uid'];
        }

        log_activity($uid, 'upload_marks', 'exams', (string)$examId, [
            'exam_subject_id' => $examSubjectId,
            'subject'         => $es['subject_name'],
            'count'           => $saved,
            'student_uids'    => $affectedStudentUids,
        ]);

        // Return updated marks for this subject
        $eIds        = array_keys($affected);
        $placeholders = implode(',', array_fill(0, count($eIds), '?'));
        $updatedMarks = [];
        if (!empty($eIds)) {
            $mRows = rows(
                "SELECT * FROM student_marks
                 WHERE exam_subject_id=? AND enrollment_id IN ($placeholders)",
                array_merge([$examSubjectId], $eIds)
            );
            foreach ($mRows as $m) $updatedMarks[(int)$m['enrollment_id']] = $m;
        }

        ok(['saved' => $saved, 'marks' => $updatedMarks, 'cleared' => $toClear, 'incomplete' => $incomplete,
            'msg' => "Marks saved for $saved student" . ($saved !== 1 ? 's' : '') . "."]);

    } catch (Throwable $e) {
        if (db()->inTransaction()) db()->rollBack();
        error_log('EMS save_marks: ' . $e->getMessage());
        fail('Database error. Please try again.');
    }
}

// ═════════════════════════════════════════════════════════════════
// ACTION: clear_subject_marks  (admin only)
// ═════════════════════════════════════════════════════════════════
if ($action === 'clear_subject_marks') {
    $examSubjectId = (int)($_POST['exam_subject_id'] ?? 0);
    if ($examSubjectId < 1) fail('Invalid exam subject.');

    $es = dbQuery(
        "SELECT es.exam_id, e.status, s.subject_name
         FROM exam_subjects es
         JOIN exams e ON e.exam_id=es.exam_id
         JOIN subjects s ON s.subject_id=es.subject_id
         WHERE es.exam_subject_id=?", [$examSubjectId]
    )->fetch();
    if (!$es) fail('Exam subject not found.');

    try {
        // Capture affected enrollments + student sys_uids BEFORE deleting
        // (must run before DELETE, otherwise no student_marks rows remain to join against)
        $affectedRows = rows(
            "SELECT DISTINCT sm.enrollment_id, e.sys_uid
             FROM student_marks sm
             JOIN enrollments e ON e.enrollment_id = sm.enrollment_id
             WHERE sm.exam_subject_id=?", [$examSubjectId]
        );
        $enrollIds = array_map(fn($r) => (int)$r['enrollment_id'], $affectedRows);
        $affectedStudentUids = array_values(array_unique(array_map(fn($r) => $r['sys_uid'], $affectedRows)));

        $deleted = (int)(sv("SELECT COUNT(*) FROM student_marks WHERE exam_subject_id=?", [$examSubjectId]) ?? 0);
        db()->beginTransaction();
        dbQuery("DELETE FROM student_marks WHERE exam_subject_id=?", [$examSubjectId]);

        // Rebuild summaries for all students in this exam
        exam_after_marks_change((int)$es['exam_id'], $enrollIds);
        db()->commit();

        log_activity($uid, 'clear_marks', 'exams', (string)$es['exam_id'], [
            'exam_subject_id' => $examSubjectId,
            'subject'         => $es['subject_name'],
            'deleted'         => $deleted,
            'student_uids'    => $affectedStudentUids,
        ]);

        ok(['deleted' => $deleted, 'msg' => "Cleared $deleted mark record" . ($deleted !== 1 ? 's' : '') . " for {$es['subject_name']}."]);
    } catch (Throwable $e) {
        if (db()->inTransaction()) db()->rollBack();
        error_log('EMS clear_subject_marks: ' . $e->getMessage());
        fail('Failed to clear marks.');
    }
}

// ═════════════════════════════════════════════════════════════════
// ACTION: get_exam_summary
// Per-student totals across all subjects for an exam
// ═════════════════════════════════════════════════════════════════
if ($action === 'get_exam_summary') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    try {
        $exam = dbQuery(
            "SELECT e.*, c.label AS class_label, sess.label AS session_label
             FROM exams e
             JOIN classes c ON c.class_id=e.class_id
             JOIN sessions sess ON sess.session_id=e.session_id
             WHERE e.exam_id=?", [$examId]
        )->fetch();
        if (!$exam) fail('Exam not found.');

        // Subject list with total possible marks
        $subjects = rows(
            "SELECT es.exam_subject_id, es.sort_order,
                    s.subject_name, s.subject_code,
                    COALESCE(es.cq_convert_to,  es.cq_full_marks,  0) AS cq_eff,
                    COALESCE(es.mcq_convert_to, es.mcq_full_marks, 0) AS mcq_eff,
                    es.pass_percentage
             FROM exam_subjects es
             JOIN subjects s ON s.subject_id=es.subject_id
             WHERE es.exam_id=?
             ORDER BY es.sort_order, s.subject_name", [$examId]
        );

        // Per-student summary from exam_results_summary
        $summaries = rows(
            "SELECT ers.*, st.full_name, st.student_id, e.roll_number,
                    GROUP_CONCAT(
                        CONCAT(sm2.exam_subject_id,':',
                               COALESCE(sm2.grade,'—'),':',
                               COALESCE(sm2.total_marks,'—'),':',
                               COALESCE(sm2.subject_status,'—'))
                        ORDER BY es2.sort_order SEPARATOR '|'
                    ) AS subject_marks_raw
             FROM exam_results_summary ers
             JOIN enrollments e   ON e.enrollment_id=ers.enrollment_id
             JOIN students st     ON st.sys_uid=e.sys_uid
             LEFT JOIN exam_subjects es2  ON es2.exam_id=ers.exam_id
             LEFT JOIN student_marks sm2  ON sm2.enrollment_id=ers.enrollment_id
                                         AND sm2.exam_subject_id=es2.exam_subject_id
             WHERE ers.exam_id=?
             GROUP BY ers.summary_id
             ORDER BY ers.overall_status='fail', ers.gpa DESC, ers.total_marks DESC, st.full_name",
            [$examId]
        );
        $summaries = exam_rank_rows($summaries); // the same places as on the results page

        // Also get count of students with no marks yet
        $totalStudents = count(array_filter(exam_students(exam_load($examId)), fn($st) => exam_is_home($exam, $st)));

        ok([
            'exam'           => $exam,
            'subjects'       => $subjects,
            'summaries'      => $summaries,
            'total_students' => $totalStudents,
        ]);
    } catch (Throwable $e) {
        error_log('EMS get_exam_summary: ' . $e->getMessage());
        fail('Failed to load summary.');
    }
}

fail('Unknown action.');