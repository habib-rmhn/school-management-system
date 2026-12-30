<?php
/** EMS Student — My Results: exam cards, and the marks of one exam at #exam-ID */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'My Results';
$activeNav = 'results';
$examIcon  = 'fa-chart-simple';
$examHint  = 'Touch an exam to see your marks.';

require_once __DIR__ . '/includes/student-sidebar.php';
require __DIR__ . '/includes/exam-page.php';
require_once __DIR__ . '/includes/student-footer.php';
