<?php
/**
 * EMS — Seat planner
 * ─────────────────────────────────────────────────────────────────
 * Used by admin/ajax/seat-plan.php and admin/pdf/seat-plan.php.
 *
 * A plan covers one or more exams at once (Class 6 + Class 7 + ...).
 * Every student gets one seat; a seat is free when nobody else sits on
 * it at the same date and time, whichever exam that person belongs to.
 *
 * Tables: exam_rooms_global (rooms), exam_room_usage (exam ↔ room),
 *         seat_allocations_v2 (who sits where, per subject),
 *         seat_exclusions (students not taking an exam).
 */
require_once __DIR__ . '/exam-rules.php';

/** [start, end] of an exam subject as timestamps, or null when it has no date yet. */
function seat_window(array $s): ?array {
    if (empty($s['exam_date'])) return null;
    if (empty($s['start_time'])) return [strtotime($s['exam_date']), strtotime($s['exam_date'] . ' +1 day')];
    $start = strtotime($s['exam_date'] . ' ' . $s['start_time']);
    return [$start, $start + ((int)($s['duration_min'] ?? 0) ?: 180) * 60];
}

function seat_overlap(?array $a, ?array $b): bool {
    return $a && $b && $a[0] < $b[1] && $b[0] < $a[1];
}

/** exam_id => exam with 'subjects', 'windows' and a short 'title' such as "Class 9 (Science)". */
function seat_exams(array $examIds): array {
    $out = [];
    foreach (array_unique(array_map('intval', $examIds)) as $id) {
        if (!$exam = exam_load($id)) continue;
        $exam['subjects'] = exam_subjects($id);
        $exam['windows']  = array_values(array_filter(array_map('seat_window', $exam['subjects'])));
        $exam['title']    = $exam['class_label'] . ($exam['group_name'] ? ' (' . $exam['group_name'] . ')' : '');
        $out[$id] = $exam;
    }
    uasort($out, fn($a, $b) => [$a['class_num'], (int)$a['group_id'], $a['exam_id']] <=> [$b['class_num'], (int)$b['group_id'], $b['exam_id']]);
    return $out;
}

/**
 * Everyone sitting these exams, once each: enrollment_id => person with
 * 'takes' (subjects to seat) and 'excluded' (exam ids they don't take).
 * A student of another group who takes a 4th subject here is included.
 */
function seat_people(array $exams): array {
    $people = [];
    foreach ($exams as $examId => $exam) {
        foreach (exam_students($exam, $exam['subjects']) as $st) {
            if (!(int)$st['is_active']) continue;
            $id = (int)$st['enrollment_id'];
            $people[$id] ??= [
                'enrollment_id' => $id, 'name' => $st['full_name'], 'student_id' => $st['student_id'], 'roll' => $st['roll_number'],
                'class_id' => (int)$exam['class_id'], 'title' => $exam['title'], 'home' => null, 'takes' => [], 'excluded' => [],
            ];
            if (exam_is_home($exam, $st)) { $people[$id]['home'] = $examId; $people[$id]['title'] = $exam['title']; }
            else $people[$id]['title'] = $exam['class_label'] . ($st['group_name'] ? ' (' . $st['group_name'] . ')' : '');
            if ((int)$st['is_excluded']) { $people[$id]['excluded'][] = $examId; continue; }
            foreach ($exam['subjects'] as $s) {
                if (exam_subject_applies($st, $s, (int)$exam['group_id'])) {
                    $people[$id]['takes'][] = ['exam_id' => $examId, 'exam_subject_id' => (int)$s['exam_subject_id'], 'window' => seat_window($s)];
                }
            }
        }
    }
    return $people;
}

/** The most seats needed at one moment. */
function seat_need(array $exams, array $people): int {
    $byExam = [];
    foreach ($people as $p) foreach ($p['takes'] as $t) $byExam[$t['exam_id']][$p['enrollment_id']] = true;
    $max = 0;
    foreach ($exams as $exam) {
        foreach ($exam['windows'] ?: [null] as $w) {
            $here = $byExam[$exam['exam_id']] ?? [];
            foreach ($exams as $other) {
                if ($other['exam_id'] === $exam['exam_id']) continue;
                foreach ($other['windows'] as $ow) {
                    if (seat_overlap($w, $ow)) { $here += $byExam[$other['exam_id']] ?? []; break; }
                }
            }
            $max = max($max, count($here));
        }
    }
    return $max;
}

/** Seats taken in rooms: [room_id][seat][] = ['window','exam_id','enrollment_id'], leaving out $skipExams. */
function seat_occupancy(array $roomIds, array $skipExams = []): array {
    if (!$roomIds) return [];
    $ph = implode(',', array_fill(0, count($roomIds), '?'));
    $out = [];
    foreach (dbQuery(
        "SELECT u.room_id, u.exam_id, sa.seat_number, sa.enrollment_id, es.exam_date, es.start_time, es.duration_min
         FROM seat_allocations_v2 sa
         JOIN exam_room_usage u ON u.usage_id = sa.usage_id
         JOIN exam_subjects es ON es.exam_subject_id = sa.exam_subject_id
         WHERE u.room_id IN ($ph)", array_values($roomIds)
    )->fetchAll() as $r) {
        if (in_array((int)$r['exam_id'], $skipExams, true)) continue;
        $out[(int)$r['room_id']][(int)$r['seat_number']][] = [
            'window' => seat_window($r), 'exam_id' => (int)$r['exam_id'], 'enrollment_id' => (int)$r['enrollment_id'],
        ];
    }
    return $out;
}

/**
 * May this person use this seat for these subjects? Within one exam a seat always
 * keeps one owner, so students are not confused by shared seats.
 */
function seat_is_free(array $taken, int $enrollmentId, array $takes, bool $oneOwner): bool {
    foreach ($taken as $o) {
        if ($o['enrollment_id'] === $enrollmentId) continue;
        foreach ($takes as $t) {
            if ($oneOwner && $o['exam_id'] === $t['exam_id']) return false;
            if (seat_overlap($o['window'], $t['window'])) return false;
            if (!$o['window'] && !$t['window'] && $o['exam_id'] === $t['exam_id']) return false;
        }
    }
    return true;
}

/** Finds the first free seat, marks it as taken, and returns [room_id, seat], or null when nothing is free. */
function seat_take(array &$occupied, array $rooms, int $enrollmentId, array $takes, bool $oneOwner): ?array {
    foreach ($rooms as $room) {
        $rid = (int)$room['room_id'];
        for ($seat = 1; $seat <= (int)$room['capacity']; $seat++) {
            if (!seat_is_free($occupied[$rid][$seat] ?? [], $enrollmentId, $takes, $oneOwner)) continue;
            foreach ($takes as $t) $occupied[$rid][$seat][] = ['window' => $t['window'], 'exam_id' => $t['exam_id'], 'enrollment_id' => $enrollmentId];
            return [$rid, $seat];
        }
    }
    return null;
}

/** Orders people for seating. $mix alternates classes, so neighbours write different papers. */
function seat_order(array $people, string $order, bool $mix): array {
    $queues = [];
    foreach ($people as $p) if ($p['takes']) $queues[$p['class_id']][$p['title']][] = $p;
    $lists = [];
    foreach ($queues as $classId => $groups) {
        foreach ($groups as &$g) {
            if ($order === 'random') shuffle($g);
            elseif ($order === 'name') usort($g, fn($a, $b) => strcoll($a['name'], $b['name']));
            else usort($g, fn($a, $b) => [$a['roll'] === null, (int)$a['roll'], $a['name']] <=> [$b['roll'] === null, (int)$b['roll'], $b['name']]);
        }
        unset($g);
        ksort($groups);
        $lists[$classId] = array_merge(...array_values($groups));
    }
    if (!$mix || count($lists) < 2) return array_merge(...array_values($lists ?: [[]]));

    $out = [];
    foreach (seat_time_groups($lists) as $together) {
        $part = array_intersect_key($lists, array_flip($together));
        // Always take the next student from the class with the most left, never the same class twice in a row if avoidable.
        $last = null;
        while ($part) {
            uasort($part, fn($a, $b) => count($b) <=> count($a));
            $pick = null;
            foreach ($part as $classId => $l) if ($classId !== $last) { $pick = $classId; break; }
            $pick ??= array_key_first($part);
            $out[] = array_shift($part[$pick]);
            if (!$part[$pick]) unset($part[$pick]);
            $last = $pick;
        }
    }
    return $out;
}

/**
 * Groups of classes that write at the same time. Only these are mixed: a class that
 * writes on other days would leave gaps between the others.
 */
function seat_time_groups(array $lists): array {
    $windows = [];
    foreach ($lists as $classId => $people) {
        $windows[$classId] = [];
        foreach ($people as $p) foreach ($p['takes'] as $t) if ($t['window']) $windows[$classId][implode('-', $t['window'])] = $t['window'];
    }
    $groups = [];
    foreach ($windows as $classId => $mine) {
        $new = [$classId];
        foreach ($groups as $k => $group) {
            foreach ($group as $other) {
                foreach ($mine as $a) foreach ($windows[$other] as $b) {
                    if (seat_overlap($a, $b)) { $new = array_merge($new, $group); unset($groups[$k]); continue 4; }
                }
            }
        }
        $groups[] = $new;
    }
    return $groups;
}

/** Saves [enrollment_id, exam_id, exam_subject_id, room_id, seat] rows; adds the exam ↔ room links it needs. */
function seat_save(array $rows): void {
    $usage = [];
    foreach ($rows as $r) {
        $key = $r[1] . '-' . $r[3];
        if (isset($usage[$key])) continue;
        dbQuery("INSERT IGNORE INTO exam_room_usage (exam_id, room_id, sort_order) VALUES (?,?,?)", [$r[1], $r[3], count($usage)]);
        $usage[$key] = (int)dbQuery("SELECT usage_id FROM exam_room_usage WHERE exam_id = ? AND room_id = ?", [$r[1], $r[3]])->fetchColumn();
    }
    foreach (array_chunk($rows, 200) as $part) {
        $p = [];
        foreach ($part as $r) array_push($p, $usage[$r[1] . '-' . $r[3]], $r[0], $r[2], (string)$r[4]);
        dbQuery("INSERT INTO seat_allocations_v2 (usage_id, enrollment_id, exam_subject_id, seat_number) VALUES "
            . implode(',', array_fill(0, count($part), '(?,?,?,?)')), $p);
    }
}

/** Removes room links that no longer hold anyone. */
function seat_tidy(array $examIds): void {
    foreach ($examIds as $id) {
        dbQuery("DELETE u FROM exam_room_usage u LEFT JOIN seat_allocations_v2 sa ON sa.usage_id = u.usage_id
                 WHERE u.exam_id = ? AND sa.allocation_id IS NULL", [$id]);
    }
}

/** "1-30, 32, 35-40" */
function seat_rolls(array $rolls): string {
    $rolls = array_unique(array_map('intval', array_filter($rolls)));
    sort($rolls);
    $out = [];
    for ($i = 0, $n = count($rolls); $i < $n; $i = $j + 1) {
        for ($j = $i; $j + 1 < $n && $rolls[$j + 1] === $rolls[$j] + 1; $j++);
        $out[] = $j > $i ? $rolls[$i] . '-' . $rolls[$j] : (string)$rolls[$i];
    }
    return implode(', ', $out);
}

/**
 * The saved plan of these exams, by room:
 * ['rooms' => [[room_id, room_number, description, capacity, students => [...], groups => ["Class 6" => rolls]]],
 *  'unseated' => people without a seat for something, 'excluded' => people not taking an exam, 'total' => people to seat]
 * $date limits it to one exam day.
 */
function seat_plan(array $exams, string $date = ''): array {
    $people = seat_people($exams);
    $rooms = []; $seated = [];
    if ($exams) {
        $ph = implode(',', array_fill(0, count($exams), '?'));
        foreach (dbQuery(
            "SELECT sa.enrollment_id, sa.exam_subject_id, sa.seat_number, r.room_id, r.room_number, r.description, r.capacity, es.exam_date
             FROM seat_allocations_v2 sa
             JOIN exam_room_usage u ON u.usage_id = sa.usage_id
             JOIN exam_rooms_global r ON r.room_id = u.room_id
             JOIN exam_subjects es ON es.exam_subject_id = sa.exam_subject_id
             WHERE u.exam_id IN ($ph)", array_keys($exams)
        )->fetchAll() as $a) {
            $eid = (int)$a['enrollment_id'];
            $seated[$eid][(int)$a['exam_subject_id']] = true;
            if (!isset($people[$eid]) || ($date !== '' && $a['exam_date'] !== $date)) continue;
            $rid = (int)$a['room_id'];
            $rooms[$rid] ??= ['room_id' => $rid, 'room_number' => $a['room_number'], 'description' => $a['description'],
                              'capacity' => (int)$a['capacity'], 'students' => []];
            $p = $people[$eid];
            $rooms[$rid]['students'][$eid] ??= ['enrollment_id' => $eid, 'name' => $p['name'], 'student_id' => $p['student_id'],
                'roll' => $p['roll'], 'title' => $p['title'], 'seat' => (int)$a['seat_number']];
        }
    }
    foreach ($rooms as &$r) {
        $r['students'] = array_values($r['students']);
        usort($r['students'], fn($a, $b) => [$a['seat'], $a['title']] <=> [$b['seat'], $b['title']]);
        $groups = [];
        foreach ($r['students'] as $s) $groups[$s['title']][] = $s['roll'];
        ksort($groups);
        $r['groups'] = [];
        foreach ($groups as $title => $rolls) $r['groups'][] = ['title' => $title, 'count' => count($rolls), 'rolls' => seat_rolls($rolls)];
    }
    unset($r);
    uasort($rooms, fn($a, $b) => strnatcasecmp($a['room_number'], $b['room_number']));

    $unseated = []; $excluded = []; $total = 0;
    foreach ($people as $p) {
        $slim = ['enrollment_id' => $p['enrollment_id'], 'name' => $p['name'], 'student_id' => $p['student_id'], 'roll' => $p['roll'], 'title' => $p['title']];
        if ($p['takes']) {
            $total++;
            foreach ($p['takes'] as $t) if (empty($seated[$p['enrollment_id']][$t['exam_subject_id']])) { $unseated[] = $slim; break; }
        }
        if ($p['excluded']) $excluded[] = $slim;
    }
    return ['rooms' => array_values($rooms), 'unseated' => $unseated, 'excluded' => $excluded, 'total' => $total];
}
