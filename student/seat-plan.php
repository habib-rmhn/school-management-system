<?php
/** EMS Student — Exam Room: which room to go to for each exam day */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'Exam Room';
$activeNav = 'seat-plan';
$examIcon  = 'fa-door-open';
$examHint  = 'See which room to go to on each exam day.';

require_once __DIR__ . '/includes/student-sidebar.php';
require __DIR__ . '/includes/exam-page.php';
require_once __DIR__ . '/includes/student-footer.php';
