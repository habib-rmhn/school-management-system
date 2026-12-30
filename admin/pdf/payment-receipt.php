<?php
/**
 * EMS Admin — receipt for one payment:  /admin/pdf/payment-receipt?record_id=12
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/pdf/school-pdf.php';

$r = dbQuery(
    "SELECT pr.*, pd.fee_type, pd.amount_due, s.full_name, s.student_id, e.roll_number,
            c.label AS class_label, g.group_name, sess.session_year, su.username
     FROM payment_records pr
     JOIN payment_dues pd ON pd.due_id = pr.due_id
     JOIN enrollments e ON e.enrollment_id = pd.enrollment_id
     JOIN students s ON s.sys_uid = e.sys_uid
     JOIN classes c ON c.class_id = e.class_id
     JOIN sessions sess ON sess.session_id = e.session_id
     LEFT JOIN `groups` g ON g.group_id = e.group_id
     LEFT JOIN system_users su ON su.sys_uid = pr.received_by
     WHERE pr.record_id = ?", [(int)($_GET['record_id'] ?? 0)]
)->fetch();
if (!$r) { http_response_code(404); die('This payment was not found.'); }
$paid = (float)dbQuery("SELECT SUM(amount_paid) FROM payment_records WHERE due_id = ?", [$r['due_id']])->fetchColumn();

$pdf = new SchoolPdf('P', 'Payment receipt');
$pdf->startDocument('PAYMENT RECEIPT', 'Receipt No. ' . $r['record_id'] . '   |   Date: ' . pdf_date($r['paid_at']));
$pdf->Ln(1);
$pdf->infoGrid([
    'Student' => $r['full_name'], 'Student ID' => $r['student_id'],
    'Class'   => $r['class_label'] . ($r['group_name'] ? ' (' . $r['group_name'] . ')' : ''),
    'Roll'    => $r['roll_number'], 'Session' => $r['session_year'], 'Received by' => $r['username'],
], $pdf->usableWidth());
$pdf->Ln(4);
$pdf->tableHeader([0, 45, 45], ['Fee', 'Fee Amount (Tk)', 'Received Now (Tk)'], ['L', 'R', 'R'], 11);
$pdf->tableRow([$r['fee_type'], number_format((float)$r['amount_due'], 2), number_format((float)$r['amount_paid'], 2)], 9);
$pdf->tableNote('Left to pay on this fee: Tk ' . number_format(max(0, (float)$r['amount_due'] - $paid), 2), 'R');
if ($r['note']) { $pdf->Ln(3); $pdf->SetFont('times', '', 10); $pdf->MultiCell(0, 6, 'Note: ' . $r['note'], 0, 'L'); }
$pdf->Ln(22);
$y = $pdf->GetY(); $x = SchoolPdf::SIDE + $pdf->usableWidth() - 55;
$pdf->Line($x, $y, $x + 55, $y);
$pdf->SetXY($x, $y + 1); $pdf->SetFont('times', '', 10); $pdf->Cell(55, 5, 'Received by (signature)', 0, 0, 'C');
$pdf->send('Receipt_' . $r['record_id'] . '_' . $r['student_id'], 'I');
