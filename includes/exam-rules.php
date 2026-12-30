<?php
/**
 * EMS — Exam rules (single source of truth)
 * ─────────────────────────────────────────────────────────────────
 * Every page that touches exams uses these functions, so admin, teacher
 * and student always see the same answer to:
 *   - who sits which subject          exam_subject_applies()
 *   - what grade a mark earns         exam_compute_marks()
 *   - what a student's GPA is         exam_rebuild_summary()
 *   - what publishing does            exam_publish()
 *
 * GPA = (sum of compulsory grade points + bonus) / number of compulsory
 * subjects, at most 5.00. Bonus = 4th-subject grade point above 2.00.
 * Failing the 4th subject gives no bonus but never fails the student.
 */

/** Enrollment statuses that belong in a class's exam lists. */
const EXAM_ROSTER_STATUS = "('active','passed','promoted','failed')";

// ── GRADING ──────────────────────────────────────────────────────────

/** Percentage → [letter, grade point]. */
function exam_grade(float $pct): array {
    if ($pct >= 80) return ['A+', 5.00];
    if ($pct >= 70) return ['A',  4.00];
    if ($pct >= 60) return ['A-', 3.50];
    if ($pct >= 50) return ['B',  3.00];
    if ($pct >= 40) return ['C',  2.00];
    if ($pct >= 33) return ['D',  1.00];
    return ['F', 0.00];
}

/** Overall letter for a GPA. A failed student is always F. */
function exam_gpa_letter(?float $gpa, ?string $status = 'pass'): string {
    if ($gpa === null || $status === 'fail') return 'F';
    foreach ([['A+', 5.0], ['A', 4.0], ['A-', 3.5], ['B', 3.0], ['C', 2.0], ['D', 1.0]] as [$letter, $min]) {
        if ($gpa >= $min) return $letter;
    }
    return 'F';
}

/** Full marks of one exam subject after conversion. */
function exam_subject_full(array $es): float {
    return (!empty($es['has_mcq']) ? (float)($es['mcq_convert_to'] ?: $es['mcq_full_marks']) : 0)
         + (!empty($es['has_cq'])  ? (float)($es['cq_convert_to']  ?: $es['cq_full_marks'])  : 0);
}

/** Turns raw marks into a student_marks row. MCQ, CQ and the total must each pass. */
function exam_compute_marks(array $es, ?float $mcqRaw, ?float $cqRaw): array {
    $passPct = (float)($es['pass_percentage'] ?? 33);
    $total = 0.0; $pass = true; $conv = ['mcq' => null, 'cq' => null];

    foreach (['mcq' => $mcqRaw, 'cq' => $cqRaw] as $part => $raw) {
        if (empty($es["has_$part"])) continue;
        if ($raw === null) { $pass = false; continue; } // a missing part can never pass
        $full = (float)$es["{$part}_full_marks"];
        $eff  = (float)($es["{$part}_convert_to"] ?: $full);
        $conv[$part] = $full > 0 ? min($eff, round($raw / $full * $eff, 2)) : $raw;
        $total += $conv[$part];
        if ($eff > 0 && $conv[$part] / $eff * 100 < $passPct - 0.001) $pass = false;
    }
    $fullAll = exam_subject_full($es);
    $pct = $fullAll > 0 ? $total / $fullAll * 100 : 0;
    if ($pct < $passPct - 0.001) $pass = false;
    [$letter, $gp] = $pass ? exam_grade($pct) : ['F', 0.00]; // a failed subject is always F

    return [
        'mcq_marks_raw' => !empty($es['has_mcq']) ? $mcqRaw : null, 'mcq_marks_converted' => $conv['mcq'],
        'cq_marks_raw'  => !empty($es['has_cq'])  ? $cqRaw  : null, 'cq_marks_converted'  => $conv['cq'],
        'total_marks'   => round($total, 2), 'grade' => $letter, 'grade_point' => $gp,
        'subject_status' => $pass ? 'pass' : 'fail',
    ];
}

// ── WHO SITS WHAT ────────────────────────────────────────────────────

/**
 * Does this student sit this subject?
 * $student: group_id, main_subject_id, fourth_subject_id, eliminated_subject_id
 * $subject: subject_id, is_choice, subj_group_id
 */
function exam_subject_applies(array $student, array $subject, int $examGroupId = 0): bool {
    $subjectId    = (int)$subject['subject_id'];
    $subjectGroup = (int)($subject['subj_group_id'] ?? 0);
    $myGroup      = (int)($student['group_id'] ?? 0);

    if ((int)($student['eliminated_subject_id'] ?? 0) === $subjectId) return false;
    if ((int)($student['fourth_subject_id'] ?? 0) === $subjectId) return true;
    if ((int)($subject['is_choice'] ?? 0) === 1) {
        return (int)($student['main_subject_id'] ?? 0) === $subjectId
            && (!$subjectGroup || $subjectGroup === $myGroup);
    }
    $needGroup = $subjectGroup ?: $examGroupId;
    return !$needGroup || $needGroup === $myGroup;
}

function exam_load(int $examId): ?array {
    return dbQuery(
        "SELECT e.*, c.label AS class_label, c.class_num, sess.label AS session_label,
                sess.session_year, sess.session_id AS sess_id, g.group_name
         FROM exams e
         JOIN classes c ON c.class_id = e.class_id
         JOIN sessions sess ON sess.session_id = e.session_id
         LEFT JOIN `groups` g ON g.group_id = e.group_id
         WHERE e.exam_id = ?", [$examId]
    )->fetch() ?: null;
}

function exam_subjects(int $examId): array {
    return dbQuery(
        "SELECT es.*, s.subject_name, s.subject_code, s.is_choice, s.group_id AS subj_group_id
         FROM exam_subjects es
         JOIN subjects s ON s.subject_id = es.subject_id
         WHERE es.exam_id = ?
         ORDER BY es.sort_order, es.exam_date, es.start_time, s.subject_name", [$examId]
    )->fetchAll();
}

/**
 * Everyone who sits at least one subject of this exam: the exam's own class and
 * group, plus students of other groups who take one of its subjects as 4th.
 */
function exam_students(array $exam, ?array $subjects = null): array {
    $subjects ??= exam_subjects((int)$exam['exam_id']);
    $rows = dbQuery(
        "SELECT en.enrollment_id, en.roll_number, en.group_id, en.main_subject_id,
                en.fourth_subject_id, en.eliminated_subject_id, g.group_name,
                st.sys_uid, st.full_name, st.student_id, st.gender, st.photo_path, su.is_active,
                se.exclusion_id IS NOT NULL AS is_excluded, se.reason AS exclusion_reason
         FROM enrollments en
         JOIN students st ON st.sys_uid = en.sys_uid
         JOIN system_users su ON su.sys_uid = en.sys_uid
         LEFT JOIN `groups` g ON g.group_id = en.group_id
         LEFT JOIN seat_exclusions se ON se.exam_id = ? AND se.enrollment_id = en.enrollment_id
         WHERE en.class_id = ? AND en.session_id = ? AND en.status IN " . EXAM_ROSTER_STATUS . "
         ORDER BY en.roll_number IS NULL, en.roll_number, st.full_name",
        [$exam['exam_id'], $exam['class_id'], $exam['session_id']]
    )->fetchAll();

    $group = (int)($exam['group_id'] ?? 0);
    return array_values(array_filter($rows, function ($st) use ($subjects, $group) {
        foreach ($subjects as $sub) if (exam_subject_applies($st, $sub, $group)) return true;
        return false;
    }));
}

/** Is this the student's own exam (not just a visit for a 4th subject)? */
function exam_is_home(array $exam, array $student): bool {
    return !(int)($exam['group_id'] ?? 0) || (int)$exam['group_id'] === (int)($student['group_id'] ?? 0);
}

/**
 * The same exam in another group (same name, class and session). A student whose
 * 4th subject belongs to another group sits it there.
 */
function exam_sibling_with_subject(array $exam, int $subjectId): ?array {
    return dbQuery(
        "SELECT ex.*, es.exam_subject_id FROM exams ex
         JOIN exam_subjects es ON es.exam_id = ex.exam_id AND es.subject_id = ?
         WHERE ex.exam_name = ? AND ex.class_id = ? AND ex.session_id = ? AND ex.exam_id <> ?
         ORDER BY ex.exam_id LIMIT 1",
        [$subjectId, $exam['exam_name'], $exam['class_id'], $exam['session_id'], $exam['exam_id']]
    )->fetch() ?: null;
}

/**
 * Every subject one student sits for an exam, with their room.
 * Includes a 4th subject taken in another group's exam.
 */
function exam_student_subjects(array $exam, array $student): array {
    $mine = array_values(array_filter(
        exam_subjects((int)$exam['exam_id']),
        fn($s) => exam_subject_applies($student, $s, (int)($exam['group_id'] ?? 0))
    ));
    $fourth = (int)($student['fourth_subject_id'] ?? 0);
    if ($fourth && !in_array($fourth, array_map('intval', array_column($mine, 'subject_id')), true)
        && ($sib = exam_sibling_with_subject($exam, $fourth))) {
        foreach (exam_subjects((int)$sib['exam_id']) as $s) {
            if ((int)$s['subject_id'] === $fourth) $mine[] = $s;
        }
    }
    foreach ($mine as &$s) {
        $s['is_fourth'] = $fourth && (int)$s['subject_id'] === $fourth;
        $s['room_number'] = null; $s['room_note'] = null;
        $room = dbQuery(
            "SELECT r.room_number, r.description FROM seat_allocations_v2 sa
             JOIN exam_room_usage u ON u.usage_id = sa.usage_id
             JOIN exam_rooms_global r ON r.room_id = u.room_id
             WHERE sa.enrollment_id = ? AND sa.exam_subject_id = ? LIMIT 1",
            [$student['enrollment_id'], $s['exam_subject_id']]
        )->fetch();
        if ($room) { $s['room_number'] = $room['room_number']; $s['room_note'] = $room['description']; }
    }
    unset($s);
    return $mine;
}

// ── RESULTS ──────────────────────────────────────────────────────────

/** Recalculates one student's result for one exam. */
function exam_rebuild_summary(int $enrollmentId, int $examId, bool $followSibling = true): void {
    $exam = exam_load($examId);
    $st   = dbQuery("SELECT * FROM enrollments WHERE enrollment_id = ?", [$enrollmentId])->fetch();
    if (!$exam || !$st) return;

    // Only visiting this exam for a 4th subject: the result belongs to the student's own exam.
    if (!exam_is_home($exam, $st)) {
        dbQuery("DELETE FROM exam_results_summary WHERE enrollment_id = ? AND exam_id = ?", [$enrollmentId, $examId]);
        $home = $followSibling ? dbQuery(
            "SELECT exam_id FROM exams WHERE exam_name = ? AND class_id = ? AND session_id = ? AND group_id = ? ORDER BY exam_id LIMIT 1",
            [$exam['exam_name'], $exam['class_id'], $exam['session_id'], $st['group_id']]
        )->fetchColumn() : null;
        if ($home) exam_rebuild_summary($enrollmentId, (int)$home, false);
        return;
    }

    $marks = dbQuery(
        "SELECT sm.grade_point, sm.subject_status, sm.total_marks, es.subject_id
         FROM student_marks sm JOIN exam_subjects es ON es.exam_subject_id = sm.exam_subject_id
         WHERE sm.enrollment_id = ? AND es.exam_id = ? AND sm.total_marks IS NOT NULL",
        [$enrollmentId, $examId]
    )->fetchAll();

    $fourth = (int)($st['fourth_subject_id'] ?? 0);
    if ($marks && $fourth && !in_array($fourth, array_map('intval', array_column($marks, 'subject_id')), true)
        && ($sib = exam_sibling_with_subject($exam, $fourth))) {
        $extra = dbQuery(
            "SELECT grade_point, subject_status, total_marks, ? AS subject_id FROM student_marks
             WHERE enrollment_id = ? AND exam_subject_id = ? AND total_marks IS NOT NULL",
            [$fourth, $enrollmentId, $sib['exam_subject_id']]
        )->fetch();
        if ($extra) $marks[] = $extra;
    }
    if (!$marks) {
        dbQuery("DELETE FROM exam_results_summary WHERE enrollment_id = ? AND exam_id = ?", [$enrollmentId, $examId]);
        return;
    }

    $gp = 0.0; $count = 0; $total = 0.0; $bonus = 0.0; $failed = false;
    foreach ($marks as $m) {
        $total += (float)$m['total_marks'];
        if ($fourth && (int)$m['subject_id'] === $fourth) {
            if ($m['subject_status'] !== 'fail') $bonus = max(0.0, (float)$m['grade_point'] - 2.0);
            continue;
        }
        $count++;
        if ($m['subject_status'] === 'fail') $failed = true; // F earns no points
        else $gp += (float)$m['grade_point'];
    }
    $gpa = $count ? round(min(5.0, ($gp + $bonus) / $count), 2) : 0.0;

    dbQuery(
        "INSERT INTO exam_results_summary (enrollment_id, exam_id, total_marks, gpa, overall_status, calculated_at)
         VALUES (?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE total_marks = VALUES(total_marks), gpa = VALUES(gpa),
             overall_status = VALUES(overall_status), calculated_at = NOW()",
        [$enrollmentId, $examId, $total, $gpa, $failed || !$count ? 'fail' : 'pass']
    );
}

/** One student's marks and result: ['subjects' => [... + 'marks'], 'summary' => row|null, 'of' => ranked students]. */
function exam_student_result(array $exam, array $student): array {
    $subjects = exam_student_subjects($exam, $student);
    usort($subjects, fn($a, $b) => $a['is_fourth'] <=> $b['is_fourth']);
    foreach ($subjects as &$s) {
        $s['marks'] = dbQuery("SELECT * FROM student_marks WHERE enrollment_id = ? AND exam_subject_id = ? AND total_marks IS NOT NULL",
            [$student['enrollment_id'], $s['exam_subject_id']])->fetch() ?: null;
    }
    unset($s);
    return [
        'subjects' => $subjects,
        'summary'  => dbQuery("SELECT * FROM exam_results_summary WHERE enrollment_id = ? AND exam_id = ?",
            [$student['enrollment_id'], $exam['exam_id']])->fetch() ?: null,
        'of'       => (int)dbQuery("SELECT COUNT(*) FROM exam_results_summary WHERE exam_id = ?", [$exam['exam_id']])->fetchColumn(),
    ];
}

/** Adds 'position' to result rows: passed first, then GPA, then total. Equal results share a place. */
function exam_rank_rows(array $rows): array {
    usort($rows, fn($a, $b) =>
        [$a['overall_status'] === 'fail', -(float)$a['gpa'], -(float)$a['total_marks']]
        <=> [$b['overall_status'] === 'fail', -(float)$b['gpa'], -(float)$b['total_marks']]);
    $prev = null; $place = 0;
    foreach ($rows as $i => &$r) {
        $key = [$r['overall_status'], (float)$r['gpa'], (float)$r['total_marks']];
        if ($key !== $prev) $place = $i + 1;
        $r['position'] = $place;
        $prev = $key;
    }
    unset($r);
    return $rows;
}

/** Recalculates and ranks everyone in an exam. Returns the number of results. */
function exam_rebuild_all(int $examId): int {
    $ids = dbQuery(
        "SELECT DISTINCT sm.enrollment_id FROM student_marks sm
         JOIN exam_subjects es ON es.exam_subject_id = sm.exam_subject_id WHERE es.exam_id = ?
         UNION SELECT enrollment_id FROM exam_results_summary WHERE exam_id = ?", [$examId, $examId]
    )->fetchAll(PDO::FETCH_COLUMN);
    foreach ($ids as $id) exam_rebuild_summary((int)$id, $examId);

    return exam_rerank($examId);
}

/** Writes everyone's place in an exam. Returns the number of results. */
function exam_rerank(int $examId): int {
    $rows = exam_rank_rows(dbQuery(
        "SELECT summary_id, gpa, total_marks, overall_status FROM exam_results_summary WHERE exam_id = ?", [$examId]
    )->fetchAll());
    foreach ($rows as $r) {
        dbQuery("UPDATE exam_results_summary SET position = ? WHERE summary_id = ?", [$r['position'], $r['summary_id']]);
    }
    return count($rows);
}

/**
 * After marks change: recalculates only those students. Exams whose results are
 * already out are ranked again, including the home exam of a 4th-subject visitor.
 */
function exam_after_marks_change(int $examId, array $enrollmentIds): void {
    if (!$enrollmentIds) return;
    foreach ($enrollmentIds as $id) exam_rebuild_summary((int)$id, $examId);
    foreach (dbQuery(
        "SELECT ex.exam_id FROM exams ex JOIN exams me ON me.exam_id = ?
         WHERE ex.exam_name = me.exam_name AND ex.class_id = me.class_id AND ex.session_id = me.session_id
           AND ex.status = 'published'", [$examId]
    )->fetchAll(PDO::FETCH_COLUMN) as $id) exam_rerank((int)$id);
}

/** Students who still have a subject without marks: [[name, id, missing => [subjects]], …] */
function exam_missing_marks(array $exam): array {
    $subjects = exam_subjects((int)$exam['exam_id']);
    $have = [];
    foreach (dbQuery(
        "SELECT sm.enrollment_id, sm.exam_subject_id FROM student_marks sm
         JOIN exam_subjects es ON es.exam_subject_id = sm.exam_subject_id
         WHERE es.exam_id = ? AND sm.total_marks IS NOT NULL", [$exam['exam_id']]
    )->fetchAll() as $m) $have[$m['enrollment_id']][$m['exam_subject_id']] = true;

    $out = [];
    foreach (exam_students($exam, $subjects) as $st) {
        if ((int)$st['is_excluded']) continue;
        $missing = [];
        foreach ($subjects as $s) {
            if (exam_subject_applies($st, $s, (int)($exam['group_id'] ?? 0))
                && empty($have[$st['enrollment_id']][$s['exam_subject_id']])) $missing[] = $s['subject_name'];
        }
        if ($missing) $out[] = ['name' => $st['full_name'], 'id' => $st['student_id'], 'missing' => $missing];
    }
    return $out;
}

/** Publishes results: recalculate, rank, lock marks, make visible. Returns students ranked. */
function exam_publish(int $examId): int {
    db()->beginTransaction();
    try {
        $count = exam_rebuild_all($examId);
        dbQuery("UPDATE student_marks sm JOIN exam_subjects es ON es.exam_subject_id = sm.exam_subject_id
                 SET sm.is_locked = 1 WHERE es.exam_id = ?", [$examId]);
        dbQuery("UPDATE exams SET status = 'published', published_at = NOW() WHERE exam_id = ?", [$examId]);
        db()->commit();
        return $count;
    } catch (Throwable $e) {
        db()->rollBack();
        throw $e;
    }
}

/** Hides results again and unlocks the marks. */
function exam_unpublish(int $examId): void {
    db()->beginTransaction();
    try {
        dbQuery("UPDATE student_marks sm JOIN exam_subjects es ON es.exam_subject_id = sm.exam_subject_id
                 SET sm.is_locked = 0 WHERE es.exam_id = ?", [$examId]);
        dbQuery("UPDATE exams SET status = 'ongoing', published_at = NULL WHERE exam_id = ?", [$examId]);
        db()->commit();
    } catch (Throwable $e) {
        db()->rollBack();
        throw $e;
    }
}
