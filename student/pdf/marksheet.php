<?php
/** EMS Student — own marksheet: /student/pdf/marksheet?enrollment_id=1&exam_id=2 */
require_once __DIR__ . '/../../includes/student-session.php';
require_once __DIR__ . '/../../includes/student-exams.php';
require_once __DIR__ . '/../../includes/pdf/exam-documents.php';

$st   = doc_student((int)($_GET['enrollment_id'] ?? 0));
$exam = exam_load((int)($_GET['exam_id'] ?? 0));
if (!student_owns_exam($st, $exam, $_SESSION['ems_uid']) || $exam['status'] !== 'published') {
    student_document_error('This result is not available.', 'results');
}

$pdf = new SchoolPdf('P', 'Marksheet - ' . $st['full_name']);
doc_marksheet($pdf, $exam, $st);
$pdf->send('Marksheet_' . $st['student_id'] . '_' . $exam['exam_name']);
