<?php
/**
 * EMS Admin — admit cards / marksheets for one student or the whole class
 *   /admin/pdf/exam-documents?type=admit-card&exam_id=12
 *   /admin/pdf/exam-documents?type=marksheet&exam_id=12&enrollment_id=34
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/pdf/exam-documents.php';

$type = ($_GET['type'] ?? '') === 'marksheet' ? 'marksheet' : 'admit-card';
$exam = exam_load((int)($_GET['exam_id'] ?? 0));
if (!$exam) { http_response_code(404); die('Exam not found.'); }

$only = (int)($_GET['enrollment_id'] ?? 0);
$list = array_values(array_filter(exam_students($exam), fn($s) =>
    exam_is_home($exam, $s) && !(int)$s['is_excluded'] && (!$only || (int)$s['enrollment_id'] === $only)));
if (!$list) { http_response_code(404); die('No students found for this exam.'); }

set_time_limit(180);
$name = $type === 'marksheet' ? 'Marksheets' : 'Admit_Cards';
$pdf  = new SchoolPdf('P', $name . ' - ' . $exam['exam_name']);
foreach ($list as $s) {
    $st = doc_student((int)$s['enrollment_id']);
    $type === 'marksheet' ? doc_marksheet($pdf, $exam, $st) : doc_admit_card($pdf, $exam, $st);
}
$pdf->send($name . '_' . $exam['class_label'] . '_' . $exam['exam_name'] . ($only ? '_' . $list[0]['student_id'] : ''));
