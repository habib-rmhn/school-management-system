<?php
/**
 * EMS Admin — Individual Student Profile PDF
 * ─────────────────────────────────────────────────────────────────
 * Generates a full official profile document for a single student.
 * Includes: photo (if exists), all personal info, enrollment history.
 * Uses the shared school template (letterhead on the first page only).
 *
 * URL: /admin/pdf/student-profile?uid=XXXXXXXXXX
 */

require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/pdf/school-pdf.php';

$uid = trim($_GET['uid'] ?? '');
if (empty($uid)) {
    http_response_code(400);
    die('Student UID is required.');
}

// ── Fetch student ─────────────────────────────────────────────────
try {
    $student = dbQuery(
        "SELECT s.*, su.is_active, su.username, su.last_login, su.created_at AS account_created
         FROM students s
         JOIN system_users su ON su.sys_uid = s.sys_uid
         WHERE s.sys_uid = ? AND su.role = 'student'",
        [$uid]
    )->fetch();
} catch (Throwable $e) {
    error_log('EMS student-profile-pdf: ' . $e->getMessage());
    die('Error fetching student data.');
}

if (!$student) {
    http_response_code(404);
    die('Student not found.');
}

// ── Fetch enrollment history ──────────────────────────────────────
try {
    $enrollments = dbQuery(
        "SELECT e.*, c.class_num, c.label AS class_label,
                g.group_name,
                sess.session_year, sess.label AS session_label,
                sess.is_current,
                e.roll_number, e.scholarship_pct, e.admitted_at, e.status
         FROM enrollments e
         JOIN classes c  ON c.class_id   = e.class_id
         JOIN sessions sess ON sess.session_id = e.session_id
         LEFT JOIN `groups` g ON g.group_id   = e.group_id
         WHERE e.sys_uid = ?
         ORDER BY sess.session_year DESC",
        [$uid]
    )->fetchAll();
} catch (Throwable $e) {
    $enrollments = [];
}

// ── Document ──────────────────────────────────────────────────────
$pdf = new SchoolPdf('P', 'Student Profile - ' . $student['full_name']);
$pdf->startDocument('STUDENT PROFILE', 'Student ID: ' . $student['student_id']);

$heading = function (string $text) use ($pdf) { $pdf->Ln(5); $pdf->need(24); $pdf->tableNote($text); };

$y = $pdf->GetY() + 1;
$w = $pdf->usableWidth() - 38;
$pdf->SetY($y);
$pdf->infoGrid([
    'Full Name'     => $student['full_name'],
    "Father's Name" => $student['father_name'],
    "Mother's Name" => $student['mother_name'],
    'Gender'        => ucfirst((string)$student['gender']),
    'Date of Birth' => pdf_date($student['date_of_birth']),
    'SSC Batch'     => $student['ssc_batch'] ?? '',
], $w, 1, 38);
$x = SchoolPdf::SIDE + $w + 4;
$pdf->Image(pdf_student_photo($student), $x, $y, 34, 42, '', '', '', true, 200, '', false, false, 0, 'CM');
$pdf->Rect($x, $y, 34, 42);
$pdf->SetY($y + 42);

$heading('CONTACT INFORMATION');
$pdf->infoGrid(['Phone' => $student['phone'], 'Second Phone' => $student['phone2']], $pdf->usableWidth(), 2, 30);
$pdf->infoGrid(['Email' => $student['email'], 'Address' => $student['address']], $pdf->usableWidth(), 1, 30);

$heading('ENROLLMENT HISTORY');
if ($enrollments) {
    $pdf->tableHeader([30, 0, 30, 26, 20, 28], ['Session', 'Class', 'Group', 'Status', 'Roll', 'Scholarship'], ['C', 'L', 'C', 'C', 'C', 'C']);
    foreach ($enrollments as $e) {
        $pdf->tableRow([$e['session_year'], $e['class_label'] . ($e['is_current'] ? ' (current)' : ''), $e['group_name'] ?: '-', ucfirst($e['status']),
            $e['roll_number'] ?: '-', (float)$e['scholarship_pct'] > 0 ? (float)$e['scholarship_pct'] . '%' : '-'], 6.5, $e['is_current'] ? 'B' : '');
    }
} else {
    $pdf->SetFont('times', 'I', 10);
    $pdf->Cell(0, 8, 'No enrollment found.', 1, 1, 'C');
}
$pdf->signatures(['Signature & Date']);
$pdf->send('Student_' . $student['student_id']);
