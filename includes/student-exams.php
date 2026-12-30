<?php
/**
 * EMS — What a student may see about an exam.
 * Shared by the student AJAX handlers and the student PDF downloads.
 */
require_once __DIR__ . '/exam-rules.php';

/** Enrollment belongs to this login, and the exam is for that class, session and group. */
function student_owns_exam(?array $st, ?array $exam, string $uid): bool {
    return $st && $exam && $st['sys_uid'] === $uid
        && (int)$exam['class_id'] === (int)$st['class_id']
        && (int)$exam['session_id'] === (int)$st['session_id']
        && exam_is_home($exam, $st);
}

/** ['due', 'paid', 'balance', 'clear'] for one enrollment. */
function student_fees(int $enrollmentId): array {
    $r = dbQuery(
        "SELECT COALESCE(SUM(pd.amount_due), 0) AS due, COALESCE(SUM(p.paid), 0) AS paid
         FROM payment_dues pd
         LEFT JOIN (SELECT due_id, SUM(amount_paid) AS paid FROM payment_records GROUP BY due_id) p ON p.due_id = pd.due_id
         WHERE pd.enrollment_id = ?", [$enrollmentId]
    )->fetch();
    $balance = round((float)$r['due'] - (float)$r['paid'], 2);
    return ['due' => (float)$r['due'], 'paid' => (float)$r['paid'], 'balance' => $balance, 'clear' => $balance <= 0];
}

function student_is_excluded(int $examId, int $enrollmentId): bool {
    return (bool)dbQuery("SELECT 1 FROM seat_exclusions WHERE exam_id = ? AND enrollment_id = ?", [$examId, $enrollmentId])->fetchColumn();
}

/** Why the admit card can't be given, or '' when it can. */
function student_admit_card_block(?array $st, ?array $exam, string $uid): string {
    if (!student_owns_exam($st, $exam, $uid)) return 'This exam was not found for your class.';
    if (!student_fees((int)$st['enrollment_id'])['clear']) return 'Your admit card is locked because you have unpaid fees. Please pay your dues first.';
    if (student_is_excluded((int)$exam['exam_id'], (int)$st['enrollment_id'])) return 'You are not registered for this exam. Please contact the school office.';
    if (!exam_student_subjects($exam, $st)) return 'The exam timetable is not ready yet.';
    return '';
}

/** Every enrollment of this student, newest first. */
function student_enrollments(string $uid): array {
    return dbQuery(
        "SELECT e.*, sess.session_year, c.label AS class_label, g.group_name
         FROM enrollments e
         JOIN sessions sess ON sess.session_id = e.session_id
         JOIN classes c ON c.class_id = e.class_id
         LEFT JOIN `groups` g ON g.group_id = e.group_id
         WHERE e.sys_uid = ? ORDER BY sess.session_year DESC, e.enrollment_id DESC", [$uid]
    )->fetchAll();
}

/** Exams of the student's own class and group, with first/last date. */
function student_exam_list(array $enrollment): array {
    return dbQuery(
        "SELECT ex.*, MIN(es.exam_date) AS first_date, MAX(es.exam_date) AS last_date, COUNT(es.exam_subject_id) AS subject_count
         FROM exams ex LEFT JOIN exam_subjects es ON es.exam_id = ex.exam_id
         WHERE ex.class_id = ? AND ex.session_id = ? AND (ex.group_id IS NULL OR ex.group_id = 0 OR ex.group_id = ?)
         GROUP BY ex.exam_id ORDER BY MIN(es.exam_date) IS NULL, MIN(es.exam_date) DESC",
        [$enrollment['class_id'], $enrollment['session_id'], (int)$enrollment['group_id']]
    )->fetchAll();
}

/** Sends a student back to the page with a message instead of a blank PDF tab. */
function student_document_error(string $message, string $page): never {
    flash_set('danger', $message);
    redirect(BASE_URL . '/student/' . $page);
}
