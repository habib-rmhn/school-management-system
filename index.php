<?php
/**
 * EMS — Login Page
 * Root entry point. Handles login for all user types.
 */

require_once __DIR__ . '/includes/maintenance-guard.php';
require_once __DIR__ . '/includes/functions.php';

// Already logged in? Redirect to their dashboard
if (!empty($_SESSION['ems_logged_in']) && !empty($_SESSION['ems_role'])) {
    redirect_by_role($_SESSION['ems_role']);
}

$error   = '';
$success = '';
$ip      = get_client_ip();

// Detect AJAX request
$isAjax = !empty($_SERVER['HTTP_X_REQUESTED_WITH']) &&
          strtolower($_SERVER['HTTP_X_REQUESTED_WITH']) === 'xmlhttprequest';

// Helper: send JSON response and exit (AJAX only)
// Always includes a fresh CSRF token so JS can update the hidden field
// without needing a page reload — this is what prevents "Invalid request" on 2nd attempt
function json_response(bool $ok, string $message, string $redirect = '', int $lockout_secs = 0): void {
    header('Content-Type: application/json');
    echo json_encode([
        'ok'           => $ok,
        'message'      => $message,
        'redirect'     => $redirect,
        'lockout_secs' => $lockout_secs,
        'csrf_token'   => csrf_token(), // fresh token for the next attempt
    ]);
    exit;
}

// Read flash message (flash_set/flash_get live in functions.php)
$flash = flash_get();
if ($flash) {
    if ($flash['type'] === 'danger')  $error   = $flash['message'];
    if ($flash['type'] === 'success') $success = $flash['message'];
}

// ── POST: Process Login ───────────────────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST') {

    // 1. CSRF check
    if (!csrf_verify()) {
        csrf_rotate();
        if ($isAjax) json_response(false, 'Invalid request. Try again.');
        $error = 'Invalid request. Try again.';
        goto render;
    }

    // 2. Rate limit check — cookie-based, no IP, no DB
    if (!check_login_rate_limit()) {
        if ($isAjax) json_response(false, 'Too many attempts! Try later.', '', get_lockout_seconds_remaining());
        $error = 'Too many attempts! Try later.';
        goto render;
    }

    // 3. Input
    $identifier = trim($_POST['identifier'] ?? '');
    $password   = $_POST['password'] ?? '';
    $role_hint  = $_POST['role'] ?? '';

    if (empty($identifier) || empty($password)) {
        if ($isAjax) json_response(false, 'Enter your user ID and password.');
        $error = 'Enter your user ID and password.';
        goto render;
    }

    // 4. Validate role hint
    if (!in_array($role_hint, ['student', 'teacher', 'admin'], true)) {
        if ($isAjax) json_response(false, 'Please select a valid role.');
        $error = 'Please select a valid role.';
        goto render;
    }

    // 5. Look up user
    try {
        $stmt = dbQuery(
            "SELECT sys_uid, username, password_hash, role, is_active FROM system_users
             WHERE (username = ? OR sys_uid = ?) AND role = ?",
            [$identifier, $identifier, $role_hint]
        );
        $user = $stmt->fetch();

        // For students, also allow login via student_id
        if (!$user && $role_hint === 'student') {
            $stmt2 = dbQuery(
                "SELECT su.sys_uid, su.username, su.password_hash, su.role, su.is_active
                 FROM system_users su
                 JOIN students s ON s.sys_uid = su.sys_uid
                 WHERE s.student_id = ? AND su.role = 'student'",
                [$identifier]
            );
            $user = $stmt2->fetch();
        }

        // 6. Verify password (always run to prevent timing attacks)
        // Checked even for unknown users, so response time doesn't reveal which IDs exist.
        $noUserHash    = '$2y$12$C6UzMDM.H6dfI/f/IKcEeO7ZBpQK1Q1rQKx0C5q0E8dY9cZ1Y5o9K';
        $validPassword = password_verify($password, $user['password_hash'] ?? $noUserHash) && $user;

        // Server-side limit: clearing cookies does not get around this one.
        if ($user && login_is_blocked($user['sys_uid'])) {
            if ($isAjax) json_response(false, 'Too many wrong passwords for this account. Try again in 15 minutes.');
            $error = 'Too many wrong passwords for this account. Try again in 15 minutes.';
            goto render;
        }

        if (!$user || !$validPassword) {
            log_login($user['sys_uid'] ?? 'UNKNOWN_' . mb_substr($identifier, 0, 20), false, $ip);
            record_failed_attempt();   // increment cookie counter; locks on 5th fail
            csrf_rotate();
            if ($isAjax) json_response(false, 'Invalid user ID or password!', '', get_lockout_seconds_remaining());
            $error = 'Invalid user ID or password!';
            goto render;
        }

        // 7. Check active status
        if (!$user['is_active']) {
            log_login($user['sys_uid'], false, $ip);
            if ($isAjax) json_response(false, 'Account disabled! Contact school.');
            // Non-AJAX: flash + clean URL redirect (no ?err= in URL)
            flash_set('danger', 'Account disabled! Contact school.');
            redirect(BASE_URL . '/');
        }

        // 8. Role match (should always be true given query, but double-check)
        if ($user['role'] !== $role_hint) {
            log_login($user['sys_uid'], false, $ip);
            if ($isAjax) json_response(false, 'Invalid user ID or password!');
            $error = 'Invalid user ID or password!';
            goto render;
        }

        // ✅ Login successful
        log_login($user['sys_uid'], true, $ip);
        log_activity($user['sys_uid'], 'login', 'system_users', $user['sys_uid'], ['ip' => $ip]);

        // Rotate session to prevent fixation
        session_regenerate_id(true);
        csrf_renew();

        $_SESSION['ems_logged_in']    = true;
        $_SESSION['ems_uid']          = $user['sys_uid'];
        $_SESSION['ems_role']         = $user['role'];
        $_SESSION['ems_login_time']   = time();
        $_SESSION['ems_last_regen']   = time();
        $_SESSION['ems_login_ip']     = $ip;

        // Update last_login in DB
        dbQuery("UPDATE system_users SET last_login = NOW() WHERE sys_uid = ?", [$user['sys_uid']]);

        // Build dashboard URL
        $dashUrls = [
            'student' => BASE_URL . '/student/dashboard',
            'teacher' => BASE_URL . '/teacher/dashboard',
            'admin'   => BASE_URL . '/admin/dashboard',
        ];
        $dashUrl = $dashUrls[$user['role']] ?? BASE_URL . '/';

        clear_rate_limit_cookie();   // successful login — wipe the attempt counter
        if ($isAjax) json_response(true, 'Login successful.', $dashUrl);
        redirect($dashUrl);

    } catch (Throwable $e) {
        error_log('EMS Login Error: ' . $e->getMessage());
        if ($isAjax) json_response(false, 'An error occurred. Try again.');
        $error = 'An error occurred. Try again.';
    }
}

render:
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Login - <?= h(EMS_NAME) ?></title>
    <link rel="apple-touch-icon" sizes="180x180" href="<?= h(EMS_FAVICONS) ?>/apple-touch-icon.png"><link rel="icon" type="image/png" sizes="32x32" href="<?= h(EMS_FAVICONS) ?>/favicon-32x32.png"><link rel="icon" type="image/png" sizes="16x16" href="<?= h(EMS_FAVICONS) ?>/favicon-16x16.png"><link rel="manifest" href="<?= h(EMS_FAVICONS) ?>/site.webmanifest">
    <?= theme_head() ?>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">
    <link rel="stylesheet" href="<?= asset('assets/css/login.css') ?>">
</head>
<body>
<div class="page-wrap">
    <div class="login-card">

        <!-- Header -->
        <div class="card-header">
            <?= theme_button() ?>
            <div class="school-badge">
                <div class="badge-icon"><i class="fas fa-school"></i></div>
                <span><?= h(EMS_SCHOOL) ?></span>
            </div>
            <!-- <div class="header-title">Welcome Back</div> -->
            <div class="header-sub">Education Management System &mdash; Sign in to continue</div>
        </div>

        <!-- Role Tabs -->
        <div class="role-tabs" role="tablist" aria-label="Login role">
            <button type="button" class="role-tab active" data-role="student" role="tab" aria-selected="true">
                <i class="fas fa-user-graduate"></i><span>Student</span>
            </button>
            <button type="button" class="role-tab" data-role="teacher" role="tab" aria-selected="false">
                <i class="fas fa-chalkboard-teacher"></i><span>Teacher</span>
            </button>
            <button type="button" class="role-tab" data-role="admin" role="tab" aria-selected="false">
                <i class="fas fa-user-shield"></i><span>Admin</span>
            </button>
        </div>

        <!-- Body -->
        <div class="card-body">
            <?php
            // Seed initial alert from flash message (set by logout, session guards, etc.)
            $initAlertType = '';
            $initAlertMsg  = '';
            if ($error)   { $initAlertType = 'danger';  $initAlertMsg = $error; }
            if ($success) { $initAlertType = 'success'; $initAlertMsg = $success; }
            ?>
            <div id="alertBox"
                 role="alert"
                 class="alert<?= $initAlertMsg ? ' alert-' . h($initAlertType) : '' ?>"
                 style="display:<?= $initAlertMsg ? 'flex' : 'none' ?>">
                <?php if ($initAlertMsg): ?>
                    <?= $initAlertType === 'danger'
                        ? '<i class="fas fa-circle-exclamation"></i>'
                        : '<i class="fas fa-circle-check"></i>' ?>
                    <span><?= h($initAlertMsg) ?></span>
                <?php endif; ?>
            </div>

            <form method="POST" action="<?= BASE_URL ?>/" id="loginForm" novalidate>
                <?= csrf_field() ?>
                <input type="hidden" name="role" id="roleInput" value="student">

                <!-- Identifier -->
                <div class="form-group">
                    <label class="form-label" for="identifier" id="idLabel">Student ID</label>
                    <div class="input-wrap">
                        <input
                            type="text"
                            class="form-input"
                            id="identifier"
                            name="identifier"
                            placeholder="Enter your Student ID"
                            autocomplete="username"
                            required
                            maxlength="60"
                            value="<?= h($_POST['identifier'] ?? '') ?>"
                        >
                        <i class="fas fa-id-card input-icon" id="idIcon"></i>
                    </div>
                    <div class="field-hint" id="idHint">
                        <i class="fas fa-info-circle"></i>
                        <span>Students: use your 7-digit Student ID</span>
                    </div>
                </div>

                <!-- Password -->
                <div class="form-group">
                    <label class="form-label" for="password">Password</label>
                    <div class="input-wrap">
                        <input
                            type="password"
                            class="form-input"
                            id="password"
                            name="password"
                            placeholder="Enter your password"
                            autocomplete="current-password"
                            required
                            maxlength="128"
                        >
                        <i class="fas fa-lock input-icon"></i>
                        <button type="button" class="pwd-toggle" id="pwdToggle" aria-label="Toggle password visibility">
                            <i class="fas fa-eye" id="pwdIcon"></i>
                        </button>
                    </div>
                </div>

                <!-- Submit -->
                <button type="submit" class="btn-login" id="loginBtn">
                    <span class="btn-text"><i class="fas fa-right-to-bracket"></i> Sign In</span>
                    <span class="spinner" aria-hidden="true"></span>
                </button>
            </form>
        </div>

        <!-- Footer -->
        <div class="card-footer">
            <strong>Forgot your password?</strong> Contact the school.<br>
            <span style="margin-top:6px;display:block">&copy; <?= date('Y') ?> <?= h(EMS_SCHOOL) ?>. All rights reserved.</span>
        </div>

    </div>
</div>

<script>window.EMS_LOGIN_ROLE = <?= json_encode($_POST['role'] ?? '', JSON_HEX_TAG) ?>;</script>
<script src="<?= asset('assets/js/login.js') ?>"></script>
</body>
</html>