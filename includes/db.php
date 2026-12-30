<?php
/**
 * EMS — Database Connection & Core Configuration
 * Uses PDO with prepared statements for security
 */

// ── Private settings ─────────────────────────────────────────────────────
// Put the live server's database password in includes/config.local.php
// (copy config.sample.php). That file is git-ignored and overrides everything
// below, so this file never needs editing on the server.
if (is_file(__DIR__ . '/config.local.php')) {
    require __DIR__ . '/config.local.php';
}

/** Define a constant unless config.local.php already did. */
function ems_default(string $name, mixed $value): void {
    if (!defined($name)) define($name, $value);
}

ems_default('DB_HOST', getenv('EMS_DB_HOST') ?: 'localhost');
ems_default('DB_PORT', (int)(getenv('EMS_DB_PORT') ?: 3306));
ems_default('DB_NAME', 'ems');
ems_default('DB_USER', 'root');
ems_default('DB_PASS', '');
ems_default('DB_CHARSET', 'utf8mb4');

ems_default('EMS_VERSION', '2.0.0');
ems_default('EMS_TIMEZONE', 'Asia/Dhaka');

// Web path of the project ('' at the domain root, '/ems' in a sub-folder).
// Worked out automatically, so the same files run on localhost, on a phone
// over the school Wi-Fi, and on the live domain.
if (!defined('BASE_URL')) {
    $__root = str_replace('\\', '/', (string)realpath(dirname(__DIR__)));
    $__doc  = str_replace('\\', '/', (string)realpath($_SERVER['DOCUMENT_ROOT'] ?? ''));
    define('BASE_URL', ($__doc !== '' && stripos($__root . '/', rtrim($__doc, '/') . '/') === 0)
        ? rtrim(substr($__root, strlen(rtrim($__doc, '/'))), '/') : '');
    unset($__root, $__doc);
}
define('EMS_ROOT', dirname(__DIR__));

// ── School profile DEFAULTS (real values are edited in Admin → Settings) ──
ems_default('EMS_SCHOOL_DEFAULT', 'My School');
ems_default('EMS_SCHOOL_ADDRESS_DEFAULT', '');
ems_default('EMS_SCHOOL_PHONE_DEFAULT', '');
ems_default('EMS_SCHOOL_EMAIL_DEFAULT', '');
ems_default('EMS_LOGO', BASE_URL . '/assets/images/ems-logo.jpg');
ems_default('EMS_SCHOOL_LOGO_DEFAULT', BASE_URL . '/assets/images/ems-logo.jpg');
ems_default('EMS_FAVICONS', BASE_URL . '/assets/images/favicon');

date_default_timezone_set(EMS_TIMEZONE);

/** True when the visitor is on HTTPS (directly or behind a proxy). */
function ems_is_https(): bool {
    return (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

// Session config — must be before session_start()
if (session_status() === PHP_SESSION_NONE) {
    ini_set('session.cookie_httponly', 1);
    ini_set('session.cookie_samesite', 'Strict');
    ini_set('session.use_strict_mode', 1);
    ini_set('session.cookie_secure', ems_is_https() ? 1 : 0);
    ini_set('session.gc_maxlifetime', 7200); // 2 hours
    if (BASE_URL !== '') session_name('EMS' . substr(md5(BASE_URL), 0, 8)); // two schools on one domain keep separate logins
    session_start();
}

/** True for a copy that belongs to no school yet: no settings file and no uploaded files. */
function ems_is_new_copy(): bool {
    if (is_file(__DIR__ . '/config.local.php')) return false;
    if (!is_dir(EMS_ROOT . '/uploads')) return true;
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator(EMS_ROOT . '/uploads', FilesystemIterator::SKIP_DOTS)) as $file) {
        if ($file->isFile() && !in_array($file->getFilename(), ['.gitkeep', '.htaccess', 'index.html'], true)) return false;
    }
    return true;
}

/** A new copy goes to the setup page (install.php). */
function ems_go_to_setup(): void {
    if (!ems_is_new_copy() || !is_file(EMS_ROOT . '/install.php') || PHP_SAPI === 'cli') return;
    header('Location: ' . BASE_URL . '/install.php');
    exit;
}

// PDO connection
function db(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        ems_go_to_setup(); // before connecting: the default database could belong to another school on this server
        $dsn = 'mysql:host=' . DB_HOST . ';port=' . DB_PORT . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;
        $options = [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ];
        try {
            $pdo = new PDO($dsn, DB_USER, DB_PASS, $options);
            // Same clock as PHP. MySQL 8 is stricter with GROUP BY than MariaDB, so that one rule is switched off.
            $pdo->exec("SET time_zone = '" . date('P') . "', sql_mode = REPLACE(@@sql_mode, 'ONLY_FULL_GROUP_BY', '')");
        } catch (PDOException $e) {
            error_log('EMS DB Connection Error: ' . $e->getMessage());
            http_response_code(503);
            die('<div style="font-family:sans-serif;padding:40px;text-align:center;color:#c0392b"><h2>Service Unavailable</h2><p>Database connection failed. Please contact the administrator.</p></div>');
        }
    }
    return $pdo;
}

function dbQuery(string $sql, array $params = []): PDOStatement {
    $stmt = db()->prepare($sql);
    $stmt->execute($params);
    return $stmt;
}