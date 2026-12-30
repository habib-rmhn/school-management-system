<?php
/**
 * EMS Admin — Students List PDF
 * ─────────────────────────────────────────────────────────────────
 * Generates an official student list PDF using TCPDF.
 * Portrait A4. Columns: Serial, Student ID, Full Name, Class, Phone.
 * Uses the shared school template (letterhead on the first page only).
 *
 * URL examples:
 *   /admin/pdf/students
 *   /admin/pdf/students?session_id=1&class_id=2
 */

require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/pdf/school-pdf.php';

// ── Filters from GET ──────────────────────────────────────────────
$sessionId = (int)($_GET['session_id'] ?? 0);
$classId   = (int)($_GET['class_id']   ?? 0);
$groupId   = (int)($_GET['group_id']   ?? 0);
$status    = isset($_GET['status']) && $_GET['status'] !== '' ? (int)$_GET['status'] : null;
$search    = trim($_GET['search'] ?? '');

// ── Build query ───────────────────────────────────────────────────
$where  = ['1=1'];
$params = [];

if ($sessionId > 0) { $where[] = 'e.session_id = ?'; $params[] = $sessionId; }
if ($classId   > 0) { $where[] = 'e.class_id   = ?'; $params[] = $classId; }
if ($groupId   > 0) { $where[] = 'e.group_id   = ?'; $params[] = $groupId; }
if ($status !== null){ $where[] = 'su.is_active = ?'; $params[] = $status; }
if ($search !== '') {
    $where[]  = '(s.full_name LIKE ? OR s.student_id LIKE ? OR s.phone LIKE ?)';
    $like     = '%' . $search . '%';
    $params   = array_merge($params, [$like, $like, $like]);
}

try {
    $students = dbQuery(
        "SELECT s.student_id, s.full_name, s.phone,
                su.is_active,
                e.roll_number,
                c.label AS class_label, c.class_num,
                g.group_name,
                sess.session_year, sess.label AS session_label
         FROM students s
         JOIN system_users su ON su.sys_uid = s.sys_uid
         LEFT JOIN enrollments e ON e.sys_uid    = s.sys_uid" .
         ($sessionId > 0 ? '' : " AND e.enrollment_id = (SELECT MAX(x.enrollment_id) FROM enrollments x WHERE x.sys_uid = s.sys_uid)") . "
         LEFT JOIN classes c     ON c.class_id   = e.class_id
         LEFT JOIN `groups` g      ON g.group_id   = e.group_id
         LEFT JOIN sessions sess ON sess.session_id = e.session_id
         WHERE " . implode(' AND ', $where) . "
         ORDER BY c.class_num ASC, g.group_name ASC, e.roll_number IS NULL, e.roll_number, s.full_name ASC",
        $params
    )->fetchAll();
} catch (Throwable $e) {
    error_log('EMS students-pdf: ' . $e->getMessage());
    die('Error generating PDF.');
}

// ── Filter label ──────────────────────────────────────────────────
function getFilterLabel(int $sessionId, int $classId, int $groupId, ?int $status, string $search): string {
    $parts = [];
    if ($sessionId > 0) {
        try { $r = dbQuery("SELECT label FROM sessions WHERE session_id=?", [$sessionId])->fetch(); if ($r) $parts[] = $r['label']; } catch (Throwable $e) {}
    } else { $parts[] = 'All Sessions'; }
    if ($classId > 0) {
        try { $r = dbQuery("SELECT label FROM classes WHERE class_id=?", [$classId])->fetch(); if ($r) $parts[] = $r['label']; } catch (Throwable $e) {}
    } else { $parts[] = 'All Classes'; }
    if ($groupId > 0) {
        try { $r = dbQuery("SELECT group_name FROM `groups` WHERE group_id=?", [$groupId])->fetch(); if ($r) $parts[] = $r['group_name'] . ' Group'; } catch (Throwable $e) {}
    }
    if ($search !== '') $parts[] = 'Search: "' . $search . '"';
    return implode(' | ', $parts);
}

$filterLabel = getFilterLabel($sessionId, $classId, $groupId, $status, $search);
$totalCount  = count($students);

// ── Decide whether to show Group column ──────────────────────────
// Show if: no class filter (all classes) → always show group.
// If a specific class is filtered, show only if that class has groups.
if ($classId === 0) {
    $showGroup = true;
} else {
    $filteredClassNum = !empty($students) ? (int)($students[0]['class_num'] ?? 0) : 0;
    $showGroup = $students && $filteredClassNum >= group_from_class();
}

// ── Document ──────────────────────────────────────────────────────
$pdf = new SchoolPdf('P', 'Student List');
$pdf->startDocument('STUDENT LIST', $filterLabel . ' | Total: ' . $totalCount);

$heads  = ['#', 'Full Name', 'Roll', 'Student ID', 'Class', 'Group', 'Phone'];
$cols   = [10, 0, 14, 24, 24, 24, 30];
$aligns = ['C', 'L', 'C', 'C', 'C', 'C', 'C'];
if (!$showGroup) foreach ([&$heads, &$cols, &$aligns] as &$list) array_splice($list, 5, 1);
unset($list);
$pdf->tableHeader($cols, $heads, $aligns);

foreach ($students as $i => $s) {
    $row = [$i + 1, $s['full_name'], $s['roll_number'] ?: '-', $s['student_id'], $s['class_label'] ?: '-', $s['group_name'] ?: '-', $s['phone'] ?: '-'];
    if (!$showGroup) array_splice($row, 5, 1);
    $pdf->tableRow($row);
}
$active = count(array_filter($students, fn($s) => (int)$s['is_active'] === 1));
$pdf->tableNote($students ? "Total: $totalCount   |   Active: $active   |   Inactive: " . ($totalCount - $active) : 'No students found.', $students ? 'R' : 'C');
$pdf->signatures(['Signature & Date']);
$pdf->send('Student_List_' . date('d-m-Y'));
