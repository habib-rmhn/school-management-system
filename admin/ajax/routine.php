<?php
/**
 * EMS Admin — Class Routine AJAX Handler
 * ─────────────────────────────────────────────────────────────────
 * Actions:
 *   fetch_routine   – get full weekly grid for a class+session
 *   save_slot       – create/update one period slot
 *   delete_slot     – remove one period slot
 *   check_conflict  – check if teacher is busy at this day+time
 *   fetch_subjects  – subjects for a class (for slot dropdowns)
 *   fetch_teachers  – all active teachers
 *   add_period_row  – add a new period row across all days
 *   delete_period_row – remove a period number across all days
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
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}

$action = trim($_POST['action'] ?? '');

// ── FETCH ROUTINE ─────────────────────────────────────────────────
if ($action === 'fetch_routine') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $groupId   = (int)($_POST['group_id']   ?? 0); // 0 = All Groups / combined

    if ($sessionId < 1 || $classId < 1) fail('Please select a session and class.');

    $classRow = dbQuery("SELECT class_num, label FROM classes WHERE class_id=?", [$classId])->fetch();
    if (!$classRow) fail('Invalid class.');
    if ((int)$classRow['class_num'] < group_from_class()) $groupId = 0;

    try {
        // Get distinct period definitions (day_of_week 0-5, period >= 1)
        // Query period times directly so empty periods still show
        $periodRows = dbQuery(
            "SELECT DISTINCT period_number, start_time, end_time
             FROM class_routine
             WHERE class_id=? AND session_id=?
               AND day_of_week <= 5 AND period_number >= 1
             ORDER BY period_number",
            [$classId, $sessionId]
        )->fetchAll();

        $periodTimes = [];
        foreach ($periodRows as $pr) {
            $p = (int)$pr['period_number'];
            if (!isset($periodTimes[$p])) {
                $periodTimes[$p] = [
                    'period_number' => $p,
                    'start_time'    => $pr['start_time'],
                    'end_time'      => $pr['end_time'],
                ];
            }
        }
        ksort($periodTimes);

        // Slots for this class/session, scoped to the current group view:
        // group_id = 0 rows are "combined" (shared by every group) and always
        // shown; group_id = $groupId rows are that group's own slots. Rows
        // belonging to a *different* specific group are excluded, which is
        // what stops (e.g.) Science's Chemistry from leaking into Arts' view.
        $slots = dbQuery(
            "SELECT cr.routine_id, cr.day_of_week, cr.period_number, cr.group_id,
                    cr.start_time, cr.end_time,
                    cr.subject_id, cr.teacher_uid,
                    s.subject_name, s.subject_code,
                    t.full_name AS teacher_name, t.designation
             FROM class_routine cr
             LEFT JOIN subjects  s ON s.subject_id  = cr.subject_id
             LEFT JOIN teachers  t ON t.sys_uid      = cr.teacher_uid
             WHERE cr.class_id   = ?
               AND cr.session_id = ?
               AND cr.period_number >= 1
               AND cr.day_of_week <= 5
               AND cr.group_id IN (0, ?)
             ORDER BY cr.period_number, cr.day_of_week",
            [$classId, $sessionId, $groupId]
        )->fetchAll();

        ok([
            'slots'        => $slots,
            'period_times' => array_values($periodTimes),
            'class_num'    => (int)$classRow['class_num'],
            'class_label'  => $classRow['label'],
        ]);
    } catch (Throwable $e) {
        error_log('EMS fetch_routine: ' . $e->getMessage());
        fail('Failed to fetch routine.');
    }
}

// ── FETCH SUBJECTS ────────────────────────────────────────────────
if ($action === 'fetch_subjects') {
    $classId = (int)($_POST['class_id'] ?? 0);
    $groupId = (int)($_POST['group_id'] ?? 0); // 0 = All Groups / combined
    if ($classId < 1) fail('Invalid class.');

    try {
        $classNum = (int)(sv("SELECT class_num FROM classes WHERE class_id=?", [$classId]) ?? 0);
        if ($classNum < group_from_class()) $groupId = 0;

        $where  = 's.class_id = ? AND s.is_active = 1';
        $params = [$classId];
        // For classes with groups the choice is exclusive: the All Groups view can
        // only assign combined (non-group) subjects, and a specific group
        // view can only assign that group's own subjects — combined subjects
        // are assigned exclusively from the All Groups view.
        if ($classNum >= group_from_class()) {
            if ($groupId > 0) {
                $where   .= ' AND s.group_id = ?';
                $params[] = $groupId;
            } else {
                $where .= ' AND s.group_id IS NULL';
            }
        }

        $rows = dbQuery(
            "SELECT s.subject_id, s.subject_name, s.subject_code, g.group_name
             FROM subjects s LEFT JOIN `groups` g ON g.group_id = s.group_id
             WHERE $where ORDER BY s.group_id IS NULL DESC, s.subject_name",
            $params
        )->fetchAll();

        ok(['subjects' => $rows]);
    } catch (Throwable $e) {
        error_log('EMS fetch_subjects: ' . $e->getMessage());
        fail('Failed to fetch subjects.');
    }
}

// ── FETCH TEACHERS ────────────────────────────────────────────────
if ($action === 'fetch_teachers') {
    try {
        $rows = dbQuery(
            "SELECT t.sys_uid, t.full_name, t.designation
             FROM teachers t JOIN system_users su ON su.sys_uid=t.sys_uid
             WHERE su.is_active=1 ORDER BY t.full_name"
        )->fetchAll();
        ok(['teachers' => $rows]);
    } catch (Throwable $e) {
        error_log('EMS fetch_teachers: ' . $e->getMessage());
        fail('Failed to fetch teachers.');
    }
}

// ── CHECK CONFLICT ────────────────────────────────────────────────
if ($action === 'check_conflict') {
    $sessionId   = (int)($_POST['session_id']   ?? 0);
    $classId     = (int)($_POST['class_id']     ?? 0);
    $dayOfWeek   = (int)($_POST['day_of_week']  ?? 0);
    $periodNum   = (int)($_POST['period_number'] ?? 0);
    $teacherUid  = trim($_POST['teacher_uid']   ?? '');
    $excludeId   = (int)($_POST['exclude_id']   ?? 0); // routine_id to exclude (edit)

    if (empty($teacherUid)) ok(['conflict' => false]);

    // Check if teacher is already assigned to another slot at the same
    // day+period+session — including within the SAME class, since classes
    // with groups can have multiple simultaneous group-specific slots (e.g.
    // Science and Arts sections meeting at the same period), and the same
    // teacher can't be in two of those at once. $excludeId excludes the
    // slot currently being edited so it doesn't "conflict" with itself.
    $where  = "cr.day_of_week=? AND cr.period_number=? AND cr.session_id=?
               AND cr.teacher_uid=?
               AND cr.day_of_week <= 5 AND cr.period_number >= 1";
    $params = [$dayOfWeek, $periodNum, $sessionId, $teacherUid];
    if ($excludeId > 0) { $where .= " AND cr.routine_id != ?"; $params[] = $excludeId; }

    $conflict = dbQuery(
        "SELECT cr.routine_id, c.label AS class_label, s.subject_name
         FROM class_routine cr
         JOIN classes c ON c.class_id = cr.class_id
         LEFT JOIN subjects s ON s.subject_id = cr.subject_id
         WHERE $where LIMIT 1",
        $params
    )->fetch();

    if ($conflict) {
        ok([
            'conflict'    => true,
            'class_label' => $conflict['class_label'],
            'subject'     => $conflict['subject_name'],
        ]);
    }
    ok(['conflict' => false]);
}

// ── SAVE SLOT ─────────────────────────────────────────────────────
if ($action === 'save_slot') {
    $sessionId  = (int)($_POST['session_id']   ?? 0);
    $classId    = (int)($_POST['class_id']     ?? 0);
    $groupId    = (int)($_POST['group_id']     ?? 0); // 0 = All Groups / combined
    $dayOfWeek  = (int)($_POST['day_of_week']  ?? 0);
    $periodNum  = (int)($_POST['period_number'] ?? 0);
    $startTime  = trim($_POST['start_time']    ?? '');
    $endTime    = trim($_POST['end_time']      ?? '');
    $subjectId  = (int)($_POST['subject_id']   ?? 0) ?: null;
    $teacherUid = trim($_POST['teacher_uid']   ?? '') ?: null;
    $routineId  = (int)($_POST['routine_id']   ?? 0); // 0 = new

    if ($sessionId < 1 || $classId < 1) fail('Invalid session or class.');
    if ($periodNum < 1)                  fail('Invalid period number.');
    if ($dayOfWeek < 0 || $dayOfWeek > 5) fail('Invalid day.');
    if (empty($startTime) || empty($endTime)) fail('Start and end time are required.');
    if ($endTime <= $startTime)          fail('End time must be after start time.');

    $classNum = (int)(sv("SELECT class_num FROM classes WHERE class_id=?", [$classId]) ?? 0);
    if ($classNum < group_from_class()) $groupId = 0;

    // Validate subject belongs to class, and (for classes with groups) belongs to
    // the correct group scope: combined subjects only in the All Groups
    // view, a group's own subjects only in that group's view.
    if ($subjectId) {
        $subRow = dbQuery("SELECT group_id FROM subjects WHERE subject_id=? AND class_id=?",
            [$subjectId, $classId])->fetch();
        if (!$subRow) fail('Subject does not belong to this class.');
        $subjGroupId = $subRow['group_id'] !== null ? (int)$subRow['group_id'] : 0;
        if ($classNum >= group_from_class()) {
            if ($groupId === 0 && $subjGroupId !== 0) {
                fail('Only combined (non-group) subjects can be assigned in the All Groups view.');
            }
            if ($groupId > 0 && $subjGroupId !== $groupId) {
                fail('This subject does not belong to the selected group.');
            }
        }
    }

    if ($teacherUid && empty($_POST['force'])) {
        $busy = dbQuery(
            "SELECT t.full_name, c.label AS class_label, g.group_name, s.subject_name
             FROM class_routine cr
             JOIN teachers t ON t.sys_uid = cr.teacher_uid
             JOIN classes c ON c.class_id = cr.class_id
             LEFT JOIN `groups` g ON g.group_id = cr.group_id
             LEFT JOIN subjects s ON s.subject_id = cr.subject_id
             WHERE cr.teacher_uid = ? AND cr.session_id = ? AND cr.day_of_week = ? AND cr.period_number >= 1
               AND cr.start_time < ? AND cr.end_time > ? AND cr.routine_id <> ?
               AND NOT (cr.class_id = ? AND cr.period_number = ? AND cr.group_id = ?) LIMIT 1",
            [$teacherUid, $sessionId, $dayOfWeek, $endTime, $startTime, $routineId, $classId, $periodNum, $groupId]
        )->fetch();
        if ($busy) {
            echo json_encode(['ok' => false, 'needs_confirm' => true, 'csrf' => $newToken,
                'msg' => $busy['full_name'] . ' already teaches ' . $busy['class_label'] . ($busy['group_name'] ? ' (' . $busy['group_name'] . ')' : '')
                       . ($busy['subject_name'] ? ', ' . $busy['subject_name'] : '') . ' at this time.']);
            exit;
        }
    }

    try {
        if ($routineId > 0) {
            // Editing an existing slot — confirm it still belongs to the
            // group context this request was made from. This guards against
            // a stale page view (e.g. group filter changed in another tab)
            // silently editing a slot that belongs to a different group.
            $existing = dbQuery(
                "SELECT group_id FROM class_routine
                 WHERE routine_id=? AND class_id=? AND session_id=?",
                [$routineId, $classId, $sessionId]
            )->fetch();
            if (!$existing) fail('Slot not found. Please refresh and try again.');
            if ((int)$existing['group_id'] !== $groupId) {
                fail('This slot belongs to a different group view. Please refresh and try again.');
            }

            dbQuery(
                "UPDATE class_routine
                 SET start_time=?, end_time=?, subject_id=?, teacher_uid=?
                 WHERE routine_id=? AND class_id=? AND session_id=?",
                [$startTime, $endTime, $subjectId, $teacherUid,
                 $routineId, $classId, $sessionId]
            );
        } else {
            // New slot — a period is either "combined" (one shared group_id=0
            // row used by every group) or "split" (a separate row per
            // group); the two are mutually exclusive for a given day+period.
            if ($groupId === 0) {
                $otherFilled = sv(
                    "SELECT COUNT(*) FROM class_routine
                     WHERE class_id=? AND session_id=? AND day_of_week=? AND period_number=?
                       AND group_id <> 0 AND (subject_id IS NOT NULL OR teacher_uid IS NOT NULL)",
                    [$classId, $sessionId, $dayOfWeek, $periodNum]
                );
                if ($otherFilled > 0) {
                    fail('This period already has group-specific subjects assigned. Clear them first before assigning an All Groups subject.');
                }
            } else {
                $combinedFilled = sv(
                    "SELECT COUNT(*) FROM class_routine
                     WHERE class_id=? AND session_id=? AND day_of_week=? AND period_number=?
                       AND group_id = 0 AND (subject_id IS NOT NULL OR teacher_uid IS NOT NULL)",
                    [$classId, $sessionId, $dayOfWeek, $periodNum]
                );
                if ($combinedFilled > 0) {
                    fail('This period is already assigned as an All Groups subject. Switch to the All Groups view to edit or remove it first.');
                }
            }

            // Find a row this group can use: its own existing row, or an
            // unclaimed blank combined (group_id=0) placeholder row that
            // this group is now claiming for itself.
            $target = dbQuery(
                "SELECT routine_id FROM class_routine
                 WHERE class_id=? AND session_id=? AND day_of_week=? AND period_number=?
                   AND group_id IN (0, ?) LIMIT 1",
                [$classId, $sessionId, $dayOfWeek, $periodNum, $groupId]
            )->fetch();

            if ($target) {
                $routineId = (int)$target['routine_id'];
                dbQuery(
                    "UPDATE class_routine
                     SET start_time=?, end_time=?, subject_id=?, teacher_uid=?, group_id=?
                     WHERE routine_id=? AND class_id=? AND session_id=?",
                    [$startTime, $endTime, $subjectId, $teacherUid, $groupId,
                     $routineId, $classId, $sessionId]
                );
            } else {
                dbQuery(
                    "INSERT INTO class_routine
                        (class_id, session_id, group_id, day_of_week, period_number,
                         start_time, end_time, subject_id, teacher_uid)
                     VALUES (?,?,?,?,?,?,?,?,?)",
                    [$classId, $sessionId, $groupId, $dayOfWeek, $periodNum,
                     $startTime, $endTime, $subjectId, $teacherUid]
                );
                $routineId = (int)db()->lastInsertId();
            }
        }

        log_activity($_SESSION['ems_uid'], 'save_routine_slot', 'class_routine',
            (string)$routineId, [
                'class_id'  => $classId,
                'day'       => $dayOfWeek,
                'period'    => $periodNum,
            ]);

        // ── Cross-page sync: update assign-teacher placeholder row ────
        // Keep the assign-teacher page in sync by updating the placeholder row
        // for this subject (day=6, period_number=NULL). This means the Assign
        // Teacher page will reflect the teacher set in the most recently saved slot.
        if ($subjectId) {
            if ($teacherUid) {
                // Check for an existing placeholder row for this subject first —
                // period_number is NULL here, so the unique key can't dedupe it
                // for us via ON DUPLICATE KEY. Update if found, else insert once.
                $placeholderExists = sv(
                    "SELECT COUNT(*) FROM class_routine
                     WHERE session_id=? AND class_id=? AND subject_id=? AND day_of_week=6",
                    [$sessionId, $classId, $subjectId]
                );

                if ($placeholderExists > 0) {
                    dbQuery(
                        "UPDATE class_routine SET teacher_uid=?
                         WHERE session_id=? AND class_id=? AND subject_id=? AND day_of_week=6",
                        [$teacherUid, $sessionId, $classId, $subjectId]
                    );
                } else {
                    dbQuery(
                        "INSERT INTO class_routine
                            (class_id, session_id, group_id, day_of_week, period_number,
                             start_time, end_time, subject_id, teacher_uid)
                         VALUES (?, ?, ?, 6, NULL, '00:00:00', '00:00:00', ?, ?)",
                        [$classId, $sessionId, $groupId, $subjectId, $teacherUid]
                    );
                }
            } else {
                // Teacher cleared — null out placeholder
                dbQuery(
                    "UPDATE class_routine SET teacher_uid=NULL
                     WHERE session_id=? AND class_id=? AND subject_id=? AND day_of_week=6",
                    [$sessionId, $classId, $subjectId]
                );
            }
        }

        // Fetch the saved slot back for UI update
        $saved = dbQuery(
            "SELECT cr.*, s.subject_name, s.subject_code, t.full_name AS teacher_name, t.designation
             FROM class_routine cr
             LEFT JOIN subjects s ON s.subject_id=cr.subject_id
             LEFT JOIN teachers t ON t.sys_uid=cr.teacher_uid
             WHERE cr.routine_id=?", [$routineId]
        )->fetch();

        ok(['slot' => $saved, 'msg' => 'Slot saved.']);
    } catch (Throwable $e) {
        error_log('EMS save_slot: ' . $e->getMessage());
        fail('Failed to save slot. Please try again.');
    }
}

// ── DELETE SLOT ───────────────────────────────────────────────────
if ($action === 'delete_slot') {
    $routineId = (int)($_POST['routine_id'] ?? 0);
    if ($routineId < 1) fail('Invalid slot.');

    dbQuery("DELETE FROM class_routine WHERE routine_id=?", [$routineId]);
    log_activity($_SESSION['ems_uid'], 'delete_routine_slot', 'class_routine', (string)$routineId, []);
    ok(['routine_id' => $routineId, 'msg' => 'Slot removed.']);
}

// ── ADD PERIOD ROW ────────────────────────────────────────────────
// Inserts empty slots for all 6 days at the new period number
if ($action === 'add_period_row') {
    $sessionId  = (int)($_POST['session_id']   ?? 0);
    $classId    = (int)($_POST['class_id']     ?? 0);
    // Period time structure (bell schedule) is shared across every group —
    // it always uses the combined group_id (0), regardless of which group
    // filter happens to be selected on screen when the row is added.
    $groupId    = 0;
    $periodNum  = (int)($_POST['period_number'] ?? 0);
    $startTime  = trim($_POST['start_time']    ?? '');
    $endTime    = trim($_POST['end_time']      ?? '');

    if ($sessionId < 1 || $classId < 1) fail('Invalid session or class.');
    if ($periodNum < 1)                  fail('Invalid period number.');
    if (empty($startTime) || empty($endTime)) fail('Start and end times are required.');
    if ($endTime <= $startTime)          fail('End time must be after start time.');

    // Check period number not already used — exclude assign-teacher placeholder rows (day=6)
    $exists = sv(
        "SELECT COUNT(*) FROM class_routine
         WHERE class_id=? AND session_id=? AND period_number=?
           AND day_of_week <= 5",
        [$classId, $sessionId, $periodNum]
    );
    if ($exists > 0) fail("Period {$periodNum} already exists for this class.");

    try {
        db()->beginTransaction();
        // Insert for all 6 days (Sat=0 to Thu=5)
        for ($day = 0; $day <= 5; $day++) {
            dbQuery(
                "INSERT IGNORE INTO class_routine
                    (class_id, session_id, group_id, day_of_week, period_number,
                     start_time, end_time)
                 VALUES (?,?,?,?,?,?,?)",
                [$classId, $sessionId, $groupId, $day, $periodNum, $startTime, $endTime]
            );
        }
        db()->commit();
        log_activity($_SESSION['ems_uid'], 'add_period_row', 'class_routine',
            $classId . '_' . $sessionId, ['period' => $periodNum]);
        ok(['msg' => "Period {$periodNum} added ({$startTime}–{$endTime})."]);
    } catch (Throwable $e) {
        db()->rollBack();
        error_log('EMS add_period_row: ' . $e->getMessage());
        fail('Failed to add period row.');
    }
}

// ── DELETE PERIOD ROW ─────────────────────────────────────────────
if ($action === 'delete_period_row') {
    $sessionId = (int)($_POST['session_id']    ?? 0);
    $classId   = (int)($_POST['class_id']      ?? 0);
    $periodNum = (int)($_POST['period_number'] ?? 0);

    if ($sessionId < 1 || $classId < 1 || $periodNum < 1) fail('Invalid data.');

    $count = dbQuery(
        "DELETE FROM class_routine
         WHERE class_id=? AND session_id=? AND period_number=?
           AND day_of_week <= 5",
        [$classId, $sessionId, $periodNum]
    )->rowCount();

    log_activity($_SESSION['ems_uid'], 'delete_period_row', 'class_routine',
        $classId . '_' . $sessionId, ['period' => $periodNum]);
    ok(['msg' => "Period {$periodNum} removed ({$count} slots cleared)."]);
}

// ── FETCH ALL ROUTINE DATA in one request (avoids parallel CSRF collision) ──
if ($action === 'fetch_routine_data') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $groupId   = (int)($_POST['group_id']   ?? 0); // 0 = All Groups / combined

    if ($sessionId < 1 || $classId < 1) fail('Please select a session and class.');

    $classRow = dbQuery("SELECT class_num, label FROM classes WHERE class_id=?", [$classId])->fetch();
    if (!$classRow) fail('Invalid class.');
    $classNum = (int)$classRow['class_num'];
    if ($classNum < group_from_class()) $groupId = 0;

    try {
        // 1. Period definitions
        $periodRows = dbQuery(
            "SELECT DISTINCT period_number, start_time, end_time
             FROM class_routine
             WHERE class_id=? AND session_id=?
               AND day_of_week <= 5 AND period_number >= 1
             ORDER BY period_number",
            [$classId, $sessionId]
        )->fetchAll();
        $periodTimes = [];
        foreach ($periodRows as $pr) {
            $p = (int)$pr['period_number'];
            if (!isset($periodTimes[$p])) {
                $periodTimes[$p] = [
                    'period_number' => $p,
                    'start_time'    => $pr['start_time'],
                    'end_time'      => $pr['end_time'],
                ];
            }
        }
        ksort($periodTimes);

        // 2. Slots — scoped to the current group view (see fetch_routine
        // for the full explanation of the group_id IN (0, ?) filter).
        $slots = dbQuery(
            "SELECT cr.routine_id, cr.day_of_week, cr.period_number, cr.group_id,
                    cr.start_time, cr.end_time,
                    cr.subject_id, cr.teacher_uid,
                    s.subject_name, s.subject_code,
                    t.full_name AS teacher_name, t.designation
             FROM class_routine cr
             LEFT JOIN subjects s ON s.subject_id = cr.subject_id
             LEFT JOIN teachers t ON t.sys_uid     = cr.teacher_uid
             WHERE cr.class_id   = ? AND cr.session_id = ?
               AND cr.period_number >= 1 AND cr.day_of_week <= 5
               AND cr.group_id IN (0, ?)
             ORDER BY cr.period_number, cr.day_of_week",
            [$classId, $sessionId, $groupId]
        )->fetchAll();

        // 3. Subjects for this class/group — exclusive scoping for classes
        // with groups (see fetch_subjects for the full explanation).
        $subjWhere  = 's.class_id = ? AND s.is_active = 1';
        $subjParams = [$classId];
        if ($classNum >= group_from_class()) {
            if ($groupId > 0) {
                $subjWhere   .= ' AND s.group_id = ?';
                $subjParams[] = $groupId;
            } else {
                $subjWhere .= ' AND s.group_id IS NULL';
            }
        }
        $subjects = dbQuery(
            "SELECT s.subject_id, s.subject_name, s.subject_code, g.group_name
             FROM subjects s LEFT JOIN `groups` g ON g.group_id = s.group_id
             WHERE $subjWhere ORDER BY s.group_id IS NULL DESC, s.subject_name",
            $subjParams
        )->fetchAll();

        // 4. All active teachers
        $teachers = dbQuery(
            "SELECT t.sys_uid, t.full_name, t.designation
             FROM teachers t JOIN system_users su ON su.sys_uid = t.sys_uid
             WHERE su.is_active = 1 ORDER BY t.full_name"
        )->fetchAll();

        // 5. Subject→teacher assignments (from placeholder rows)
        $assignRows = dbQuery(
            "SELECT DISTINCT cr.subject_id, cr.teacher_uid,
                    t.full_name AS teacher_name, t.designation
             FROM class_routine cr
             LEFT JOIN teachers t ON t.sys_uid = cr.teacher_uid
             WHERE cr.session_id = ? AND cr.class_id = ?
               AND cr.teacher_uid IS NOT NULL",
            [$sessionId, $classId]
        )->fetchAll();
        $assignments = [];
        foreach ($assignRows as $r) {
            if (!isset($assignments[$r['subject_id']])) {
                $assignments[$r['subject_id']] = [
                    'teacher_uid'  => $r['teacher_uid'],
                    'teacher_name' => $r['teacher_name'],
                    'designation'  => $r['designation'],
                ];
            }
        }

        ok([
            'slots'        => $slots,
            'period_times' => array_values($periodTimes),
            'subjects'     => $subjects,
            'teachers'     => $teachers,
            'assignments'  => $assignments,
            'class_num'    => $classNum,
            'class_label'  => $classRow['label'],
        ]);
    } catch (Throwable $e) {
        error_log('EMS fetch_routine_data: ' . $e->getMessage());
        fail('Failed to load routine data.');
    }
}

// ── FETCH SUBJECT→TEACHER ASSIGNMENTS for cross-page sync ─────────
// Returns subject_id → teacher map for the routine page slot modal pre-fill
if ($action === 'fetch_subject_assignments') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    if ($sessionId < 1 || $classId < 1) fail('Invalid session or class.');

    try {
        $rows = dbQuery(
            "SELECT DISTINCT cr.subject_id, cr.teacher_uid,
                    t.full_name AS teacher_name, t.designation
             FROM class_routine cr
             LEFT JOIN teachers t ON t.sys_uid = cr.teacher_uid
             WHERE cr.session_id = ? AND cr.class_id = ?
               AND cr.teacher_uid IS NOT NULL",
            [$sessionId, $classId]
        )->fetchAll();

        $map = [];
        foreach ($rows as $r) {
            if (!isset($map[$r['subject_id']])) {
                $map[$r['subject_id']] = [
                    'teacher_uid'  => $r['teacher_uid'],
                    'teacher_name' => $r['teacher_name'],
                    'designation'  => $r['designation'],
                ];
            }
        }
        ok(['assignments' => $map]);
    } catch (Throwable $e) {
        error_log('EMS fetch_subject_assignments: ' . $e->getMessage());
        fail('Failed to fetch subject assignments.');
    }
}

fail('Unknown action.');