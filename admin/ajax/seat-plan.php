<?php
/**
 * EMS Admin — Seat Plan AJAX Handler  (admin/ajax/seat-plan.php)
 * The seating rules live in includes/seat-planner.php.
 *
 * Actions:
 *   fetch_exams     — exams of a session with how many students are seated
 *   prepare         — seats needed + how many seats each room has free
 *   make_plan       — seat everyone (replaces the old plan of these exams)
 *   get_plan        — the saved plan, room by room
 *   seat_missing    — find seats for students who have none (new admissions)
 *   move_student    — put a student in another room
 *   set_excluded    — student does not take the exam / takes it again
 *   clear_plan      — remove the plan of these exams
 *   save_room, delete_room
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/seat-planner.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok' => false, 'msg' => 'Method not allowed.']); exit;
}
if (!csrf_verify()) {
    echo json_encode(['ok' => false, 'msg' => 'Session expired. Please refresh the page.']); exit;
}

csrf_rotate();
$newToken = csrf_token();
$uid      = $_SESSION['ems_uid'];

function ok(array $data = []): void {
    global $newToken;
    echo json_encode(array_merge(['ok' => true, 'csrf' => $newToken], $data)); exit;
}
function fail(string $msg): void {
    global $newToken;
    if (db()->inTransaction()) db()->rollBack();
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => $newToken]); exit;
}
function idList(string $key): array {
    return array_values(array_unique(array_filter(array_map('intval', explode(',', (string)($_POST[$key] ?? ''))))));
}
function chosenExams(): array {
    $exams = seat_exams(idList('exam_ids'));
    if (!$exams) fail('Please choose at least one class.');
    return $exams;
}
/** Active rooms in the asked order. $lock holds them until the plan is saved. */
function roomRows(array $ids, bool $lock = false): array {
    if (!$ids) return [];
    $ph = implode(',', array_fill(0, count($ids), '?'));
    $rows = dbQuery("SELECT * FROM exam_rooms_global WHERE is_active = 1 AND room_id IN ($ph) ORDER BY room_id" . ($lock ? ' FOR UPDATE' : ''), $ids)->fetchAll();
    $pos = array_flip($ids);
    usort($rows, fn($a, $b) => $pos[(int)$a['room_id']] <=> $pos[(int)$b['room_id']]);
    return $rows;
}
function planAnswer(array $exams, array $extra = []): void {
    $days = [];
    foreach ($exams as $e) foreach ($e['subjects'] as $s) if ($s['exam_date']) $days[$s['exam_date']][] = $e['title'] . ': ' . $s['subject_name'];
    ksort($days);
    ok($extra + ['plan' => seat_plan($exams), 'days' => (object)$days,
        'exams' => array_values(array_map(fn($e) => ['exam_id' => (int)$e['exam_id'], 'exam_name' => $e['exam_name'], 'title' => $e['title']], $exams))]);
}

$action = trim($_POST['action'] ?? '');

try {

if ($action === 'fetch_exams') {
    $rows = dbQuery(
        "SELECT ex.exam_id, ex.exam_name, ex.status, ex.group_id, ex.created_at, c.label AS class_label, c.class_num, g.group_name,
                MIN(es.exam_date) AS first_date, MAX(es.exam_date) AS last_date,
                COUNT(es.exam_subject_id) AS subjects, SUM(es.exam_date IS NULL OR es.start_time IS NULL) AS undated,
                (SELECT COUNT(DISTINCT sa.enrollment_id) FROM seat_allocations_v2 sa JOIN exam_room_usage u ON u.usage_id = sa.usage_id
                 WHERE u.exam_id = ex.exam_id) AS seated,
                (SELECT COUNT(DISTINCT u.room_id) FROM exam_room_usage u WHERE u.exam_id = ex.exam_id) AS rooms,
                (SELECT COUNT(*) FROM enrollments en WHERE en.class_id = ex.class_id AND en.session_id = ex.session_id
                 AND en.status IN " . EXAM_ROSTER_STATUS . " AND (COALESCE(ex.group_id,0) = 0 OR en.group_id = ex.group_id)) AS students
         FROM exams ex
         JOIN classes c ON c.class_id = ex.class_id
         LEFT JOIN `groups` g ON g.group_id = ex.group_id
         LEFT JOIN exam_subjects es ON es.exam_id = ex.exam_id
         WHERE ex.session_id = ?
         GROUP BY ex.exam_id
         ORDER BY MIN(es.exam_date) IS NULL, MIN(es.exam_date) DESC, ex.exam_name, c.class_num, ex.group_id",
        [(int)($_POST['session_id'] ?? 0)]
    )->fetchAll();
    ok(['exams' => $rows]);
}

if ($action === 'prepare') {
    $exams = chosenExams();
    $ids   = array_keys($exams);
    $rooms = dbQuery("SELECT * FROM exam_rooms_global WHERE is_active = 1")->fetchAll();
    usort($rooms, fn($a, $b) => strnatcasecmp($a['room_number'], $b['room_number']));
    $busy = seat_occupancy(array_map('intval', array_column($rooms, 'room_id')), $ids);
    $windows = array_merge(...array_values(array_map(fn($e) => $e['windows'], $exams)));
    $names = array_column(dbQuery("SELECT ex.exam_id, CONCAT(c.label, IF(g.group_name IS NULL, '', CONCAT(' (', g.group_name, ')'))) AS t
        FROM exams ex JOIN classes c ON c.class_id = ex.class_id LEFT JOIN `groups` g ON g.group_id = ex.group_id")->fetchAll(), 't', 'exam_id');
    $ph   = implode(',', array_fill(0, count($ids), '?'));
    $mine = array_map('intval', dbQuery("SELECT DISTINCT room_id FROM exam_room_usage WHERE exam_id IN ($ph)", $ids)->fetchAll(PDO::FETCH_COLUMN));

    foreach ($rooms as &$r) {
        $rid = (int)$r['room_id']; $taken = 0; $with = [];
        foreach ($busy[$rid] ?? [] as $people) {
            $hit = false;
            foreach ($people as $o) foreach ($windows as $w) if (seat_overlap($o['window'], $w)) { $hit = true; $with[$names[$o['exam_id']] ?? ''] = true; break; }
            if ($hit) $taken++;
        }
        $r = ['room_id' => $rid, 'room_number' => $r['room_number'], 'capacity' => (int)$r['capacity'], 'description' => $r['description'],
              'free' => max(0, (int)$r['capacity'] - $taken), 'shared_with' => array_keys($with), 'chosen' => in_array($rid, $mine, true)];
    }
    unset($r);
    $undated = 0;
    foreach ($exams as $e) foreach ($e['subjects'] as $s) if (!$s['exam_date'] || !$s['start_time']) $undated++;
    ok(['need' => seat_need($exams, seat_people($exams)), 'rooms' => $rooms, 'undated' => $undated,
        'classes' => count(array_unique(array_column($exams, 'class_id')))]);
}

if ($action === 'make_plan') {
    $exams   = chosenExams();
    $sameRoom = ($_POST['same_room'] ?? '1') === '1';
    $order   = in_array($_POST['order'] ?? '', ['name', 'random'], true) ? $_POST['order'] : 'roll';
    $people  = seat_people($exams);
    $queue   = seat_order($people, $order, ($_POST['mix'] ?? '0') === '1');
    if (!$queue) fail('No students take these exams.');

    db()->beginTransaction();
    $rooms = roomRows(idList('room_ids'), true);
    if (!$rooms) fail('Please choose at least one room.');
    $busy = seat_occupancy(array_map('intval', array_column($rooms, 'room_id')), array_keys($exams));

    $save = []; $noSeat = [];
    $place = function (array $p, array $takes) use (&$busy, &$save, &$noSeat, $rooms, $sameRoom) {
        $got = seat_take($busy, $rooms, $p['enrollment_id'], $takes, $sameRoom);
        if (!$got) { $noSeat[$p['enrollment_id']] = true; return; }
        foreach ($takes as $t) $save[] = [$p['enrollment_id'], $t['exam_id'], $t['exam_subject_id'], $got[0], $got[1]];
    };
    if ($sameRoom) {
        foreach ($queue as $p) $place($p, $p['takes']);
    } else {
        // Fill the rooms again from the first seat for every exam day.
        // The order is made for each day, because not every class writes every day.
        $days = [];
        foreach ($people as $id => $p) foreach ($p['takes'] as $t) {
            $day = $t['window'][0] ?? 0;
            $days[$day][$id] ??= ['takes' => []] + $p;
            $days[$day][$id]['takes'][] = $t;
        }
        ksort($days);
        foreach ($days as $list) {
            foreach (seat_order($list, $order, ($_POST['mix'] ?? '0') === '1') as $p) foreach ($p['takes'] as $t) $place($p, [$t]);
        }
    }
    if ($noSeat) fail(count($noSeat) . ' student(s) did not get a seat. Please choose one more room and try again. The old plan was not changed.');

    $ids = array_keys($exams);
    $ph  = implode(',', array_fill(0, count($ids), '?'));
    dbQuery("DELETE FROM exam_room_usage WHERE exam_id IN ($ph)", $ids); // the seats go with it
    seat_save($save);
    db()->commit();
    log_activity($uid, 'make_seat_plan', 'exams', (string)$ids[0], ['exam_ids' => $ids, 'students' => count($queue)]);
    planAnswer($exams, ['msg' => count($queue) . ' students have a seat now.']);
}

if ($action === 'get_plan') planAnswer(chosenExams());

if ($action === 'seat_missing' || $action === 'move_student') {
    $exams  = chosenExams();
    $ids    = array_keys($exams);
    $people = seat_people($exams);
    $only   = (int)($_POST['enrollment_id'] ?? 0);

    db()->beginTransaction();
    if ($action === 'move_student') {
        if (empty($people[$only]['takes'])) fail('This student was not found.');
        $rooms = roomRows([(int)($_POST['room_id'] ?? 0)], true);
        if (!$rooms) fail('Please choose a room.');
        $todo = [[$people[$only], $people[$only]['takes']]];
    } else {
        // Rooms these exams already use come first, then every other room.
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $used = array_map('intval', dbQuery("SELECT DISTINCT room_id FROM exam_room_usage WHERE exam_id IN ($ph)", $ids)->fetchAll(PDO::FETCH_COLUMN));
        $all  = array_map('intval', dbQuery("SELECT room_id FROM exam_rooms_global WHERE is_active = 1 ORDER BY room_number")->fetchAll(PDO::FETCH_COLUMN));
        $rooms = roomRows(array_values(array_unique(array_merge($used, $all))), true);
        $has = [];
        foreach (dbQuery("SELECT sa.enrollment_id, sa.exam_subject_id FROM seat_allocations_v2 sa JOIN exam_room_usage u ON u.usage_id = sa.usage_id WHERE u.exam_id IN ($ph)", $ids)->fetchAll() as $a) {
            $has[(int)$a['enrollment_id']][(int)$a['exam_subject_id']] = true;
        }
        $todo = [];
        foreach (seat_order($people, 'roll', false) as $p) {
            $left = array_values(array_filter($p['takes'], fn($t) => empty($has[$p['enrollment_id']][$t['exam_subject_id']])));
            if ($left) $todo[] = [$p, $left];
        }
        if (!$todo) fail('Every student already has a seat.');
    }

    $busy = seat_occupancy(array_map('intval', array_column($rooms, 'room_id')));
    $save = []; $noSeat = 0;
    foreach ($todo as [$p, $takes]) {
        $got = seat_take($busy, $rooms, $p['enrollment_id'], $takes, true);
        if (!$got) { $noSeat++; continue; }
        foreach ($takes as $t) $save[] = [$p['enrollment_id'], $t['exam_id'], $t['exam_subject_id'], $got[0], $got[1]];
    }
    if ($action === 'move_student') {
        if ($noSeat) fail('That room has no free seat for this student.');
        dbQuery("DELETE sa FROM seat_allocations_v2 sa JOIN exam_room_usage u ON u.usage_id = sa.usage_id
                 WHERE sa.enrollment_id = ? AND u.exam_id IN (" . implode(',', array_fill(0, count($ids), '?')) . ")", array_merge([$only], $ids));
    }
    if (!$save) fail('There is no free seat left. Please add a room.');
    seat_save($save);
    seat_tidy($ids);
    db()->commit();
    $done = count($todo) - $noSeat;
    log_activity($uid, $action === 'move_student' ? 'move_seat' : 'seat_missing', 'exams', (string)$ids[0], ['exam_ids' => $ids, 'enrollment_id' => $only ?: null, 'students' => $done]);
    planAnswer($exams, ['msg' => $action === 'move_student' ? $todo[0][0]['name'] . ' moved to ' . $rooms[0]['room_number'] . '.'
        : "$done student(s) got a seat." . ($noSeat ? " $noSeat still need one: please add a room." : '')]);
}

if ($action === 'set_excluded') {
    $exams = chosenExams();
    $eid   = (int)($_POST['enrollment_id'] ?? 0);
    $people = seat_people($exams);
    if (!isset($people[$eid])) fail('This student was not found.');
    $out = ($_POST['excluded'] ?? '1') === '1';
    db()->beginTransaction();
    foreach ($exams as $id => $e) {
        if ($out) {
            if (!in_array($id, array_column($people[$eid]['takes'], 'exam_id'), true)) continue;
            dbQuery("INSERT IGNORE INTO seat_exclusions (exam_id, enrollment_id, reason, created_by) VALUES (?,?,?,?)",
                [$id, $eid, mb_substr(trim($_POST['reason'] ?? ''), 0, 120) ?: null, $uid]);
            dbQuery("DELETE sa FROM seat_allocations_v2 sa JOIN exam_room_usage u ON u.usage_id = sa.usage_id
                     WHERE sa.enrollment_id = ? AND u.exam_id = ?", [$eid, $id]);
        } else {
            dbQuery("DELETE FROM seat_exclusions WHERE exam_id = ? AND enrollment_id = ?", [$id, $eid]);
        }
    }
    db()->commit();
    log_activity($uid, $out ? 'exclude_student' : 'include_student', 'enrollments', (string)$eid, ['exam_ids' => array_keys($exams)]);
    planAnswer($exams, ['msg' => $people[$eid]['name'] . ($out ? ' will not take this exam.' : ' takes this exam again. Press "Give them a seat".')]);
}

if ($action === 'clear_plan') {
    $exams = chosenExams();
    foreach (array_keys($exams) as $id) dbQuery("DELETE FROM exam_room_usage WHERE exam_id = ?", [$id]);
    log_activity($uid, 'clear_seat_plan', 'exams', (string)array_key_first($exams), ['exam_ids' => array_keys($exams)]);
    ok(['msg' => 'The seat plan was removed.']);
}

if ($action === 'save_room') {
    $id   = (int)($_POST['room_id'] ?? 0);
    $name = trim($_POST['room_number'] ?? '');
    $cap  = (int)($_POST['capacity'] ?? 0);
    $desc = trim($_POST['description'] ?? '') ?: null;
    if ($name === '' || mb_strlen($name) > 40) fail('Please write the room name (40 letters at most).');
    if ($cap < 1 || $cap > 500) fail('Number of seats must be between 1 and 500.');
    if ($desc !== null && mb_strlen($desc) > 120) fail('The place is too long.');

    $same = dbQuery("SELECT room_id, is_active FROM exam_rooms_global WHERE room_number = ? AND room_id <> ?", [$name, $id])->fetch();
    if ($same && ((int)$same['is_active'] || $id)) fail('There is already a room with this name.');
    if ($same) $id = (int)$same['room_id']; // a removed room with this name comes back

    if ($id) {
        $last = (int)dbQuery("SELECT MAX(CAST(sa.seat_number AS UNSIGNED)) FROM seat_allocations_v2 sa
            JOIN exam_room_usage u ON u.usage_id = sa.usage_id JOIN exam_subjects es ON es.exam_subject_id = sa.exam_subject_id
            WHERE u.room_id = ? AND (es.exam_date IS NULL OR es.exam_date >= CURDATE())", [$id])->fetchColumn();
        if ($cap < $last) fail("Seat $last of this room is already given to a student. Make the seat plan again before you lower the number of seats.");
        dbQuery("UPDATE exam_rooms_global SET room_number = ?, capacity = ?, description = ?, is_active = 1 WHERE room_id = ?", [$name, $cap, $desc, $id]);
    } else {
        dbQuery("INSERT INTO exam_rooms_global (room_number, capacity, description) VALUES (?,?,?)", [$name, $cap, $desc]);
        $id = (int)db()->lastInsertId();
    }
    log_activity($uid, 'save_exam_room', 'exam_rooms_global', (string)$id, ['room' => $name, 'capacity' => $cap]);
    ok(['room_id' => $id, 'msg' => "$name saved."]);
}

if ($action === 'delete_room') {
    $id   = (int)($_POST['room_id'] ?? 0);
    $room = dbQuery("SELECT room_number FROM exam_rooms_global WHERE room_id = ?", [$id])->fetch();
    if (!$room) fail('This room was not found.');
    $upcoming = (int)dbQuery("SELECT COUNT(DISTINCT sa.enrollment_id) FROM seat_allocations_v2 sa JOIN exam_room_usage u ON u.usage_id = sa.usage_id
        JOIN exam_subjects es ON es.exam_subject_id = sa.exam_subject_id
        WHERE u.room_id = ? AND (es.exam_date IS NULL OR es.exam_date >= CURDATE())", [$id])->fetchColumn();
    if ($upcoming) fail("$upcoming student(s) have a seat in this room. Move them first.");
    // Rooms used by past exams are only hidden, so old plans stay readable.
    if ((int)dbQuery("SELECT COUNT(*) FROM exam_room_usage WHERE room_id = ?", [$id])->fetchColumn()) {
        dbQuery("UPDATE exam_rooms_global SET is_active = 0 WHERE room_id = ?", [$id]);
    } else {
        dbQuery("DELETE FROM exam_rooms_global WHERE room_id = ?", [$id]);
    }
    log_activity($uid, 'delete_exam_room', 'exam_rooms_global', (string)$id, ['room' => $room['room_number']]);
    ok(['msg' => "{$room['room_number']} removed."]);
}

fail('Unknown action.');

} catch (Throwable $e) {
    error_log("EMS seat-plan [$action]: " . $e->getMessage() . ' @' . $e->getLine());
    fail('Something went wrong. Nothing was saved, please try again.');
}
