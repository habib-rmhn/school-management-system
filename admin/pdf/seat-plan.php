<?php
/**
 * EMS Admin — Seat plan PDFs
 *   type=notice      one list for the notice board: class → room → rolls
 *   type=door        one sheet per room for its door, with seat numbers
 *   type=attendance  one sheet per room and class, with signature boxes
 * Also: exam_ids=1,2,3   date=YYYY-MM-DD (one day)   room_id=5 (one room)
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/pdf/school-pdf.php';
require_once __DIR__ . '/../../includes/seat-planner.php';

$type  = in_array($_GET['type'] ?? '', ['door', 'attendance'], true) ? $_GET['type'] : 'notice';
$date  = preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['date'] ?? '') ? $_GET['date'] : '';
$only  = (int)($_GET['room_id'] ?? 0);
$exams = seat_exams(explode(',', (string)($_GET['exam_ids'] ?? '')));
if (!$exams) { http_response_code(404); die('Exam not found.'); }

$plan  = seat_plan($exams, $date);
$rooms = array_values(array_filter($plan['rooms'], fn($r) => !$only || $r['room_id'] === $only));
if (!$rooms) { http_response_code(404); die('There is no seat plan yet.'); }

$first    = reset($exams);
$examText = $first['exam_name'] . ($date ? ' | ' . pdf_date($date, 'l, d M Y') : '');

if ($type === 'notice') {
    $pdf = new SchoolPdf('P', 'Seat plan');
    $pdf->startDocument('SEAT PLAN', $examText);
    $byClass = [];
    foreach ($rooms as $r) foreach ($r['groups'] as $g) $byClass[$g['title']][] = [$r['room_number'], $r['description'] ?: '-', $g['rolls'] ?: '-', $g['count']];
    ksort($byClass, SORT_NATURAL);
    foreach ($byClass as $title => $list) {
        $pdf->need(30);
        $pdf->Ln(3);
        $pdf->SetFont('times', 'B', 13);
        $pdf->Cell(0, 8, $title, 0, 1);
        $pdf->tableHeader([38, 52, 0, 24], ['Room', 'Place', 'Roll numbers', 'Students'], ['C', 'L', 'L', 'C'], 11);
        foreach ($list as $row) $pdf->tableRow($row, 8);
    }
    $pdf->signatures(['Exam Controller', 'Head Teacher']);
    $pdf->send('Seat_Plan_' . $first['exam_name']);
}

if ($type === 'door') {
    $pdf = new SchoolPdf('P', 'Door list');
    foreach ($rooms as $r) {
        $pdf->startDocument(mb_strtoupper($r['room_number']), $examText . ' | ' . count($r['students']) . ' students');
        $pdf->tableHeader([18, 18, 30, 0, 48], ['Seat', 'Roll', 'Student ID', 'Name', 'Class'], ['C', 'C', 'C', 'L', 'C'], 11);
        foreach ($r['students'] as $s) $pdf->tableRow([$s['seat'], $s['roll'] ?: '-', $s['student_id'], $s['name'], $s['title']], 7);
    }
    $pdf->send('Door_List_' . ($only ? $rooms[0]['room_number'] : $first['exam_name']));
}

// Attendance: who really sits which subject in which room, so boxes of other subjects are crossed out.
$pdf = new SchoolPdf('L', 'Attendance sheet');
$people = seat_people($exams);
foreach ($rooms as $r) {
    foreach ($exams as $examId => $exam) {
        $subjects = array_values(array_filter($exam['subjects'], fn($s) => !$date || $s['exam_date'] === $date));
        $rows = [];
        foreach ($r['students'] as $s) {
            $takes = [];
            foreach ($people[$s['enrollment_id']]['takes'] as $t) if ($t['exam_id'] === $examId) $takes[$t['exam_subject_id']] = true;
            $line = array_map(fn($sub) => isset($takes[(int)$sub['exam_subject_id']]) ? '' : 'X', $subjects);
            if (in_array('', $line, true)) $rows[] = array_merge([$s['seat'], $s['roll'] ?: '-', $s['name']], $line);
        }
        if (!$rows || !$subjects) continue;
        $pdf->startDocument('ATTENDANCE SHEET - ' . mb_strtoupper($r['room_number']), $examText . ' | ' . $exam['title']);
        $pdf->tableHeader(array_merge([12, 12, 50], array_fill(0, count($subjects), 0)),
            array_merge(['Seat', 'Roll', 'Name'], array_map(fn($s) => $s['subject_name'] . ($s['exam_date'] ? "\n" . date('d/m', strtotime($s['exam_date'])) : ''), $subjects)),
            array_merge(['C', 'C', 'L'], array_fill(0, count($subjects), 'C')), 8);
        foreach ($rows as $i => $row) {
            // The last rows stay with the signatures, so no page holds signatures only.
            if ($i === max(0, count($rows) - 3)) $pdf->keepTogether((count($rows) - $i) * 9 + 25);
            $pdf->tableRow($row, 9);
        }
        $pdf->signatures(['Teacher in the room', 'Exam Controller']);
    }
}
$pdf->send('Attendance_' . ($only ? $rooms[0]['room_number'] : $first['exam_name']));
