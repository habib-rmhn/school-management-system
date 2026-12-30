<?php
/**
 * EMS — Admit card and marksheet PDFs
 * Used by the student portal (own document) and by admin (one student or
 * the whole class in one file), so both print exactly the same paper.
 */
require_once __DIR__ . '/school-pdf.php';
require_once __DIR__ . '/../exam-rules.php';

/** A student's enrollment with everything the two documents need. */
function doc_student(int $enrollmentId): ?array {
    return dbQuery(
        "SELECT e.*, s.full_name, s.student_id, s.gender, s.photo_path, s.father_name, s.mother_name, s.date_of_birth,
                c.label AS class_label, sess.session_year, g.group_name
         FROM enrollments e
         JOIN students s ON s.sys_uid = e.sys_uid
         JOIN classes c ON c.class_id = e.class_id
         JOIN sessions sess ON sess.session_id = e.session_id
         LEFT JOIN `groups` g ON g.group_id = e.group_id
         WHERE e.enrollment_id = ?", [$enrollmentId]
    )->fetch() ?: null;
}

/** Student details on the left, photo on the right. */
function doc_student_block(SchoolPdf $pdf, array $st): void {
    $y = $pdf->GetY() + 1;
    $w = $pdf->usableWidth() - 32;
    $pdf->SetY($y);
    $pdf->infoGrid(["Student's Name" => $st['full_name']], $w, 1, 34);
    $pdf->infoGrid(["Father's Name" => $st['father_name'], "Mother's Name" => $st['mother_name']], $w, 1, 34);
    $pdf->infoGrid(['Student ID' => $st['student_id'], 'Roll' => $st['roll_number'],
                    'Class' => $st['class_label'] . ($st['group_name'] ? ' (' . $st['group_name'] . ')' : ''),
                    'Session' => $st['session_year']], $w, 2, 34);
    $x = SchoolPdf::SIDE + $w + 3;
    $pdf->Image(pdf_student_photo($st), $x, $y, 29, 35, '', '', '', true, 200, '', false, false, 0, 'CM');
    $pdf->SetLineStyle(['width' => 0.25, 'color' => SchoolPdf::LINE]);
    $pdf->Rect($x, $y, 29, 35);
    $pdf->SetY($y + 39);
}

function doc_admit_card(SchoolPdf $pdf, array $exam, array $st): void {
    $pdf->startDocument('ADMIT CARD', pdf_exam_name($exam));
    doc_student_block($pdf, $st);

    $pdf->tableHeader([10, 0, 30, 24, 40, 24], ['#', 'Subject', 'Date', 'Day', 'Time', 'Room'], ['C', 'L', 'C', 'C', 'C', 'C']);
    $subjects = exam_student_subjects($exam, $st);
    usort($subjects, fn($a, $b) => [$a['exam_date'] ?: '9999', $a['start_time']] <=> [$b['exam_date'] ?: '9999', $b['start_time']]);
    foreach ($subjects as $i => $s) {
        $pdf->tableRow([$i + 1, $s['subject_name'] . ($s['is_fourth'] ? ' (4th subject)' : ''),
            pdf_date($s['exam_date']), $s['exam_date'] ? date('l', strtotime($s['exam_date'])) : '-',
            pdf_time($s['start_time'], $s['duration_min']), $s['room_number'] ?: '-'], 7);
    }
    $pdf->Ln(4);
    $pdf->need(62);
    $pdf->SetFont('times', 'B', 10.5);
    $pdf->Cell(0, 6, 'Instructions', 0, 1);
    $pdf->SetFont('times', '', 10);
    foreach (['Bring this admit card to every exam.',
              'Be in your exam room at least 15 minutes before the exam starts.',
              'Mobile phones, books and notes are not allowed in the exam room.',
              'Follow the instructions of the teacher in the room.'] as $i => $line) {
        $pdf->Cell(0, 5.5, ($i + 1) . '. ' . $line, 0, 1);
    }
    $pdf->signatures(['Class Teacher', 'Head Teacher']);
}

function doc_marksheet(SchoolPdf $pdf, array $exam, array $st): void {
    $pdf->startDocument('ACADEMIC MARKSHEET', pdf_exam_name($exam), SchoolPdf::gradingPanel());
    doc_student_block($pdf, $st);

    ['subjects' => $subjects, 'summary' => $sum, 'of' => $of] = exam_student_result($exam, $st);
    $num = fn($v) => $v === null ? '-' : rtrim(rtrim(number_format((float)$v, 2, '.', ''), '0'), '.');

    $pdf->tableHeader([10, 0, 18, 18, 18, 18, 18, 18], ['#', 'Subject', 'Full', 'MCQ', 'CQ', 'Total', 'Grade', 'Point'],
        ['C', 'L', 'C', 'C', 'C', 'C', 'C', 'C']);
    foreach ($subjects as $i => $s) {
        $m = $s['marks'];
        $fail = $m && $m['subject_status'] === 'fail';
        $pdf->tableRow([$i + 1, $s['subject_name'] . ($s['is_fourth'] ? ' (4th subject)' : ''), $num(exam_subject_full($s)),
            $num($m['mcq_marks_converted'] ?? null), $num($m['cq_marks_converted'] ?? null), $num($m['total_marks'] ?? null),
            $m ? ($fail ? 'F' : $m['grade']) : '-', $m ? number_format($fail ? 0 : (float)$m['grade_point'], 2) : '-']);
    }

    $pdf->Ln(4);
    $pdf->need(50);
    if ($sum) {
        $pdf->infoGrid([
            'Total Marks' => $num($sum['total_marks']),
            'GPA'         => number_format((float)$sum['gpa'], 2),
            'Grade'       => exam_gpa_letter((float)$sum['gpa'], $sum['overall_status']),
            'Result'      => $sum['overall_status'] === 'pass' ? 'PASSED' : 'NOT PASSED',
            'Position'    => $sum['position'] ? $sum['position'] . ' of ' . $of : '-',
            'Published'   => pdf_date($exam['published_at']),
        ], $pdf->usableWidth(), 3, 26);
    } else {
        $pdf->tableNote('Result has not been calculated for this student.');
    }
    if (array_filter($subjects, fn($s) => $s['is_fourth'])) {
        $pdf->Ln(1);
        $pdf->SetFont('times', 'I', 9);
        $pdf->Cell(0, 5, 'Only the 4th-subject grade point above 2.00 is added to the GPA as a bonus.', 0, 1);
    }
    $pdf->signatures(['Guardian', 'Class Teacher', 'Head Teacher']);
}
