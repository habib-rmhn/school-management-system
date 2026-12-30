<?php
/**
 * EMS — Saves the light/dark choice of the logged-in user (all portals).
 */

require_once __DIR__ . '/../includes/maintenance-guard.php';
require_once __DIR__ . '/../includes/functions.php';

header('Content-Type: application/json');

function answer(bool $ok, string $msg, int $code = 200): never {
    http_response_code($code);
    echo json_encode(['ok' => $ok, 'msg' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') answer(false, 'Wrong request.', 405);
if (empty($_SESSION['ems_logged_in']) || empty($_SESSION['ems_uid'])) answer(false, 'Please log in again.', 401);
if (!csrf_verify()) answer(false, 'Please refresh the page and try again.');

$theme = $_POST['theme'] ?? '';
if (!in_array($theme, ['light', 'dark'], true)) answer(false, 'Unknown theme.');

save_user_theme($theme);
answer(true, 'Saved.');
