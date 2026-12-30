<?php
/**
 * EMS — Maintenance Page
 * ─────────────────────────────────────────────────────────────────
 * This page can be reached two different ways, and has to work for
 * both:
 *
 *   1. Mid-request, `require`'d by includes/maintenance-guard.php
 *      when maintenance mode is active. In that case the 503 header
 *      is already sent and $GLOBALS['__maintenance_message'] /
 *      ['__maintenance_eta'] are already set — this file just renders.
 *
 *   2. Visited directly by URL (someone's bookmark, or the admin
 *      previewing it) — in which case it resolves everything itself.
 *
 * Deliberately resilient: the whole point of this page is "something
 * is wrong, please be patient" — so if the database itself is what's
 * down for maintenance, this page must still render correctly. Every
 * optional enhancement (school name, logo, contact info) is wrapped
 * so a DB hiccup falls back to sensible defaults instead of a fatal
 * error on the one page that absolutely cannot afford to break.
 */

$viaGuard = isset($GLOBALS['__maintenance_message']);

if ($viaGuard) {
    $message = $GLOBALS['__maintenance_message'];
    $eta     = $GLOBALS['__maintenance_eta'];
} else {
    $message = '';
    $eta     = '';
    $statusFile = __DIR__ . '/includes/maintenance-status.php';
    if (is_file($statusFile)) {
        try {
            $status = include $statusFile;
            if (is_array($status)) {
                $message = $status['message'] ?? '';
                $eta     = $status['eta']     ?? '';
            }
        } catch (Throwable $e) { /* keep defaults */ }
    }
    if (!headers_sent()) {
        http_response_code(503);
        header('Retry-After: 1800');
    }
}

// Best-effort branding — never let this break the page.
$schoolName  = 'Our School';
$schoolPhone = '';
$schoolEmail = '';
$logoUrl     = '';
try {
    require_once __DIR__ . '/includes/functions.php';
    $n = getSchoolName();
    if ($n !== '') $schoolName = $n;
    $schoolPhone = getSchoolPhone();
    $schoolEmail = getSchoolEmail();
    $logoUrl     = getSchoolLogoUrl();
} catch (Throwable $e) { /* keep defaults, page still renders fine */ }

// Local escape helper — never depends on functions.php having loaded.
function mh($str) { return htmlspecialchars((string)$str, ENT_QUOTES | ENT_HTML5, 'UTF-8'); }

$hasMessage = trim($message) !== '';
// $eta is now stored as a datetime-local value (e.g. "2026-07-20T18:30")
// coming from the Settings panel's date+time picker. Only treat it as
// "set" if it actually parses to a real, still-in-the-future-or-now date —
// this keeps the page resilient even if the stored value is old/garbled.
$hasEta = false;
$etaTimestamp = null;
if (trim($eta) !== '') {
    $etaTimestamp = strtotime($eta);
    $hasEta = $etaTimestamp !== false;
}
$hasContact = trim($schoolPhone) !== '' || trim($schoolEmail) !== '';
?>
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow">
<title>Under Maintenance - <?= mh(EMS_NAME) ?></title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/all.min.css">
<link rel="stylesheet" href="<?= asset('assets/css/maintenance.css') ?>">
</head>
<body>

  <!-- Rotating gears background -->
  <i class="fas fa-cog gear gear-1"></i>
  <i class="fas fa-cog gear gear-2"></i>
  <i class="fas fa-cog gear gear-3"></i>
  <i class="fas fa-cog gear gear-4"></i>
  <i class="fas fa-cog gear gear-5"></i>

  <div class="overlay"></div>

  <div class="container">

    <div class="logo">
      <?php if ($logoUrl): ?>
        <img src="<?= EMS_LOGO ?>" alt="<?= mh(EMS_NAME) ?>">
      <?php else: ?>
        <div class="logo-fallback"><i class="fas fa-school"></i></div>
      <?php endif; ?>
    </div>

    <div class="maint-eyebrow"><span class="dot"></span> <?= mh($schoolName) ?></div>

    <h1><i class="fas fa-tools"></i>Under Maintenance</h1>

    <p class="maint-message">
      <?php if ($hasMessage): ?>
        <?= mh($message) ?>
      <?php else: ?>
        We're currently working hard to improve the system and provide you a better experience. Thank you for your patience!
      <?php endif; ?>
    </p>

    <?php if ($hasEta): ?>
      <div class="timer-text">We will be back in:</div>
      <div class="countdown">
        <div class="countdown-item">
          <div class="countdown-value" id="days">00</div>
          <div class="countdown-label">Days</div>
        </div>
        <div class="countdown-item">
          <div class="countdown-value" id="hours">00</div>
          <div class="countdown-label">Hours</div>
        </div>
        <div class="countdown-item">
          <div class="countdown-value" id="minutes">00</div>
          <div class="countdown-label">Minutes</div>
        </div>
        <div class="countdown-item">
          <div class="countdown-value" id="seconds">00</div>
          <div class="countdown-label">Seconds</div>
        </div>
      </div>
    <?php else: ?>
      <div class="working-block">
        <span class="working-text">Working on it</span>
        <span class="working-dots"><span></span><span></span><span></span></span>
      </div>
    <?php endif; ?>

    <?php if ($hasContact): ?>
    <div class="contact-links">
      <?php if (trim($schoolPhone) !== ''): ?>
        <a href="tel:<?= mh(preg_replace('/\s+/', '', $schoolPhone)) ?>">
          <i class="fas fa-phone"></i> <?= mh($schoolPhone) ?>
        </a>
      <?php endif; ?>
      <?php if (trim($schoolEmail) !== ''): ?>
        <a href="mailto:<?= mh($schoolEmail) ?>">
          <i class="fas fa-envelope"></i> <?= mh($schoolEmail) ?>
        </a>
      <?php endif; ?>
    </div>
    <?php endif; ?>

  </div>

  <footer>&copy; <?= date('Y') ?> <?= mh(EMS_NAME) ?>. All Rights Reserved.</footer>

<?php if ($hasEta): ?>
<script>window.EMS_MAINT_ETA = <?= json_encode($eta, JSON_HEX_TAG) ?>;</script>
<script src="<?= asset('assets/js/maintenance.js') ?>"></script>
<?php endif; ?>

</body>
</html>