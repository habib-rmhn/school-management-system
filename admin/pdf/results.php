<?php
/**
 * EMS Admin — Result List PDF for the class and the notice board
 *   /admin/pdf/results?exam_id=12          one exam (one group in Class 9 and 10)
 *   /admin/pdf/results?exam_id=12&whole=1  every group of the class together, ranked as one class
 * Rank, name, ID, roll, total, GPA and grade, best student first.
 * Uses the shared school template (letterhead on the first page only).
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/pdf/school-pdf.php';
require_once __DIR__ . '/../../includes/exam-rules.php';

$exam = exam_load((int)($_GET['exam_id'] ?? 0));
if (!$exam) { http_response_code(404); die('Exam not found.'); }

$exams = [(int)$exam['exam_id'] => $exam['status']];
$whole = !empty($_GET['whole']) && $exam['group_id'];
if ($whole) {
    $exams = dbQuery("SELECT exam_id, status FROM exams WHERE exam_name = ? AND class_id = ? AND session_id = ?",
        [$exam['exam_name'], $exam['class_id'], $exam['session_id']])->fetchAll(PDO::FETCH_KEY_PAIR);
}
$notFinal = array_filter($exams, fn($s) => $s !== 'published');

$results = exam_rank_rows(dbQuery(
    "SELECT ers.total_marks, ers.gpa, ers.overall_status, st.full_name, st.student_id, en.roll_number, g.group_name
     FROM exam_results_summary ers
     JOIN enrollments en ON en.enrollment_id = ers.enrollment_id
     JOIN students st    ON st.sys_uid = en.sys_uid
     LEFT JOIN `groups` g  ON g.group_id = en.group_id
     WHERE ers.exam_id IN (" . implode(',', array_map('intval', array_keys($exams))) . ") ORDER BY en.roll_number, st.full_name"
)->fetchAll());

$group = $whole ? ' (All Groups)' : ($exam['group_name'] ? ' (' . $exam['group_name'] . ')' : '');
$pdf = new SchoolPdf('P', 'Result List - ' . $exam['exam_name']);
$pdf->startDocument('RESULT LIST',
    $exam['exam_name'] . ' | ' . $exam['class_label'] . $group . ' | Session ' . $exam['session_year']
        . ($notFinal ? ' | NOT FINAL' : ($exam['published_at'] ? ' | Published ' . pdf_date($exam['published_at']) : '')),
    SchoolPdf::gradingPanel());

$cols = [16, 14, 26, 0, 24, 18, 18]; $heads = ['Rank', 'Roll', 'Student ID', 'Name', 'Total Marks', 'GPA', 'Grade']; $aligns = ['C', 'C', 'C', 'L', 'C', 'C', 'C'];
if ($whole) { array_splice($cols, 4, 0, [24]); array_splice($heads, 4, 0, ['Group']); array_splice($aligns, 4, 0, ['C']); }
$pdf->tableHeader($cols, $heads, $aligns);
foreach ($results as $r) {
    $total = (float)$r['total_marks'];
    $row = [$r['position'], $r['roll_number'] ?: '-', $r['student_id'], $r['full_name'], fmod($total, 1) ? rtrim(number_format($total, 2, '.', ''), '0') : (string)(int)$total,
        number_format((float)$r['gpa'], 2), exam_gpa_letter((float)$r['gpa'], $r['overall_status'])];
    if ($whole) array_splice($row, 4, 0, [$r['group_name'] ?: '-']);
    $pdf->tableRow($row, 6.5, $r['position'] <= 3 && $r['overall_status'] === 'pass' ? 'B' : '');
}
$pass = count(array_filter($results, fn($r) => $r['overall_status'] === 'pass'));
$pdf->tableNote($results
    ? 'Students: ' . count($results) . "   |   Passed: $pass   |   Failed: " . (count($results) - $pass) . '   |   Pass rate: ' . round($pass / count($results) * 100) . '%'
    : 'No marks have been entered for this exam yet.');
$pdf->signatures(['Class Teacher', 'Head Teacher']);
$pdf->send('Result_List_' . $exam['class_label'] . '_' . ($whole ? 'All_Groups_' : ($exam['group_name'] ? $exam['group_name'] . '_' : '')) . $exam['exam_name'], 'I');
