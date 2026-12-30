<?php
/** EMS Student — Admit Card: download the admit card PDF, once fees are paid */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'Admit Card';
$activeNav = 'admit-card';
$examIcon  = 'fa-id-card';
$examHint  = 'Download your admit card, print it and bring it to every exam.';

require_once __DIR__ . '/includes/student-sidebar.php';
require __DIR__ . '/includes/exam-page.php';
require_once __DIR__ . '/includes/student-footer.php';
