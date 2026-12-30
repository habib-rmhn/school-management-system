<?php
/**
 * EMS Admin — Class Upgrade AJAX Handler
 * Actions:
 *   fetch_preview        students of a class with their last published result, and those who
 *                        were saved as "Stays" before (they can still go up, see stayed_students)
 *   save_promotion       saves a decision for every student:
 *                          passed/promoted → next class in the new session
 *                          failed          → same class again in the new session
 *                          left            → no new class
 *                        In the last class of the school, passed means the student finished school.
 *   get_choice_subjects  choice subjects for a class and group
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/enrollments.php';

header('Content-Type: application/json; charset=utf-8');

function ok(array $data = []): never {
    echo json_encode(array_merge(['ok' => true, 'csrf' => csrf_token()], $data)); exit;
}
function fail(string $msg): never {
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => csrf_token()]); exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method not allowed.');
if (!csrf_verify()) fail('Your page is too old. Please refresh the page.');

$action = trim($_POST['action'] ?? '');

if ($action === 'get_choice_subjects') {
    $classId = (int)($_POST['class_id'] ?? 0);
    $groupId = (int)($_POST['group_id'] ?? 0);
    if ($classId < 1 || $groupId < 1) fail('Invalid class or group.');
    ok(enrollment_choice_subjects($classId, $groupId));
}

/**
 * Students of this class who were saved as "Stays" for the new session: [old enrollment_id => new record].
 * They can still go up while nothing happened in the repeated class ('activity' is empty).
 */
function stayed_students(int $classId, int $fromId, int $toId): array {
    $out = [];
    foreach (dbQuery(
        "SELECT o.enrollment_id AS old_id, n.enrollment_id AS new_id,
                (SELECT COUNT(*) FROM attendance a WHERE a.enrollment_id = n.enrollment_id) AS days,
                (SELECT COUNT(*) FROM student_marks m WHERE m.enrollment_id = n.enrollment_id) AS marks,
                (SELECT COUNT(*) FROM payment_dues d WHERE d.enrollment_id = n.enrollment_id) AS fees
         FROM enrollments o
         JOIN enrollments n ON n.sys_uid = o.sys_uid AND n.class_id = o.class_id AND n.session_id = ? AND n.status = 'active'
         WHERE o.class_id = ? AND o.session_id = ? AND o.status = 'failed'", [$toId, $classId, $fromId]
    )->fetchAll() as $r) {
        $did = [];
        if ((int)$r['days'])  $did[] = 'attendance';
        if ((int)$r['marks']) $did[] = 'exam marks';
        if ((int)$r['fees'])  $did[] = 'fees';
        $out[(int)$r['old_id']] = ['new_id' => (int)$r['new_id'], 'activity' => implode(', ', $did)];
    }
    return $out;
}

/** Between two classes with groups (Class 9 → 10): [old subject_id => the subject with the same name and group in the next class]. */
function same_subjects(int $classId, int $nextId): array {
    return array_map('intval', dbQuery(
        "SELECT o.subject_id, n.subject_id FROM subjects o
         JOIN subjects n ON n.class_id = ? AND n.subject_name = o.subject_name AND n.group_id = o.group_id AND n.is_active = 1
         WHERE o.class_id = ?", [$nextId, $classId]
    )->fetchAll(PDO::FETCH_KEY_PAIR));
}
function known_choices(array $st, array $same): array {
    return ['main' => $same[$st['main_subject_id']] ?? 0, 'fourth' => $same[$st['fourth_subject_id']] ?? 0, 'elim' => $same[$st['eliminated_subject_id']] ?? 0];
}

if ($action !== 'fetch_preview' && $action !== 'save_promotion') fail('Unknown action.');

// ── Both actions need the same three choices ──────────────────────
$from  = dbQuery("SELECT session_id, session_year, label FROM sessions WHERE session_id = ?", [(int)($_POST['from_session_id'] ?? 0)])->fetch();
$to    = dbQuery("SELECT session_id, session_year, label FROM sessions WHERE session_id = ?", [(int)($_POST['to_session_id'] ?? 0)])->fetch();
$class = dbQuery("SELECT class_id, class_num, label FROM classes WHERE class_id = ?", [(int)($_POST['class_id'] ?? 0)])->fetch();
if (!$from || !$to || !$class) fail('Please choose the class and both sessions.');
if ((int)$to['session_year'] <= (int)$from['session_year']) fail('The new session must be a later year than the old one.');

$next = dbQuery("SELECT class_id, class_num, label FROM classes WHERE class_num > ? ORDER BY class_num LIMIT 1", [(int)$class['class_num']])->fetch() ?: null;
$finishing = !$next; // the last class of this school
if ($next && (int)$next['class_num'] > (int)$class['class_num'] + 1) fail($next['label'] . ' does not come right after ' . $class['label'] . '. Add the class between them first, on the Classes & Groups page.');

$stayed = stayed_students((int)$class['class_id'], (int)$from['session_id'], (int)$to['session_id']);

// ── FETCH PREVIEW ─────────────────────────────────────────────────
if ($action === 'fetch_preview') {
    try {
        $students = dbQuery(
            "SELECT s.sys_uid, s.student_id, s.full_name, s.gender, s.photo_path,
                    e.enrollment_id, e.roll_number, e.group_id, e.main_subject_id, e.fourth_subject_id, e.eliminated_subject_id,
                    g.group_name, a.att_pct,
                    (SELECT c2.label FROM enrollments e2 JOIN classes c2 ON c2.class_id = e2.class_id
                     WHERE e2.sys_uid = s.sys_uid AND e2.session_id = ? LIMIT 1) AS already_in
             FROM enrollments e
             JOIN students s ON s.sys_uid = e.sys_uid
             LEFT JOIN `groups` g ON g.group_id = e.group_id
             LEFT JOIN (SELECT a.enrollment_id, ROUND(100 * SUM(a.status IN ('present','late')) / COUNT(*), 1) AS att_pct
                        FROM attendance a JOIN enrollments x ON x.enrollment_id = a.enrollment_id
                        WHERE x.session_id = ? AND x.class_id = ? GROUP BY a.enrollment_id) a ON a.enrollment_id = e.enrollment_id
             WHERE e.session_id = ? AND e.class_id = ? AND (e.status = 'active'" . ($stayed ? ' OR e.enrollment_id IN (' . implode(',', array_keys($stayed)) . ')' : '') . ")
             ORDER BY e.roll_number IS NULL, e.roll_number, s.full_name",
            [$to['session_id'], $from['session_id'], $class['class_id'], $from['session_id'], $class['class_id']]
        )->fetchAll();

        // The newest published exam decides: rows come oldest first, so the last one wins.
        $result = [];
        foreach (dbQuery(
            "SELECT r.enrollment_id, r.gpa, r.overall_status, ex.exam_name
             FROM exam_results_summary r
             JOIN exams ex ON ex.exam_id = r.exam_id AND ex.status = 'published'
             JOIN enrollments e ON e.enrollment_id = r.enrollment_id
             WHERE e.session_id = ? AND e.class_id = ?
             ORDER BY COALESCE((SELECT MAX(es.exam_date) FROM exam_subjects es WHERE es.exam_id = ex.exam_id), DATE(ex.published_at)), ex.exam_id",
            [$from['session_id'], $class['class_id']]
        )->fetchAll() as $r) $result[$r['enrollment_id']] = $r;

        // Class 9 → 10: the same subjects by name, so nothing has to be chosen again.
        $same = [];
        if ($next && (int)$class['class_num'] >= group_from_class()) {
            $same = same_subjects((int)$class['class_id'], (int)$next['class_id']);
        }

        $count = ['passed' => 0, 'failed' => 0, 'promote' => 0, 'already_done' => 0];
        foreach ($students as &$st) {
            $r = $result[$st['enrollment_id']] ?? null;
            $st['last_exam'] = $r['exam_name'] ?? null;
            $st['gpa']       = $r['gpa'] ?? null;
            $st['passed']    = $r ? $r['overall_status'] === 'pass' : null;
            $stay = $stayed[$st['enrollment_id']] ?? null;
            $st['activity']  = $stay['activity'] ?? '';
            $byResult        = !$r ? 'promote' : ($st['passed'] ? 'passed' : 'failed');
            $st['suggested'] = $stay ? ($stay['activity'] ? 'locked' : 'stayed') : ($st['already_in'] ? 'already_done' : $byResult);
            $st['choices']   = known_choices($st, $same);
            $count[$st['suggested'] === 'already_done' ? 'already_done' : $byResult]++;
        }
        unset($st);

        ok(['students' => $students, 'total' => count($students), 'from_session' => $from, 'to_session' => $to,
            'from_class' => $class, 'next_class' => $next, 'finishing' => $finishing,
            'suggest_passed' => $count['passed'], 'suggest_failed' => $count['failed'],
            'suggest_promote' => $count['promote'], 'already_done' => $count['already_done']]);
    } catch (Throwable $e) {
        error_log('EMS promote preview: ' . $e->getMessage());
        fail('Could not load the students. Please try again.');
    }
}

// ── SAVE PROMOTION ────────────────────────────────────────────────
$parsed = json_decode($_POST['decisions'] ?? '', true);
if (!is_array($parsed) || !$parsed) fail('Nothing to save.');

$rows = [];
foreach (dbQuery("SELECT e.*, s.full_name FROM enrollments e JOIN students s ON s.sys_uid = e.sys_uid
                  WHERE e.class_id = ? AND e.session_id = ? AND e.status IN ('active','failed')",
    [$class['class_id'], $from['session_id']])->fetchAll() as $r) $rows[(int)$r['enrollment_id']] = $r;
$taken = array_flip(dbQuery("SELECT sys_uid FROM enrollments WHERE session_id = ?", [$to['session_id']])->fetchAll(PDO::FETCH_COLUMN));

// Check everything first, so either all students are saved or none.
$plan = []; $problems = []; $skipped = 0;
foreach ($parsed as $rec) {
    $id = (int)($rec['enrollment_id'] ?? 0);
    $decision = (string)($rec['decision'] ?? '');
    $old  = $rows[$id] ?? null;
    $stay = $stayed[$id] ?? null;
    if (!$old || isset($plan[$id]) || !in_array($decision, ['passed', 'promoted', 'failed', 'left'], true)
        || (!$stay && ($old['status'] !== 'active' || isset($taken[$old['sys_uid']])))) { $skipped++; continue; }
    if ($stay) {
        if ($decision === 'failed') continue; // still stays: nothing to change
        if ($decision === 'left') { $skipped++; continue; }
        if ($stay['activity']) { $problems[] = $old['full_name'] . ' already has ' . $stay['activity'] . ' in ' . $class['label'] . ', ' . $to['label'] . '.'; continue; }
    }

    $new = null;
    if ($decision === 'failed') {
        $new = ['class_id' => $class['class_id'], 'group_id' => $old['group_id'], 'main' => $old['main_subject_id'],
                'fourth' => $old['fourth_subject_id'], 'elim' => $old['eliminated_subject_id']];
    } elseif ($decision !== 'left' && !$finishing) {
        $choice = enrollment_check_choices((int)$next['class_id'], (int)$next['class_num'], (int)($rec['group_id'] ?? 0),
            (int)($rec['main_subject_id'] ?? 0), (int)($rec['fourth_subject_id'] ?? 0), (int)($rec['eliminated_subject_id'] ?? 0));
        if (is_string($choice)) { $problems[] = $old['full_name'] . ': ' . $choice; continue; }
        $new = ['class_id' => $next['class_id']] + $choice;
    }
    $plan[$id] = [$decision, $old, $new, $stay['new_id'] ?? 0];
}
if ($problems) {
    fail('Nothing was saved. ' . implode(' ', array_slice($problems, 0, 4))
        . (count($problems) > 4 ? ' And ' . (count($problems) - 4) . ' more.' : ''));
}

if (!$plan) fail('Nothing was changed. Choose "Next class" for a student first, or refresh the page.');

$done = ['promoted' => 0, 'failed' => 0, 'left' => 0];
db()->beginTransaction();
try {
    foreach ($plan as $id => [$decision, $old, $new, $newId]) {
        dbQuery("UPDATE enrollments SET status = ? WHERE enrollment_id = ?", [$decision, $id]);
        if ($newId) {
            // Stayed before, goes up now. The record for the new session exists already, so it moves to the next class.
            dbQuery("DELETE FROM seat_allocations_v2 WHERE enrollment_id = ?", [$newId]);
            dbQuery("DELETE FROM seat_exclusions WHERE enrollment_id = ?", [$newId]);
            if ($new) {
                $moved = dbQuery("UPDATE enrollments SET class_id = ?, group_id = ?, roll_number = ?, main_subject_id = ?, fourth_subject_id = ?, eliminated_subject_id = ?
                                  WHERE enrollment_id = ? AND class_id = ? AND status = 'active'",
                    [$new['class_id'], $new['group_id'], enrollment_next_roll((int)$new['class_id'], (int)$to['session_id']),
                     $new['main'], $new['fourth'], $new['elim'], $newId, $class['class_id']]);
            } else { // finished school: the empty record for one more year is not needed
                dbQuery("DELETE FROM seat_allocations WHERE enrollment_id = ?", [$newId]);
                $moved = dbQuery("DELETE FROM enrollments WHERE enrollment_id = ? AND class_id = ? AND status = 'active'", [$newId, $class['class_id']]);
            }
            if (!$moved->rowCount()) throw new RuntimeException("enrollment $newId was changed meanwhile");
        } elseif ($new) {
            dbQuery(
                "INSERT INTO enrollments (sys_uid, class_id, session_id, group_id, status, roll_number,
                                          main_subject_id, fourth_subject_id, eliminated_subject_id, scholarship_pct, admitted_at)
                 VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, NOW())",
                [$old['sys_uid'], $new['class_id'], $to['session_id'], $new['group_id'],
                 enrollment_next_roll((int)$new['class_id'], (int)$to['session_id']),
                 $new['main'], $new['fourth'], $new['elim'], $old['scholarship_pct']]
            );
        }
        $done[$decision === 'passed' ? 'promoted' : $decision]++;
    }
    db()->commit();
} catch (Throwable $e) {
    db()->rollBack();
    error_log('EMS save_promotion: ' . $e->getMessage());
    fail('Nothing was saved because of a server problem. Please try again.');
}

log_activity($_SESSION['ems_uid'], 'class_promotion', 'enrollments',
    $class['class_id'] . '_' . $from['session_id'] . '_' . $to['session_id'],
    ['from_session' => (int)$from['session_id'], 'to_session' => (int)$to['session_id'], 'class_id' => (int)$class['class_id'], 'skipped' => $skipped] + $done);

foreach ($plan as [, $old, $new, $newId]) {
    if ($newId) log_activity($_SESSION['ems_uid'], 'class_move_up', 'students', $old['sys_uid'],
        ['name' => $old['full_name'], 'from' => $class['label'], 'to' => $new ? $next['label'] : 'Finished school', 'session' => $to['label']]);
}

$parts = [];
if ($done['promoted']) $parts[] = $done['promoted'] . ($finishing ? ' finished school' : ' went to ' . $next['label']);
if ($done['failed'])   $parts[] = $done['failed'] . ' stay in ' . $class['label'];
if ($done['left'])     $parts[] = $done['left'] . ' left the school';
if ($skipped)          $parts[] = $skipped . ' skipped';
ok(['msg' => implode(', ', $parts) . '.', 'skipped' => $skipped] + $done);
