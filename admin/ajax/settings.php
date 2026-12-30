<?php
/**
 * EMS Admin — Settings AJAX Handler  (admin/ajax/settings.php)
 *
 * Actions:
 *   save_school_profile   — update school name/address/phone/email
 *   upload_logo           — upload + save school logo path
 *   remove_logo           — delete logo
 *   change_admin_password — admin changes own password
 *   get_system_info       — PHP/DB/disk stats for the System Info card
 *
 * Settings are stored as key-value rows in `app_settings` table
 * (created on first run if missing) so nothing here requires
 * editing db.php constants by hand ever again.
 */
require_once __DIR__ . '/../../includes/admin-session.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok'=>false,'msg'=>'Method not allowed.']); exit;
}
if (!csrf_verify()) {
    echo json_encode(['ok'=>false,'msg'=>'Session expired. Please refresh the page.']); exit;
}

csrf_rotate();
$newToken = csrf_token();
$uid      = $_SESSION['ems_uid'];

function ok(array $d=[]): void { global $newToken; echo json_encode(array_merge(['ok'=>true,'csrf'=>$newToken],$d)); exit; }
function fail(string $m): void { global $newToken; echo json_encode(['ok'=>false,'msg'=>$m,'csrf'=>$newToken]); exit; }
function sv(string $sql,array $p=[]): mixed { try{$v=dbQuery($sql,$p)->fetchColumn();return $v!==false?$v:null;}catch(Throwable $e){return null;} }

// getSetting() / setSetting() live in functions.php (shared with settings.php).
// The `app_settings` table itself is created by importing app_settings.sql
// once in phpMyAdmin — see that file for the one-time setup.

$action = trim($_POST['action'] ?? '');

// ═══════════════════════════════════════════════════════════════
// ACTION: save_school_profile
// ═══════════════════════════════════════════════════════════════
if ($action === 'save_school_profile') {
    $name    = trim($_POST['school_name']    ?? '');
    $short   = trim($_POST['school_short_name'] ?? '');
    $address = trim($_POST['school_address'] ?? '');
    $phone   = trim($_POST['school_phone']   ?? '');
    $email   = trim($_POST['school_email']   ?? '');

    if (empty($name))           fail('School name is required.');
    if (mb_strlen($name) > 150) fail('School name is too long (max 150 characters).');
    if (mb_strlen($short) > 12) fail('Short name is too long (max 12 characters).');
    if (mb_strlen($address) > 300) fail('Address is too long (max 300 characters).');
    if ($phone && !preg_match('/^[0-9+\-\s()]{6,20}$/', $phone)) fail('Please enter a valid phone number.');
    if ($email && !filter_var($email, FILTER_VALIDATE_EMAIL))    fail('Please enter a valid email address.');

    try {
        setSetting('school_name',    $name);
        setSetting('school_short_name', $short);
        setSetting('school_address', $address);
        setSetting('school_phone',   $phone);
        setSetting('school_email',   $email);

        log_activity($uid, 'update_settings', 'app_settings', 'school_profile',
            ['name' => $name]);

        ok(['msg' => 'School profile updated successfully.']);
    } catch (Throwable $e) {
        error_log('EMS save_school_profile: ' . $e->getMessage());
        fail('Failed to save. Please try again.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: upload_logo
// ═══════════════════════════════════════════════════════════════
if ($action === 'upload_logo') {
    if (empty($_FILES['logo']) || $_FILES['logo']['error'] !== UPLOAD_ERR_OK) {
        $errCode = $_FILES['logo']['error'] ?? UPLOAD_ERR_NO_FILE;
        $msgs = [
            UPLOAD_ERR_INI_SIZE   => 'File is too large.',
            UPLOAD_ERR_FORM_SIZE  => 'File is too large.',
            UPLOAD_ERR_PARTIAL    => 'File upload was interrupted. Please try again.',
            UPLOAD_ERR_NO_FILE    => 'No file selected.',
        ];
        fail($msgs[$errCode] ?? 'Upload failed. Please try again.');
    }

    $file = $_FILES['logo'];
    $maxBytes = 2 * 1024 * 1024; // 2MB
    if ($file['size'] > $maxBytes) fail('Logo must be smaller than 2MB.');

    $finfo    = finfo_open(FILEINFO_MIME_TYPE);
    $mimeType = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);

    $allowed = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!isset($allowed[$mimeType])) fail('Logo must be a JPG, PNG, or WEBP image.');

    $ext     = $allowed[$mimeType];
    $dir     = __DIR__ . '/../../uploads/school';
    if (!is_dir($dir)) mkdir($dir, 0755, true);

    $filename = 'logo_' . time() . '.' . $ext;
    $destPath = $dir . '/' . $filename;
    $relPath  = 'uploads/school/' . $filename;

    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        fail('Failed to save the uploaded file. Please try again.');
    }

    try {
        // Remove old logo file if exists
        $oldPath = getSetting('school_logo_path');
        if ($oldPath) {
            $oldFull = __DIR__ . '/../../' . $oldPath;
            if (is_file($oldFull)) @unlink($oldFull);
        }

        setSetting('school_logo_path', $relPath);
        log_activity($uid, 'update_settings', 'app_settings', 'school_logo', ['path' => $relPath]);

        ok(['logo_url' => rtrim(BASE_URL,'/') . '/' . $relPath, 'msg' => 'Logo uploaded successfully.']);
    } catch (Throwable $e) {
        @unlink($destPath);
        error_log('EMS upload_logo: ' . $e->getMessage());
        fail('Failed to save logo. Please try again.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: remove_logo
// ═══════════════════════════════════════════════════════════════
if ($action === 'remove_logo') {
    try {
        $oldPath = getSetting('school_logo_path');
        if ($oldPath) {
            $oldFull = __DIR__ . '/../../' . $oldPath;
            if (is_file($oldFull)) @unlink($oldFull);
        }
        setSetting('school_logo_path', '');
        log_activity($uid, 'update_settings', 'app_settings', 'school_logo', ['removed' => true]);
        ok(['msg' => 'Logo removed.']);
    } catch (Throwable $e) {
        error_log('EMS remove_logo: ' . $e->getMessage());
        fail('Failed to remove logo.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: change_admin_password
// ═══════════════════════════════════════════════════════════════
if ($action === 'change_admin_password') {
    $current = (string)($_POST['current_password'] ?? '');
    $new     = (string)($_POST['new_password']     ?? '');
    $confirm = (string)($_POST['confirm_password']  ?? '');

    if (empty($current)) fail('Please enter your current password.');
    if (strlen($new) < 8) fail('New password must be at least 8 characters.');
    if (!preg_match('/[A-Za-z]/', $new) || !preg_match('/[0-9]/', $new)) {
        fail('New password must contain at least one letter and one number.');
    }
    if ($new !== $confirm) fail('New password and confirmation do not match.');
    if ($current === $new) fail('New password must be different from your current password.');

    $hash = sv("SELECT password_hash FROM system_users WHERE sys_uid=? AND role='admin'", [$uid]);
    if (!$hash || !password_verify($current, (string)$hash)) {
        fail('Current password is incorrect.');
    }

    try {
        $newHash = password_hash($new, PASSWORD_BCRYPT, ['cost' => 12]);
        dbQuery("UPDATE system_users SET password_hash=? WHERE sys_uid=?", [$newHash, $uid]);
        log_activity($uid, 'change_own_password', 'system_users', $uid, []);
        ok(['msg' => 'Password changed successfully. Use it next time you log in.']);
    } catch (Throwable $e) {
        error_log('EMS change_admin_password: ' . $e->getMessage());
        fail('Failed to update password. Please try again.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: get_system_info
// ═══════════════════════════════════════════════════════════════
if ($action === 'get_system_info') {
    try {
        $dbVersion = sv("SELECT VERSION()") ?? 'Unknown';

        $tableCount = (int)(sv(
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()"
        ) ?? 0);

        $dbSizeMb = sv(
            "SELECT ROUND(SUM(data_length+index_length)/1024/1024,2)
             FROM information_schema.tables WHERE table_schema = DATABASE()"
        ) ?? 0;

        $studentCount = (int)(sv("SELECT COUNT(*) FROM students") ?? 0);
        $teacherCount = (int)(sv("SELECT COUNT(*) FROM teachers") ?? 0);

        $uploadsDir = __DIR__ . '/../../uploads';
        $uploadsSizeMb = 0;
        if (is_dir($uploadsDir)) {
            $size = 0;
            $iter = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($uploadsDir, FilesystemIterator::SKIP_DOTS));
            foreach ($iter as $f) { $size += $f->getSize(); }
            $uploadsSizeMb = round($size / 1024 / 1024, 2);
        }

        ok([
            'php_version'    => PHP_VERSION,
            'db_version'     => $dbVersion,
            'table_count'    => $tableCount,
            'db_size_mb'     => $dbSizeMb,
            'uploads_size_mb'=> $uploadsSizeMb,
            'student_count'  => $studentCount,
            'teacher_count'  => $teacherCount,
            'server_time'    => date('d M Y, h:i:s A'),
            'timezone'       => date_default_timezone_get(),
        ]);
    } catch (Throwable $e) {
        error_log('EMS get_system_info: ' . $e->getMessage());
        fail('Failed to load system info.');
    }
}

// ─────────────────────────────────────────────────────────────────
// ACTION: save_maintenance
// File-based (not app_settings/DB) on purpose — this flag has to keep
// working even when the database itself is what's under maintenance.
// ─────────────────────────────────────────────────────────────────
if ($action === 'save_maintenance') {
    $active  = !empty($_POST['active']);
    $message = trim($_POST['message'] ?? '');
    $eta     = trim($_POST['eta']     ?? '');

    if (strlen($message) > 500) fail('Message is too long (max 500 characters).');
    if (strlen($eta) > 100)     fail('Expected-back text is too long (max 100 characters).');
    if ($eta !== '' && strtotime($eta) === false) fail('Please enter a valid expected-back date & time.');

    $statusFile = __DIR__ . '/../../includes/maintenance-status.php';

    $php = "<?php\n" .
           "// Auto-managed by Admin -> Settings -> Maintenance Mode.\n" .
           "// Safe to hand-edit if you ever need to force this off without\n" .
           "// admin access (e.g. via FTP) -- just set 'active' to false.\n" .
           "return " . var_export([
               'active'  => $active,
               'message' => $message,
               'eta'     => $eta,
           ], true) . ";\n";

    if (@file_put_contents($statusFile, $php, LOCK_EX) === false) {
        fail('Could not write the maintenance status file. Check that the includes/ folder is writable.');
    }

    log_activity($uid, $active ? 'enable_maintenance' : 'disable_maintenance', 'system', 'maintenance', [
        'message' => $message,
        'eta'     => $eta,
    ]);

    ok(['active' => $active, 'msg' => $active ? 'Maintenance mode is now ON.' : 'Maintenance mode is now OFF.']);
}

fail('Unknown action.');