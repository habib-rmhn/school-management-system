<?php
/** EMS Student — own admit card: /student/pdf/admit-card?enrollment_id=1&exam_id=2 */
require_once __DIR__ . '/../../includes/student-session.php';
require_once __DIR__ . '/../../includes/student-exams.php';
require_once __DIR__ . '/../../includes/pdf/exam-documents.php';

$st   = doc_student((int)($_GET['enrollment_id'] ?? 0));
$exam = exam_load((int)($_GET['exam_id'] ?? 0));
$why  = student_admit_card_block($st, $exam, $_SESSION['ems_uid']);
if ($why !== '') student_document_error($why, 'admit-card');

$pdf = new SchoolPdf('P', 'Admit Card - ' . $st['full_name']);
doc_admit_card($pdf, $exam, $st);
$pdf->send('Admit_Card_' . $st['student_id'] . '_' . $exam['exam_name']);
