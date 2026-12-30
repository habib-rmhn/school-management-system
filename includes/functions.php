<?php
/**
 * EMS — Core Helper Functions
 */

require_once __DIR__ . '/db.php';

// ── CSRF ─────────────────────────────────────────────────────────────────────

function csrf_token(): string {
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrf_field(): string {
    return '<input type="hidden" name="csrf_token" value="' . csrf_token() . '">';
}

function csrf_verify(): bool {
    $token = $_POST['csrf_token'] ?? '';
    return is_string($token) && !empty($_SESSION['csrf_token']) && hash_equals($_SESSION['csrf_token'], $token);
}

/**
 * Kept for the handlers that call it on every request. The token now stays the
 * same for the whole login: changing it each time made two requests at once (or
 * two open tabs) fail with "Session expired". csrf_renew() makes a new one at login.
 */
function csrf_rotate(): void {
    csrf_token();
}

function csrf_renew(): void {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

// ── SECURITY ──────────────────────────────────────────────────────────────────

function h(string|int|float|null $str): string {
    return htmlspecialchars((string)$str, ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

function generate_uid(string $prefix = ''): string {
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    $uid   = $prefix;
    for ($i = 0; $i < 10; $i++) {
        $uid .= $chars[random_int(0, strlen($chars) - 1)];
    }
    return $uid;
}

function get_client_ip(): string {
    $keys = ['HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR', 'HTTP_X_REAL_IP', 'REMOTE_ADDR'];
    foreach ($keys as $key) {
        if (!empty($_SERVER[$key])) {
            $ip = trim(explode(',', $_SERVER[$key])[0]);
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return $ip;
            }
            // Allow private IPs in dev
            if (filter_var($ip, FILTER_VALIDATE_IP)) {
                return $ip;
            }
        }
    }
    return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
}

// ── DEVICE DETECTION ─────────────────────────────────────────────────────────

function detect_device(): array {
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    $info = [
        'device_type' => 'Unknown',
        'browser'     => 'Unknown',
        'os'          => 'Unknown',
        'ua'          => substr($ua, 0, 300),
    ];

    $autoload = __DIR__ . '/../extensions/vendor/autoload.php';
    if (file_exists($autoload)) {
        require_once $autoload;
        try {
            $dd = new \DeviceDetector\DeviceDetector($ua);
            $dd->parse();
            $info['device_type'] = $dd->getDeviceName() ?: 'Unknown';
            $client = $dd->getClient();
            $info['browser'] = ($client['name'] ?? 'Unknown') . ' ' . ($client['version'] ?? '');
            $os = $dd->getOs();
            $info['os'] = ($os['name'] ?? 'Unknown') . ' ' . ($os['version'] ?? '');
        } catch (Throwable $e) {
            // Silently fall through to basic detection
        }
    }

    // Fallback basic detection if library not available
    if ($info['device_type'] === 'Unknown') {
        if (preg_match('/Mobile|Android|iPhone|iPad/i', $ua)) {
            $info['device_type'] = preg_match('/iPad/i', $ua) ? 'Tablet' : 'Smartphone';
        } else {
            $info['device_type'] = 'Desktop';
        }
        if (preg_match('/Chrome\/([0-9.]+)/i', $ua, $m)) $info['browser'] = 'Chrome ' . $m[1];
        elseif (preg_match('/Firefox\/([0-9.]+)/i', $ua, $m)) $info['browser'] = 'Firefox ' . $m[1];
        elseif (preg_match('/Safari\/([0-9.]+)/i', $ua, $m)) $info['browser'] = 'Safari';
        elseif (preg_match('/Edge\/([0-9.]+)/i', $ua, $m)) $info['browser'] = 'Edge ' . $m[1];

        if (preg_match('/Windows NT ([0-9.]+)/i', $ua, $m)) $info['os'] = 'Windows ' . $m[1];
        elseif (preg_match('/Android ([0-9.]+)/i', $ua, $m)) $info['os'] = 'Android ' . $m[1];
        elseif (preg_match('/iPhone OS ([0-9_]+)/i', $ua, $m)) $info['os'] = 'iOS ' . str_replace('_', '.', $m[1]);
        elseif (preg_match('/Mac OS X ([0-9_]+)/i', $ua, $m)) $info['os'] = 'macOS ' . str_replace('_', '.', $m[1]);
        elseif (preg_match('/Linux/i', $ua)) $info['os'] = 'Linux';
    }

    return $info;
}

function get_ip_info(string $ip): array {
    $info = ['isp' => '', 'location' => '', 'country' => ''];
    // Skip for private/local IPs
    if (in_array($ip, ['127.0.0.1', '::1']) || !filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
        $info['location'] = 'Local / Private Network';
        return $info;
    }
    $ctx = stream_context_create(['http' => ['timeout' => 3]]);
    $raw = @file_get_contents(
        "http://ip-api.com/json/{$ip}?fields=status,country,regionName,city,district,zip,isp,query",
        false,
        $ctx
    );
    
    if ($raw) {
        $data = json_decode($raw, true);
    
        if (($data['status'] ?? '') === 'success') {
    
            $parts = array_filter([
                $data['city'] ?? '',
                $data['district'] ?? '',
                $data['regionName'] ?? '',
                $data['country'] ?? ''
            ]);
    
            $info['isp']      = $data['isp'] ?? '';
            $info['location'] = implode(', ', array_unique($parts));
            $info['country']  = $data['country'] ?? '';
        }
    }
    return $info;
}

// ── BROWSER RATE LIMITING — signed cookie, zero database, zero IP ─────────────
//
// State lives entirely in a persistent browser cookie that survives close/reopen.
// The cookie payload is HMAC-signed with RL_SECRET so the user cannot tamper with
// it — altering any byte breaks the signature and PHP treats it as a clean slate.
//
// Cookie payload (base64 of pipe-separated values):
//   attempts | lockout_until | window_start | hmac-sha256
//
// Workflow:
//   1. Every login attempt  → check_login_rate_limit()   (block if locked)
//   2. Every failed attempt → record_failed_attempt()    (increment; lock on max)
//   3. Successful login     → clear_rate_limit_cookie()  (wipe the cookie)
//   4. Page render          → get_lockout_seconds_remaining() → feed to JS countdown

define('RL_COOKIE_NAME',  'ems_rl');
ems_default('RL_SECRET',  hash('sha256', __DIR__ . DB_NAME . DB_PASS)); // set your own in config.local.php
define('RL_MAX_ATTEMPTS', 5);    // failures before lockout
define('RL_WINDOW',       600);  // seconds — sliding attempt window (10 min)
define('RL_LOCKOUT',      900);  // seconds — lockout duration after max failures (15 min)

/** Build a signed, base64-encoded cookie value. */
function _rl_make_cookie(int $attempts, int $lockout_until, int $window_start): string {
    $payload = $attempts . '|' . $lockout_until . '|' . $window_start;
    $sig     = hash_hmac('sha256', $payload, RL_SECRET);
    return base64_encode($payload . '|' . $sig);
}

/**
 * Parse and verify the cookie.
 * Returns [attempts, lockout_until, window_start] on success.
 * Returns [0, 0, time()] on missing / tampered / malformed cookie.
 */
function _rl_parse_cookie(): array {
    $raw = $_COOKIE[RL_COOKIE_NAME] ?? '';
    if ($raw === '') return [0, 0, time()];

    $decoded = base64_decode($raw, true);
    if ($decoded === false) return [0, 0, time()];

    $parts = explode('|', $decoded);
    if (count($parts) !== 4) return [0, 0, time()];

    [$attempts, $lockout_until, $window_start, $sig] = $parts;

    // Constant-time signature check — tampered cookie → fresh slate
    $expected = hash_hmac('sha256', $attempts . '|' . $lockout_until . '|' . $window_start, RL_SECRET);
    if (!hash_equals($expected, $sig)) return [0, 0, time()];

    return [(int)$attempts, (int)$lockout_until, (int)$window_start];
}

/**
 * Write the rate-limit cookie.
 * expires = 30 days so it survives browser restarts; actual gate is lockout_until.
 * Set 'secure' => false only on local dev without HTTPS.
 */
function _rl_set_cookie(int $attempts, int $lockout_until, int $window_start): void {
    setcookie(RL_COOKIE_NAME, _rl_make_cookie($attempts, $lockout_until, $window_start), [
        'expires'  => time() + 86400 * 30,
        'path'     => '/',
        'secure'   => ems_is_https(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    // Also update $_COOKIE so same-request reads see the new value
    $_COOKIE[RL_COOKIE_NAME] = _rl_make_cookie($attempts, $lockout_until, $window_start);
}

/**
 * Check if this browser is allowed to attempt a login.
 * Returns true = allowed, false = still locked out.
 * Automatically resets expired lockouts / expired windows.
 * The $ip parameter is accepted but ignored — kept for call-site compatibility.
 */
function check_login_rate_limit(string $ip = ''): bool {
    [$attempts, $lockout_until, $window_start] = _rl_parse_cookie();
    $now = time();

    // Active lockout that hasn't expired yet
    if ($lockout_until > 0 && $now < $lockout_until) return false;

    // Lockout expired OR attempt window expired → reset silently
    if ($lockout_until > 0 || ($now - $window_start) > RL_WINDOW) {
        _rl_set_cookie(0, 0, $now);
    }

    return true;
}

/**
 * Record one failed login attempt.
 * Call this immediately after confirming bad credentials.
 * Triggers a lockout cookie when RL_MAX_ATTEMPTS is reached.
 */
function record_failed_attempt(): void {
    [$attempts, $lockout_until, $window_start] = _rl_parse_cookie();
    $now = time();

    // Reset if previous lockout expired or window has rolled over
    if ($lockout_until > 0 || ($now - $window_start) > RL_WINDOW) {
        $attempts     = 0;
        $lockout_until = 0;
        $window_start  = $now;
    }

    $attempts++;
    $new_lockout = ($attempts >= RL_MAX_ATTEMPTS) ? $now + RL_LOCKOUT : 0;
    _rl_set_cookie($attempts, $new_lockout, $window_start);
}

/**
 * Return seconds remaining in the current lockout (0 if not locked).
 * Feed this to the JS countdown on page render.
 */
function get_lockout_seconds_remaining(): int {
    [, $lockout_until] = _rl_parse_cookie();
    return ($lockout_until > 0) ? max(0, $lockout_until - time()) : 0;
}

/** True after 10 wrong passwords for one account within 15 minutes. A login or a password reset by the admin starts the count again. */
function login_is_blocked(string $sysUid): bool {
    try {
        return (int)dbQuery(
            "SELECT COUNT(*) FROM login_logs WHERE sys_uid = ? AND success = 0
             AND login_at > DATE_SUB(NOW(), INTERVAL 15 MINUTE)
             AND login_at > COALESCE((SELECT MAX(login_at) FROM login_logs WHERE sys_uid = ? AND success = 1), '2000-01-01')
             AND login_at > COALESCE((SELECT MAX(logged_at) FROM activity_logs WHERE target_uid = ? AND action_type = 'reset_password'
                                      AND logged_at > DATE_SUB(NOW(), INTERVAL 15 MINUTE)), '2000-01-01')",
            [$sysUid, $sysUid, $sysUid]
        )->fetchColumn() >= 10;
    } catch (Throwable $e) {
        return false;
    }
}

/** Wipe the rate-limit cookie on successful login. */
function clear_rate_limit_cookie(): void {
    setcookie(RL_COOKIE_NAME, '', [
        'expires'  => time() - 3600,
        'path'     => '/',
        'secure'   => ems_is_https(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    unset($_COOKIE[RL_COOKIE_NAME]);
}

// ── APP SETTINGS (key-value store, `app_settings` table) ─────────────────────
// Table is created by the standalone app_settings.sql (import once via
// phpMyAdmin) — these helpers just read/write it. If the table is missing
// (not imported yet) or the DB hiccups, everything degrades to the
// EMS_*_DEFAULT constants in db.php instead of fataling.

/** Loads the whole app_settings table once per request (cheap, one query). */
function _appSettingsCache(bool $reset = false): array {
    static $cache = null;
    if ($reset) $cache = null;
    if ($cache === null) {
        $cache = [];
        try {
            $rows = dbQuery("SELECT setting_key, setting_value FROM app_settings")->fetchAll();
            foreach ($rows as $r) $cache[$r['setting_key']] = $r['setting_value'];
        } catch (Throwable $e) {
            error_log('EMS app_settings cache error: ' . $e->getMessage());
        }
    }
    return $cache;
}

function getSetting(string $key, string $default = ''): string {
    $cache = _appSettingsCache();
    return (array_key_exists($key, $cache) && $cache[$key] !== null) ? (string)$cache[$key] : $default;
}

function setSetting(string $key, string $value): void {
    dbQuery(
        "INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()",
        [$key, $value]
    );
    _appSettingsCache(true); // bust cache so the rest of this request sees the fresh value
}

function getSchoolName(): string {
    return getSetting('school_name', EMS_SCHOOL_DEFAULT);
}

function getSchoolAddress(): string {
    return getSetting('school_address', EMS_SCHOOL_ADDRESS_DEFAULT);
}

function getSchoolPhone(): string {
    return getSetting('school_phone', EMS_SCHOOL_PHONE_DEFAULT);
}

function getSchoolEmail(): string {
    return getSetting('school_email', EMS_SCHOOL_EMAIL_DEFAULT);
}

/**
 * Name of the system in the menu and in page titles: "KKHS EMS". The first part is the
 * short name from Settings, or the first letters of an English school name.
 */
function ems_app_name(): string {
    $short = getSetting('school_short_name');
    if ($short === '') {
        $words = preg_split('/[^A-Za-z]+/', preg_replace("/['.]/", '', getSetting('school_name')), -1, PREG_SPLIT_NO_EMPTY);
        $words = array_filter($words, fn($w) => !in_array(strtolower($w), ['of', 'and', 'the', 'for', 'at', 'in'], true));
        $short = strtoupper(implode('', array_map(fn($w) => $w[0], $words)));
        if (strlen($short) < 2 || strlen($short) > 8) $short = '';
    }
    return trim($short . ' EMS');
}

/** Browser-facing URL for <img src>, e.g. on the Settings page. */
function getSchoolLogoUrl(): string {
    $path = getSetting('school_logo_path', '');
    if ($path !== '') {
        return rtrim(BASE_URL, '/') . '/' . ltrim($path, '/');
    }
    return EMS_SCHOOL_LOGO_DEFAULT;
}

/** Filesystem path for TCPDF/server-side use, e.g. on PDF headers. Empty if none. */
function getSchoolLogoPath(): string {
    $path = getSetting('school_logo_path', '');
    if ($path === '') return '';
    $full = EMS_ROOT . '/' . ltrim($path, '/');
    return is_file($full) ? $full : '';
}

// ── CLASSES AND GROUPS ───────────────────────────────────────────────────────

/** Students have a group (Science, Arts ...) from this class number on. 999 when the school has no groups. */
function group_from_class(bool $again = false): int {
    static $from = null;
    if ($from === null || $again) {
        $min  = dbQuery("SELECT MIN(applies_from_class) FROM `groups`")->fetchColumn();
        $from = is_numeric($min) ? (int)$min : 999;
    }
    return $from;
}

// ── PAGE ASSETS ──────────────────────────────────────────────────────────────
// Every page picks up its own CSS and JS by file name:
//   admin/students.php → admin/assets/css/pages/students.css
//                      → admin/assets/js/pages/students.js
// ?v= is the file's last-modified time, so browsers always load the newest copy.

function asset(string $path): string {
    $file = EMS_ROOT . '/' . $path;
    return h(BASE_URL . '/' . $path . (is_file($file) ? '?v=' . filemtime($file) : ''));
}

/** A student's photo, or the boy/girl picture when there is none. */
function student_photo(?string $path, ?string $gender): string {
    $photo = 'uploads/student/photos/' . basename((string)$path);
    if ($path && is_file(EMS_ROOT . '/' . $photo)) return BASE_URL . '/' . $photo;
    return BASE_URL . '/assets/images/student-avatar-' . (strtolower((string)$gender) === 'female' ? 'f' : 'm') . '.jpg';
}

/** Path of this page's own asset ('css' or 'js'), or '' when it has none. */
function page_asset(string $portal, string $type): string {
    $name = basename($_SERVER['SCRIPT_NAME'] ?? '', '.php');
    $path = "$portal/assets/$type/pages/$name.$type";
    return is_file(EMS_ROOT . '/' . $path) ? $path : '';
}

// ── THEME (light / dark) ─────────────────────────────────────────────────────

/** The saved choice of the logged-in user: 'light', 'dark' or '' when nothing was chosen. */
function user_theme(): string {
    if (empty($_SESSION['ems_logged_in']) || empty($_SESSION['ems_uid'])) return '';
    try {
        return (string)dbQuery("SELECT theme FROM system_users WHERE sys_uid = ?", [$_SESSION['ems_uid']])->fetchColumn();
    } catch (Throwable $e) {
        return $_SESSION['ems_theme'] ?? ''; // database/add-theme.sql was not run yet
    }
}

function save_user_theme(string $theme): void {
    try {
        dbQuery("UPDATE system_users SET theme = ? WHERE sys_uid = ?", [$theme, $_SESSION['ems_uid']]);
    } catch (Throwable $e) {
        $_SESSION['ems_theme'] = $theme; // kept until logout
        error_log('EMS theme error: ' . $e->getMessage());
    }
}

/** Attribute for the <html> tag. */
function theme_attr(): string {
    $theme = user_theme();
    return in_array($theme, ['light', 'dark'], true) ? ' data-theme="' . $theme . '"' : '';
}

/** For <head>, before the other styles. */
function theme_head(): string {
    return '<script src="' . asset('assets/js/theme.js') . '"></script>'
         . '<link rel="stylesheet" href="' . asset('assets/css/dark.css') . '">' . "\n";
}

function theme_button(): string {
    return '<button type="button" class="theme-btn" data-theme-toggle title="Use dark theme" aria-label="Use dark theme"><i class="fas fa-moon"></i></button>' . "\n";
}

/** Prints the page stylesheet and the small EMS object the page scripts use. */
function ems_page_head(string $portal): void {
    echo '<link rel="stylesheet" href="' . asset('assets/css/ems.css') . '">' . "\n";
    if ($css = page_asset($portal, 'css')) echo '<link rel="stylesheet" href="' . asset($css) . '">' . "\n";
    echo '<script>window.EMS = {base: ' . json_encode(BASE_URL) . ', csrf: ' . json_encode(csrf_token()) . ', groupFrom: ' . group_from_class() . ', page: {}};</script>' . "\n";
    echo '<script src="' . asset('assets/js/ems.js') . '"></script>' . "\n";
}

/** Prints data for the page script (as EMS.page) and then the script itself. */
function ems_page_script(string $portal, ?array $data = null): void {
    if ($data) {
        echo '<script>EMS.page = '
           . json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE)
           . ';</script>' . "\n";
    }
    if ($js = page_asset($portal, 'js')) echo '<script src="' . asset($js) . '"></script>' . "\n";
}

// ── LOGGING ──────────────────────────────────────────────────────────────────

const LOGIN_LOG_DAYS    = 90;   // login records older than this are deleted
const ACTIVITY_LOG_DAYS = 365;  // activity records older than this are deleted

/** Deletes old log records. Does its work at most once a day, however often it is called. */
function clean_old_logs(): void {
    try {
        $today = date('Y-m-d');
        if (getSetting('logs_cleaned_on') === $today) return;
        setSetting('logs_cleaned_on', $today);
        // In small parts, so nobody has to wait while a long list is deleted.
        foreach (['login_logs' => ['login_at', LOGIN_LOG_DAYS], 'activity_logs' => ['logged_at', ACTIVITY_LOG_DAYS]] as $table => [$column, $days]) {
            for ($i = 0; $i < 20; $i++) {
                if (dbQuery("DELETE FROM $table WHERE $column < DATE_SUB(CURDATE(), INTERVAL $days DAY) LIMIT 2000")->rowCount() < 2000) break;
            }
        }
    } catch (Throwable $e) {
        error_log('EMS log clean-up error: ' . $e->getMessage());
    }
}

function log_login(string $sys_uid, bool $success, string $ip): void {
    $device  = detect_device();
    $ipinfo  = get_ip_info($ip);
    try {
        dbQuery(
            "INSERT INTO login_logs (sys_uid, login_at, ip_address, isp, location, device_type, browser, os, success)
             VALUES (?, NOW(), ?, ?, ?, ?, ?, ?, ?)",
            [
                $sys_uid,
                $ip,
                $ipinfo['isp'],
                $ipinfo['location'],
                $device['device_type'],
                trim($device['browser']),
                trim($device['os']),
                $success ? 1 : 0,
            ]
        );
    } catch (Throwable $e) {
        error_log('EMS login log error: ' . $e->getMessage());
    }
    clean_old_logs();
}

function log_activity(string $actor_uid, string $action_type, string $target_type, string $target_uid, array $meta = []): void {
    try {
        dbQuery(
            "INSERT INTO activity_logs (actor_uid, action_type, target_type, target_uid, meta_json, logged_at)
             VALUES (?, ?, ?, ?, ?, NOW())",
            [$actor_uid, $action_type, $target_type, $target_uid, json_encode($meta)]
        );
    } catch (Throwable $e) {
        error_log('EMS activity log error: ' . $e->getMessage());
    }
}

// ── FLASH MESSAGES ───────────────────────────────────────────────────────────
// Write once, read once — no query params in URLs, message gone after reload.

function flash_set(string $type, string $message): void {
    if (session_status() === PHP_SESSION_ACTIVE) {
        $_SESSION['_flash'] = ['type' => $type, 'message' => $message];
    }
}

function flash_get(): array {
    $f = $_SESSION['_flash'] ?? [];
    unset($_SESSION['_flash']);
    return $f;
}

// ── REDIRECT ─────────────────────────────────────────────────────────────────

function redirect(string $url): void {
    header('Location: ' . $url);
    exit;
}

function redirect_by_role(string $role): void {
    switch ($role) {
        case 'student': redirect(BASE_URL . '/student/dashboard'); break;
        case 'teacher': redirect(BASE_URL . '/teacher/dashboard'); break;
        case 'admin':   redirect(BASE_URL . '/admin/dashboard');   break;
        default:        redirect(BASE_URL . '/');
    }
}

// ── RUNTIME SCHOOL CONSTANTS (database-backed, single source of truth) ───────
// Every page across the app (admin-sidebar.php, students-pdf.php, letterheads,
// admit cards, etc.) already reads EMS_SCHOOL / EMS_SCHOOL_ADDRESS /
// EMS_SCHOOL_PHONE / EMS_SCHOOL_EMAIL / EMS_SCHOOL_LOGO as plain constants.
// Rather than hunting down and editing every one of those files, we resolve
// the REAL constants right here, once per request, from the app_settings
// table — falling back to the *_DEFAULT constants in db.php if the table is
// empty or unreachable. Every existing usage elsewhere becomes
// database-driven automatically, with zero changes to those files.
ems_default('EMS_NAME', ems_app_name());
if (!defined('EMS_SCHOOL'))         define('EMS_SCHOOL',         getSchoolName());
if (!defined('EMS_SCHOOL_ADDRESS')) define('EMS_SCHOOL_ADDRESS', getSchoolAddress());
if (!defined('EMS_SCHOOL_PHONE'))   define('EMS_SCHOOL_PHONE',   getSchoolPhone());
if (!defined('EMS_SCHOOL_EMAIL'))   define('EMS_SCHOOL_EMAIL',   getSchoolEmail());
if (!defined('EMS_SCHOOL_LOGO'))    define('EMS_SCHOOL_LOGO',    getSchoolLogoUrl());