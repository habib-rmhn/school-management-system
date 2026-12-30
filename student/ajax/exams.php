<?php
/**
 * EMS Student — Exams AJAX Handler (results, admit cards, exam rooms)
 * ─────────────────────────────────────────────────────────────────
 * Every action takes enrollment_id, which must belong to this login.
 *   results      – published exams with all marks (drafts never leave the server)
 *   admit_cards  – exams with the reason when a card can't be downloaded
 *   rooms        – date, time and room of every subject (no seat numbers)
 */
require_once __DIR__ . '/../../includes/student-session.php';
require_once __DIR__ . '/../../includes/student-exams.php';

header('Content-Type: application/json; charset=utf-8');

function ok(array $data = []): never {
    echo json_encode(array_merge(['ok' => true, 'csrf' => csrf_token()], $data), JSON_UNESCAPED_UNICODE); exit;
}
function fail(string $msg): never {
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => csrf_token()], JSON_UNESCAPED_UNICODE); exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method not allowed.');
if (!csrf_verify()) fail('Your page is too old. Please refresh the page.');

$action = $_POST['action'] ?? '';
$st = null;
foreach (student_enrollments($_SESSION['ems_uid']) as $e) {
    if ((int)$e['enrollment_id'] === (int)($_POST['enrollment_id'] ?? 0)) $st = $e;
}
if (!$st) fail('This class was not found on your account.');

$num  = fn($v) => $v === null ? null : (float)$v;
$date = fn(?string $d, string $f = 'd M Y') => $d ? date($f, strtotime($d)) : null;
$today = date('Y-m-d');

try {
    $list = student_exam_list($st);

    if ($action === 'results') {
        $out = [];
        foreach ($list as $row) {
            if ($row['status'] !== 'published') continue;
            $r = exam_student_result(exam_load((int)$row['exam_id']), $st);
            $sum = $r['summary'];
            $out[] = [
                'exam_id'   => (int)$row['exam_id'],
                'name'      => $row['exam_name'],
                'published' => $date($row['published_at']),
                'order'     => (string)$row['published_at'],
                'result'    => $sum ? [
                    'gpa'      => (float)$sum['gpa'],
                    'grade'    => exam_gpa_letter((float)$sum['gpa'], $sum['overall_status']),
                    'passed'   => $sum['overall_status'] === 'pass',
                    'total'    => (float)$sum['total_marks'],
                    'position' => (int)$sum['position'],
                    'of'       => $r['of'],
                ] : null,
                'subjects'  => array_map(fn($s) => [
                    'name'   => $s['subject_name'],
                    'fourth' => $s['is_fourth'],
                    'full'   => exam_subject_full($s),
                    'mcq'    => $s['has_mcq'] ? $num($s['marks']['mcq_marks_converted'] ?? null) : false,
                    'cq'     => $s['has_cq']  ? $num($s['marks']['cq_marks_converted'] ?? null) : false,
                    'total'  => $num($s['marks']['total_marks'] ?? null),
                    'passed' => $s['marks'] ? $s['marks']['subject_status'] === 'pass' : null,
                    'grade'  => $s['marks'] ? ($s['marks']['subject_status'] === 'fail' ? 'F' : $s['marks']['grade']) : null,
                    'point'  => $s['marks'] ? ($s['marks']['subject_status'] === 'fail' ? 0 : (float)$s['marks']['grade_point']) : null,
                ], $r['subjects']),
            ];
        }
        usort($out, fn($a, $b) => $b['order'] <=> $a['order']);
        ok(['exams' => $out]);
    }

    if ($action === 'admit_cards') {
        $fees = student_fees((int)$st['enrollment_id']);
        $out = [];
        foreach (array_reverse($list) as $row) {
            if (!(int)$row['subject_count']) continue;
            $exam     = exam_load((int)$row['exam_id']);
            $finished = $row['status'] === 'published' || ($row['last_date'] && $row['last_date'] < $today);
            $excluded = student_is_excluded((int)$row['exam_id'], (int)$st['enrollment_id']);
            $rooms    = array_column(exam_student_subjects($exam, $st), 'room_number');
            $out[] = [
                'exam_id'  => (int)$row['exam_id'],
                'name'     => $row['exam_name'],
                'first'    => $date($row['first_date']),
                'last'     => $date($row['last_date']),
                'subjects' => count($rooms),
                'rooms'    => count(array_filter($rooms)) === count($rooms),
                'state'    => $finished ? 'finished' : ($excluded ? 'excluded' : ($fees['clear'] ? 'ready' : 'fees')),
            ];
        }
        ok(['exams' => $out, 'balance' => $fees['clear'] ? 0 : $fees['balance']]);
    }

    if ($action === 'rooms') {
        $out = [];
        foreach (array_reverse($list) as $row) {
            if (!(int)$row['subject_count']) continue;
            $subjects = exam_student_subjects(exam_load((int)$row['exam_id']), $st);
            usort($subjects, fn($a, $b) => [$a['exam_date'] ?: '9999', $a['start_time']] <=> [$b['exam_date'] ?: '9999', $b['start_time']]);
            $time = fn($s) => $s['start_time'] ? date('g:i A', strtotime($s['start_time']))
                . ($s['duration_min'] ? ' - ' . date('g:i A', strtotime($s['start_time']) + (int)$s['duration_min'] * 60) : '') : null;
            $out[] = [
                'name'     => $row['exam_name'],
                'finished' => $row['status'] === 'published' || ($row['last_date'] && $row['last_date'] < $today),
                'excluded' => student_is_excluded((int)$row['exam_id'], (int)$st['enrollment_id']),
                'subjects' => array_map(fn($s) => [
                    'name'  => $s['subject_name'],
                    'day'   => $date($s['exam_date'], 'd'),
                    'month' => $date($s['exam_date'], 'M'),
                    'week'  => $date($s['exam_date'], 'l'),
                    'when'  => !$s['exam_date'] ? '' : match ((int)round((strtotime($s['exam_date']) - strtotime($today)) / 86400)) {
                        0 => 'Today', 1 => 'Tomorrow', default => $s['exam_date'] < $today ? 'done' : '' },
                    'time'  => $time($s),
                    'room'  => $s['room_number'],
                    'place' => $s['room_note'],
                ], $subjects),
            ];
        }
        ok(['exams' => $out]);
    }
} catch (Throwable $e) {
    error_log("EMS student exams $action: " . $e->getMessage());
    fail('Could not load this page. Please try again.');
}
fail('Unknown action.');
