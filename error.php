<?php
/**
 * EMS — Friendly error page (403 / 404), set as ErrorDocument in .htaccess.
 */
require_once __DIR__ . '/includes/db.php';
require_once __DIR__ . '/includes/functions.php';

$code = (int)($_SERVER['REDIRECT_STATUS'] ?? 404);
if (!in_array($code, [403, 404], true)) $code = 404;
http_response_code($code);
$title = $code === 403 ? 'You cannot open this page' : 'Page not found';
$text  = $code === 403 ? 'This part of the website is private.' : 'The address may be wrong, or the page was moved.';
?>
<!DOCTYPE html>
<html lang="en"<?= theme_attr() ?>>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?= h($title) ?></title>
  <?= theme_head() ?>
  <link rel="stylesheet" href="<?= asset('assets/css/error.css') ?>">
</head>
<body>
  <main class="err-box">
    <img src="<?= h(EMS_LOGO) ?>" alt="" class="err-logo">
    <h1><?= h($title) ?></h1>
    <p><?= h($text) ?></p>
    <a class="err-btn" href="<?= BASE_URL ?>/">Go to home page</a>
  </main>
</body>
</html>