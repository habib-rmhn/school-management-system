<?php
/**
 * EMS Admin — Publish Results AJAX Handler  (admin/ajax/results.php)
 *
 * Actions:
 *   fetch_exams_for_results  — published exams with marks-completion info
 *   get_result_preview       — full per-student result sheet before publish
 *   publish_results          — lock all marks, rebuild summaries, mark published
 *   unpublish_results        — unlock marks, hide from students
 *   get_published_sheet      — view already-published result sheet
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/exam-rules.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok'=>false,'msg'=>'Method not allowed.']); exit;
}
if (!csrf_verify()) {
    echo json_encode(['ok'=>false,'msg'=>'Session expired. Please refresh.']); exit;
}

csrf_rotate();
$newToken = csrf_token();
$uid      = $_SESSION['ems_uid'];

function ok(array $d=[]): void  { global $newToken; echo json_encode(array_merge(['ok'=>true,'csrf'=>$newToken],$d)); exit; }
function fail(string $m): void  { global $newToken; echo json_encode(['ok'=>false,'msg'=>$m,'csrf'=>$newToken]); exit; }
function sv(string $sql,array $p=[]): mixed { try{$v=dbQuery($sql,$p)->fetchColumn();return $v!==false?$v:null;}catch(Throwable $e){return null;} }
function rows(string $sql,array $p=[]): array { try{return dbQuery($sql,$p)->fetchAll();}catch(Throwable $e){return [];} }

$action = trim($_POST['action'] ?? '');

/* ── Shared: fetch exam list for results page ── */
function fetchResultsExams(int $sessionId, int $classId): array {
    $where  = ['1=1'];
    $params = [];
    if ($sessionId>0){ $where[]='e.session_id=?'; $params[]=$sessionId; }
    if ($classId>0)  { $where[]='e.class_id=?';   $params[]=$classId; }

    return rows(
        "SELECT e.exam_id, e.exam_name, e.status, e.published_at, e.created_at,
                c.label AS class_label, c.class_num,
                sess.label AS session_label, sess.session_year,
                g.group_name, e.group_id,
                COUNT(DISTINCT es.exam_subject_id)                         AS subject_count,
                COUNT(DISTINCT CASE WHEN smen.status IN " . EXAM_ROSTER_STATUS . " AND (COALESCE(e.group_id,0)=0 OR smen.group_id=e.group_id) THEN sm.enrollment_id END) AS students_with_marks,
                SUM(CASE WHEN sm.is_locked=1 THEN 1 ELSE 0 END)            AS locked_marks,
                COUNT(sm.mark_id)                                           AS total_mark_rows,
                (SELECT COUNT(*) FROM enrollments en2
                 WHERE en2.class_id=e.class_id AND en2.session_id=e.session_id
                 AND en2.status IN " . EXAM_ROSTER_STATUS . "
                 AND (COALESCE(e.group_id,0)=0 OR en2.group_id=e.group_id)
                )                                                           AS total_enrolled,
                (SELECT COUNT(*) FROM exam_results_summary ers2
                 WHERE ers2.exam_id=e.exam_id)                              AS results_count
         FROM exams e
         JOIN classes c    ON c.class_id=e.class_id
         JOIN sessions sess ON sess.session_id=e.session_id
         LEFT JOIN `groups` g ON g.group_id=e.group_id
         LEFT JOIN exam_subjects es ON es.exam_id=e.exam_id
         LEFT JOIN student_marks sm ON sm.exam_subject_id=es.exam_subject_id
         LEFT JOIN enrollments smen ON smen.enrollment_id=sm.enrollment_id
         WHERE " . implode(' AND ',$where) . "
         GROUP BY e.exam_id
         ORDER BY e.created_at DESC",
        $params
    );
}

// ═══════════════════════════════════════════════════════════════
// ACTION: fetch_exams_for_results
// ═══════════════════════════════════════════════════════════════
if ($action === 'fetch_exams_for_results') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    try {
        ok(['exams' => fetchResultsExams($sessionId, $classId)]);
    } catch (Throwable $e) {
        error_log('EMS fetch_exams_for_results: '.$e->getMessage());
        fail('Failed to fetch exams.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: get_result_preview
// Full per-student, per-subject table for review before publish
// ═══════════════════════════════════════════════════════════════
if ($action === 'get_result_preview') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    try {
        $exam = exam_load($examId);
        if (!$exam) fail('Exam not found.');
        $subjects = exam_subjects($examId);
        if (!$subjects) fail('This exam has no subjects yet.');
        $group = (int)($exam['group_id'] ?? 0);

        // Students of this class and group. Visitors who only sit a 4th subject here have their result in their own group's exam.
        $students = array_values(array_filter(exam_students($exam, $subjects), fn($st) => exam_is_home($exam, $st)));

        // All marks for this exam
        $allMarks = rows(
            "SELECT sm.enrollment_id, sm.exam_subject_id,
                    sm.mcq_marks_raw, sm.mcq_marks_converted,
                    sm.cq_marks_raw,  sm.cq_marks_converted,
                    sm.total_marks, sm.grade, sm.grade_point,
                    sm.subject_status, sm.is_locked
             FROM student_marks sm
             JOIN exam_subjects es ON es.exam_subject_id=sm.exam_subject_id
             WHERE es.exam_id=?",
            [$examId]
        );

        // Index marks by [enrollment_id][exam_subject_id]
        $marksIdx = [];
        foreach ($allMarks as $m) {
            $marksIdx[(int)$m['enrollment_id']][(int)$m['exam_subject_id']] = $m;
        }

        // Per-student summary (from exam_results_summary if exists)
        $summaryIdx = [];
        $summaries  = rows(
            "SELECT * FROM exam_results_summary WHERE exam_id=?", [$examId]
        );
        foreach ($summaries as $s) {
            $summaryIdx[(int)$s['enrollment_id']] = $s;
        }

        // Readiness checks
        $totalSubjects  = count($subjects);
        $totalStudents  = count($students);
        $completeCount  = 0;
        $missingList    = [];
        $lockedCount    = 0;
        $notTaken       = []; // [enrollment_id][exam_subject_id] => true when the student does not take the subject

        foreach ($students as $st) {
            $eid     = (int)$st['enrollment_id'];
            $missing = [];
            foreach ($subjects as $sub) {
                $esId = (int)$sub['exam_subject_id'];
                if (!exam_subject_applies($st, $sub, $group)) { $notTaken[$eid][$esId] = true; continue; }
                $m = $marksIdx[$eid][$esId] ?? null;
                if ($m && $m['total_marks'] !== null) $lockedCount += (int)$m['is_locked'];
                else $missing[] = $sub['subject_name'];
            }
            if (!$missing || (int)$st['is_excluded']) $completeCount++;
            else $missingList[] = ['name' => $st['full_name'], 'id' => $st['student_id'], 'missing' => $missing];
        }

        ok([
            'exam'          => $exam,
            'subjects'      => $subjects,
            'students'      => $students,
            'marks'         => (object)$marksIdx,
            'summaries'     => (object)$summaryIdx,
            'not_taken'     => (object)$notTaken,
            'stats'         => [
                'total_students'  => $totalStudents,
                'complete_count'  => $completeCount,
                'missing_count'   => $totalStudents - $completeCount,
                'missing_list'    => $missingList,
                'total_subjects'  => $totalSubjects,
                'locked_count'    => $lockedCount,
            ],
        ]);
    } catch (Throwable $e) {
        error_log('EMS get_result_preview: '.$e->getMessage());
        fail('Failed to load result preview.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: start_ongoing  (draft -> ongoing)
// ═══════════════════════════════════════════════════════════════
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
        log_activity($uid, 'start_ongoing_exam', 'exams', (string)$examId, ['name' => $exam['exam_name']]);
        ok(['msg' => "\"" . $exam['exam_name'] . "\" is now on-going. Teachers can no longer change its marks."]);
    } catch (Throwable $e) {
        error_log('EMS start_ongoing (results): ' . $e->getMessage());
        fail('Failed to start on-going phase.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: revert_to_draft  (ongoing -> draft, undo)
// ═══════════════════════════════════════════════════════════════
if ($action === 'revert_to_draft') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    $exam = dbQuery("SELECT exam_name, status, session_id FROM exams WHERE exam_id=?", [$examId])->fetch();
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'ongoing') fail('Only an on-going exam can be reverted to draft.');

    try {
        dbQuery("UPDATE exams SET status='draft', ongoing_at=NULL WHERE exam_id=?", [$examId]);
        log_activity($uid, 'revert_exam_to_draft', 'exams', (string)$examId, ['name' => $exam['exam_name']]);
        ok(['msg' => "\"" . $exam['exam_name'] . "\" moved back to draft. Teachers can enter marks again."]);
    } catch (Throwable $e) {
        error_log('EMS revert_to_draft (results): ' . $e->getMessage());
        fail('Failed to revert exam to draft.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: publish_results
// Rebuild summaries + lock all marks + log
// ═══════════════════════════════════════════════════════════════
if ($action === 'publish_results') {
    $examId      = (int)($_POST['exam_id'] ?? 0);
    $forcePublish = (int)($_POST['force']  ?? 0); // 1 = allow missing marks
    if ($examId < 1) fail('Invalid exam.');

    $exam = exam_load($examId);
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] === 'published') fail('Exam is already published.');
    if ($exam['status'] === 'draft') fail('Move the exam to On-going before publishing results.');
    if (!exam_subjects($examId)) fail('This exam has no subjects, so it cannot be published.');

    $missing = exam_missing_marks($exam);
    if ($missing && !$forcePublish) {
        ok(['needs_confirm' => true, 'missing_count' => count($missing), 'missing_list' => array_slice($missing, 0, 5),
            'msg' => count($missing) . ' student(s) have missing marks.']);
    }

    try {
        $count = exam_publish($examId);
        log_activity($uid, 'publish_result', 'exams', (string)$examId, ['name' => $exam['exam_name'], 'rebuilt' => $count]);
        ok(['rebuilt' => $count,
            'msg' => "Results published for \"{$exam['exam_name']}\": $count student(s) ranked."]);
    } catch (Throwable $e) {
        error_log('EMS publish_results: '.$e->getMessage());
        fail('Something went wrong. Results were not published, please try again.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: unpublish_results
// Unlock marks, hide results from students, move back to draft
// ═══════════════════════════════════════════════════════════════
if ($action === 'unpublish_results') {
    $examId = (int)($_POST['exam_id'] ?? 0);
    if ($examId < 1) fail('Invalid exam.');

    $exam = exam_load($examId);
    if (!$exam) fail('Exam not found.');
    if ($exam['status'] !== 'published') fail('Results are not published for this exam.');

    try {
        exam_unpublish($examId);
        log_activity($uid, 'unpublish_result', 'exams', (string)$examId, ['name' => $exam['exam_name']]);
        ok(['msg' => "\"{$exam['exam_name']}\" is hidden from students again. You can change the marks now."]);
    } catch (Throwable $e) {
        error_log('EMS unpublish_results: '.$e->getMessage());
        fail('Something went wrong. Nothing was changed, please try again.');
    }
}

fail('Unknown action.');