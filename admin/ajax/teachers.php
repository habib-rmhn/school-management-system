<?php
/**
 * EMS Admin — Teachers AJAX Handler
 * Actions: fetch, get_teacher, add, edit, toggle, reset_password, delete
 */
require_once __DIR__ . '/../../includes/admin-session.php';

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    echo json_encode(['ok' => false, 'msg' => 'Method not allowed.']); exit;
}
if (!csrf_verify()) {
    echo json_encode(['ok' => false, 'msg' => 'Session expired. Please refresh the page.']); exit;
}

csrf_rotate();
$newToken = csrf_token();

function ok(array $data = []): void {
    global $newToken;
    echo json_encode(array_merge(['ok' => true, 'csrf' => $newToken], $data)); exit;
}
function fail(string $msg): void {
    global $newToken;
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => $newToken]); exit;
}
function sv(string $sql, array $p = []): mixed {
    try { $v = dbQuery($sql,$p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}

$action = trim($_POST['action'] ?? '');

// ── FETCH list ────────────────────────────────────────────────────
if ($action === 'fetch') {
    $status  = $_POST['status'] !== '' ? (int)$_POST['status'] : null;
    $search  = trim($_POST['search'] ?? '');

    $where   = ["su.role = 'teacher'"];
    $params  = [];

    if ($status !== null) { $where[] = 'su.is_active = ?'; $params[] = $status; }
    if ($search !== '') {
        $where[]  = '(t.full_name LIKE ? OR t.phone LIKE ? OR t.designation LIKE ? OR su.username LIKE ?)';
        $like     = '%' . $search . '%';
        $params   = array_merge($params, [$like, $like, $like, $like]);
    }

    try {
        $rows = dbQuery(
            "SELECT t.sys_uid, t.full_name, t.designation, t.gender, t.phone, t.email,
                    t.photo_path, t.joining_date,
                    su.username, su.is_active, su.last_login,
                    (SELECT COUNT(*) FROM class_routine cr
                     WHERE cr.teacher_uid = t.sys_uid) AS routine_count
             FROM teachers t
             JOIN system_users su ON su.sys_uid = t.sys_uid
             WHERE " . implode(' AND ', $where) . "
             ORDER BY t.full_name ASC",
            $params
        )->fetchAll();
        ok(['teachers' => $rows, 'count' => count($rows)]);
    } catch (Throwable $e) {
        error_log('EMS teachers fetch: ' . $e->getMessage());
        fail('Failed to fetch teachers.');
    }
}

// ── GET single teacher (profile view) ────────────────────────────
if ($action === 'get_teacher') {
    $uid = trim($_POST['sys_uid'] ?? '');
    if (empty($uid)) fail('Invalid UID.');

    try {
        $t = dbQuery(
            "SELECT t.*, su.username, su.is_active, su.last_login, su.created_at AS account_created
             FROM teachers t
             JOIN system_users su ON su.sys_uid = t.sys_uid
             WHERE t.sys_uid = ?", [$uid]
        )->fetch();
        if (!$t) fail('Teacher not found.');

        // Subjects/classes assigned via routine
        $assignments = dbQuery(
            "SELECT DISTINCT c.label AS class_label, subj.subject_name,
                    sess.label AS session_label, sess.is_current
             FROM class_routine cr
             JOIN classes c ON c.class_id = cr.class_id
             JOIN sessions sess ON sess.session_id = cr.session_id
             LEFT JOIN subjects subj ON subj.subject_id = cr.subject_id
             WHERE cr.teacher_uid = ?
             ORDER BY sess.session_year DESC, c.class_num ASC", [$uid]
        )->fetchAll();

        ok(['teacher' => $t, 'assignments' => $assignments]);
    } catch (Throwable $e) {
        error_log('EMS get_teacher: ' . $e->getMessage());
        fail('Failed to fetch teacher.');
    }
}

// ── ADD teacher ───────────────────────────────────────────────────
if ($action === 'add') {
    $fullName    = trim($_POST['full_name']    ?? '');
    $designation = trim($_POST['designation']  ?? '');
    $gender      = trim($_POST['gender']       ?? '');
    $phone       = trim($_POST['phone']        ?? '');
    $email       = trim($_POST['email']        ?? '');
    $joiningDate = trim($_POST['joining_date'] ?? '');
    $username    = trim($_POST['username']     ?? '');
    $password    = trim($_POST['password']     ?? '');

    if (empty($fullName))  fail('Full name is required.');
    if (mb_strlen($fullName) > 120) fail('Full name too long.');
    if (empty($username))  fail('Username is required.');
    if (strlen($username) > 60) fail('Username too long (max 60 characters).');
    if (!preg_match('/^[a-zA-Z0-9._\-]+$/', $username)) fail('Username may only contain letters, numbers, dots, hyphens, underscores.');
    if (strlen($password) < 6) fail('Password must be at least 6 characters.');
    if ($joiningDate && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $joiningDate)) fail('Invalid joining date.');
    $genderVal = in_array($gender, ['male','female']) ? $gender : null;

    // Username unique check
    $dupUser = sv("SELECT COUNT(*) FROM system_users WHERE username=? AND role='teacher'", [$username]);
    if ($dupUser > 0) fail("Username \"$username\" is already taken.");

    try {
        db()->beginTransaction();

        // Generate unique sys_uid
        $sysUid = generate_uid();
        while (sv("SELECT COUNT(*) FROM system_users WHERE sys_uid=?", [$sysUid])) {
            $sysUid = generate_uid();
        }

        $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);

        dbQuery(
            "INSERT INTO system_users (sys_uid, role, username, password_hash, is_active, created_at)
             VALUES (?, 'teacher', ?, ?, 1, NOW())",
            [$sysUid, $username, $hash]
        );

        dbQuery(
            "INSERT INTO teachers (sys_uid, full_name, designation, gender, phone, email, joining_date)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            [$sysUid, $fullName, $designation ?: null, $genderVal,
             $phone ?: null, $email ?: null, $joiningDate ?: null]
        );

        // Handle optional photo on add
        if (!empty($_FILES['photo']['tmp_name']) && $_FILES['photo']['error'] === UPLOAD_ERR_OK) {
            $file    = $_FILES['photo'];
            $allowed = ['image/jpeg','image/png','image/gif','image/webp'];
            $finfo   = finfo_open(FILEINFO_MIME_TYPE);
            $mime    = finfo_file($finfo, $file['tmp_name']);
            finfo_close($finfo);
            if (in_array($mime, $allowed) && $file['size'] <= 3*1024*1024) {
                $extMap = ['image/jpeg'=>'jpg','image/png'=>'png','image/gif'=>'gif','image/webp'=>'webp'];
                $dir    = __DIR__ . '/../../uploads/teacher/photos/';
                if (!is_dir($dir)) mkdir($dir, 0755, true);
                $dest   = $dir . $sysUid . '.' . $extMap[$mime];
                $path   = 'uploads/teacher/photos/' . $sysUid . '.' . $extMap[$mime];
                if (move_uploaded_file($file['tmp_name'], $dest)) {
                    dbQuery("UPDATE teachers SET photo_path=? WHERE sys_uid=?", [$path, $sysUid]);
                }
            }
        }

        db()->commit();

        log_activity($_SESSION['ems_uid'], 'add_teacher', 'teachers', $sysUid,
            ['name' => $fullName, 'username' => $username]);

        // Return fresh teacher row (includes photo_path if uploaded)
        $teacher = dbQuery(
            "SELECT t.*, su.username, su.is_active, su.last_login,
                    0 AS routine_count
             FROM teachers t JOIN system_users su ON su.sys_uid=t.sys_uid
             WHERE t.sys_uid=?", [$sysUid]
        )->fetch();

        ok(['teacher' => $teacher, 'msg' => "\"$fullName\" added successfully."]);
    } catch (Throwable $e) {
        db()->rollBack();
        error_log('EMS add_teacher: ' . $e->getMessage());
        fail('Database error. Please try again.');
    }
}

// ── EDIT teacher ──────────────────────────────────────────────────
if ($action === 'edit') {
    $uid         = trim($_POST['sys_uid']      ?? '');
    $fullName    = trim($_POST['full_name']    ?? '');
    $designation = trim($_POST['designation']  ?? '');
    $phone       = trim($_POST['phone']        ?? '');
    $email       = trim($_POST['email']        ?? '');
    $joiningDate = trim($_POST['joining_date'] ?? '');

    if (empty($uid))      fail('Invalid teacher.');
    if (empty($fullName)) fail('Full name is required.');
    if ($joiningDate && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $joiningDate)) fail('Invalid joining date.');

    $exists = sv("SELECT COUNT(*) FROM teachers WHERE sys_uid=?", [$uid]);
    if (!$exists) fail('Teacher not found.');

    try {
        dbQuery(
            "UPDATE teachers SET full_name=?, designation=?, phone=?, email=?, joining_date=?
             WHERE sys_uid=?",
            [$fullName, $designation ?: null, $phone ?: null,
             $email ?: null, $joiningDate ?: null, $uid]
        );

        log_activity($_SESSION['ems_uid'], 'edit_teacher', 'teachers', $uid, ['name' => $fullName]);

        ok(['sys_uid' => $uid, 'full_name' => $fullName,
            'designation' => $designation, 'phone' => $phone,
            'email' => $email, 'joining_date' => $joiningDate,
            'msg' => "\"$fullName\" updated successfully."]);
    } catch (Throwable $e) {
        error_log('EMS edit_teacher: ' . $e->getMessage());
        fail('Failed to update. Please try again.');
    }
}

// ── TOGGLE active ─────────────────────────────────────────────────
if ($action === 'toggle') {
    $uid = trim($_POST['sys_uid'] ?? '');
    if (empty($uid)) fail('Invalid teacher.');

    $current = (int)(sv("SELECT is_active FROM system_users WHERE sys_uid=? AND role='teacher'", [$uid]) ?? -1);
    if ($current === -1) fail('Teacher not found.');

    $new = $current ? 0 : 1;
    dbQuery("UPDATE system_users SET is_active=? WHERE sys_uid=?", [$new, $uid]);

    $name = (string)(sv("SELECT full_name FROM teachers WHERE sys_uid=?", [$uid]) ?? '');
    log_activity($_SESSION['ems_uid'], 'toggle_teacher', 'teachers', $uid,
        ['name' => $name, 'active' => $new]);

    ok(['sys_uid' => $uid, 'is_active' => $new,
        'msg' => "\"$name\" " . ($new ? 'activated.' : 'deactivated.')]);
}

// ── RESET PASSWORD ────────────────────────────────────────────────
if ($action === 'reset_password') {
    $uid      = trim($_POST['sys_uid']      ?? '');
    $password = trim($_POST['new_password'] ?? '');

    if (empty($uid))           fail('Invalid teacher.');
    if (strlen($password) < 6) fail('Password must be at least 6 characters.');

    $exists = sv("SELECT COUNT(*) FROM system_users WHERE sys_uid=? AND role='teacher'", [$uid]);
    if (!$exists) fail('Teacher not found.');

    $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    dbQuery("UPDATE system_users SET password_hash=? WHERE sys_uid=?", [$hash, $uid]);

    $name = (string)(sv("SELECT full_name FROM teachers WHERE sys_uid=?", [$uid]) ?? '');
    log_activity($_SESSION['ems_uid'], 'reset_password', 'teachers', $uid, ['name' => $name]);

    ok(['msg' => "Password reset for \"$name\" successfully."]);
}

// ── DELETE teacher ────────────────────────────────────────────────
if ($action === 'delete') {
    $uid = trim($_POST['sys_uid'] ?? '');
    if (empty($uid)) fail('Invalid teacher.');

    // Block if assigned to any routine slots
    $inRoutine = (int)(sv("SELECT COUNT(*) FROM class_routine WHERE teacher_uid=?", [$uid]) ?? 0);
    if ($inRoutine > 0) {
        fail("Cannot delete: teacher is assigned to $inRoutine routine slot(s). Remove those assignments first.");
    }

    $teacher = dbQuery("SELECT full_name, photo_path FROM teachers WHERE sys_uid=?", [$uid])->fetch();
    if (!$teacher) fail('Teacher not found.');
    $name = $teacher['full_name'];

    try {
        dbQuery("DELETE FROM system_users WHERE sys_uid=? AND role='teacher'", [$uid]); // cascades to teachers
    } catch (Throwable $e) {
        error_log('EMS delete_teacher: ' . $e->getMessage());
        fail("\"$name\" has saved attendance or marks, so the account can not be deleted. Deactivate it instead.");
    }
    // The photo goes only after the teacher is really deleted.
    if ($teacher['photo_path']) {
        $absPath = EMS_ROOT . '/uploads/teacher/photos/' . basename($teacher['photo_path']);
        if (is_file($absPath)) @unlink($absPath);
    }
    log_activity($_SESSION['ems_uid'], 'delete_teacher', 'teachers', $uid, ['name' => $name]);

    ok(['sys_uid' => $uid, 'msg' => "\"$name\" deleted successfully."]);
}

// ── UPLOAD PHOTO ──────────────────────────────────────────────────
if ($action === 'upload_photo') {
    $uid  = trim($_POST['sys_uid'] ?? '');
    $file = $_FILES['photo'] ?? null;

    if (empty($uid))  fail('Invalid teacher.');
    if (!$file || $file['error'] !== UPLOAD_ERR_OK) fail('No file uploaded or upload error.');
    if ($file['size'] > 3 * 1024 * 1024) fail('Photo must be under 3MB.');

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime  = $finfo->file($file['tmp_name']);
    $allowed = ['image/jpeg','image/jpg','image/png','image/webp'];
    if (!in_array($mime, $allowed)) fail('Photo must be JPG, PNG, or WebP.');

    $ext     = ['image/png' => 'png', 'image/webp' => 'webp'][$mime] ?? 'jpg'; // from the real file type, never the name
    $destDir = __DIR__ . '/../../uploads/teacher/photos/';
    if (!is_dir($destDir)) mkdir($destDir, 0755, true);

    // Remove old photo
    $oldPath = sv("SELECT photo_path FROM teachers WHERE sys_uid=?", [$uid]);
    if ($oldPath) { $abs = __DIR__ . '/../../' . $oldPath; if (file_exists($abs)) @unlink($abs); }

    $destFile  = $destDir . $uid . '.' . $ext;
    $photoPath = 'uploads/teacher/photos/' . $uid . '.' . $ext;

    if (!move_uploaded_file($file['tmp_name'], $destFile)) fail('Failed to save photo. Check folder permissions.');

    dbQuery("UPDATE teachers SET photo_path=? WHERE sys_uid=?", [$photoPath, $uid]);
    log_activity($_SESSION['ems_uid'], 'upload_photo', 'teachers', $uid, []);

    ok(['photo_path' => $photoPath, 'msg' => 'Photo updated successfully.']);
}

// ── FULL EDIT teacher (diff-only + optional photo) ────────────────
if ($action === 'full_edit_teacher') {
    $uid      = trim($_POST['sys_uid']   ?? '');
    $fullName = trim($_POST['full_name'] ?? '');
    if (empty($uid))      fail('Invalid teacher.');
    if (empty($fullName)) fail('Full name is required.');

    $current = dbQuery(
        "SELECT t.full_name, t.designation, t.gender, t.phone, t.email, t.joining_date, t.photo_path,
                su.username
         FROM teachers t
         JOIN system_users su ON su.sys_uid = t.sys_uid
         WHERE t.sys_uid=?", [$uid]
    )->fetch();
    if (!$current) fail('Teacher not found.');

    $changedFields = json_decode($_POST['changed_fields'] ?? '[]', true);
    if (!is_array($changedFields)) $changedFields = [];

    $allFields = [
        'full_name'    => 'full_name',
        'designation'  => 'designation',
        'gender'       => 'gender',
        'phone'        => 'phone',
        'email'        => 'email',
        'joining_date' => 'joining_date',
    ];

    $setCols    = [];
    $setVals    = [];
    $logChanges = [];

    foreach ($allFields as $col => $postKey) {
        if (!in_array($col, $changedFields)) continue;
        $newVal     = isset($_POST[$postKey]) ? trim($_POST[$postKey]) : null;
        if ($col === 'gender') {
            $newVal = in_array($newVal, ['male','female']) ? $newVal : null;
        }
        $setCols[]  = "$col=?";
        $setVals[]  = ($newVal === '') ? null : $newVal;
        $logChanges[$col] = ['from' => $current[$col], 'to' => ($newVal === '') ? null : $newVal];
    }

    // Username lives in system_users, not teachers — handle separately
    $newUsername = null;
    if (in_array('username', $changedFields)) {
        $newUsername = trim($_POST['username'] ?? '');
        if (empty($newUsername)) fail('Username is required.');
        if (strlen($newUsername) > 60) fail('Username too long (max 60 characters).');
        if (!preg_match('/^[a-zA-Z0-9._\-]+$/', $newUsername)) fail('Username may only contain letters, numbers, dots, hyphens, underscores.');

        if ($newUsername !== $current['username']) {
            $dupUser = sv("SELECT COUNT(*) FROM system_users WHERE username=? AND sys_uid<>?", [$newUsername, $uid]);
            if ($dupUser > 0) fail("Username \"$newUsername\" is already taken.");
        }
        $logChanges['username'] = ['from' => $current['username'], 'to' => $newUsername];
    }

    // Photo upload
    $photoPath = null;
    if (!empty($_FILES['photo']['tmp_name']) && $_FILES['photo']['error'] === UPLOAD_ERR_OK) {
        $file    = $_FILES['photo'];
        $allowed = ['image/jpeg','image/png','image/gif','image/webp'];
        $finfo   = finfo_open(FILEINFO_MIME_TYPE);
        $mime    = finfo_file($finfo, $file['tmp_name']);
        finfo_close($finfo);

        if (!in_array($mime, $allowed)) fail('Invalid image type. Use JPG, PNG, GIF, or WebP.');
        if ($file['size'] > 3*1024*1024) fail('Photo must be under 3 MB.');

        $extMap   = ['image/jpeg'=>'jpg','image/png'=>'png','image/gif'=>'gif','image/webp'=>'webp'];
        $dir      = __DIR__ . '/../../uploads/teacher/photos/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $filename = $uid . '.' . $extMap[$mime];
        $dest     = $dir . $filename;

        if ($current['photo_path'] && file_exists(__DIR__ . '/../../' . $current['photo_path'])) {
            @unlink(__DIR__ . '/../../' . $current['photo_path']);
        }

        if (!move_uploaded_file($file['tmp_name'], $dest)) fail('Failed to save photo. Check server write permissions.');
        $photoPath  = 'uploads/teacher/photos/' . $filename;
        $setCols[]  = 'photo_path=?';
        $setVals[]  = $photoPath;
        $logChanges['photo_path'] = ['from' => $current['photo_path'], 'to' => $photoPath];
    }

    if (empty($setCols) && $newUsername === null) fail('No changes detected.');

    try {
        db()->beginTransaction();

        if (!empty($setCols)) {
            $setVals[] = $uid;
            dbQuery("UPDATE teachers SET " . implode(', ', $setCols) . " WHERE sys_uid=?", $setVals);
        }
        if ($newUsername !== null) {
            dbQuery("UPDATE system_users SET username=? WHERE sys_uid=?", [$newUsername, $uid]);
        }

        db()->commit();
    } catch (Throwable $e) {
        db()->rollBack();
        error_log('EMS full_edit_teacher: ' . $e->getMessage());
        fail('Database error. Please try again.');
    }

    $humanFields = [
        'full_name'   =>'Name','designation'=>'Designation','gender'=>'Gender','phone'=>'Phone',
        'email'       =>'Email','joining_date'=>'Joining Date','photo_path'=>'Photo','username'=>'Username',
    ];
    $changedHuman = array_map(fn($k) => $humanFields[$k] ?? $k, array_keys($logChanges));

    log_activity($_SESSION['ems_uid'], 'edit_teacher', 'teachers', $uid, [
        'name'    => $fullName,
        'changed' => $changedHuman,
        'details' => $logChanges,
    ]);

    ok(['msg' => 'Updated ' . implode(', ', $changedHuman) . ' for "' . $fullName . '".', 'photo_path' => $photoPath, 'username' => $newUsername]);
}

fail('Unknown action.');