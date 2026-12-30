<?php
/**
 * EMS Admin — Students AJAX Handler
 * Handles: fetch, toggle-active, reset-password, quick-edit (basic info)
 * Admission is handled by admission.php (dedicated page)
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/enrollments.php';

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
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}

$action = trim($_POST['action'] ?? '');

// ── FETCH students list ───────────────────────────────────────────
if ($action === 'fetch') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $groupId   = (int)($_POST['group_id']   ?? 0);
    $status    = trim($_POST['status']      ?? '');
    $search    = trim($_POST['search']      ?? '');

    $where  = ['1=1'];
    $params = [];

    if ($sessionId > 0) { $where[] = 'e.session_id = ?'; $params[] = $sessionId; }
    // All sessions: show every student once, with the newest class.
    else { $where[] = '(e.enrollment_id IS NULL OR e.enrollment_id = (SELECT e2.enrollment_id FROM enrollments e2 JOIN sessions s2 ON s2.session_id = e2.session_id
                        WHERE e2.sys_uid = s.sys_uid ORDER BY s2.session_year DESC, e2.enrollment_id DESC LIMIT 1))'; }
    if ($classId   > 0) { $where[] = 'e.class_id   = ?'; $params[] = $classId; }
    if ($groupId   > 0) { $where[] = 'e.group_id   = ?'; $params[] = $groupId; }
    if ($status !== '')  { $where[] = 'su.is_active  = ?'; $params[] = (int)$status; }
    if ($search !== '') {
        $where[]  = '(s.full_name LIKE ? OR s.student_id LIKE ? OR s.phone LIKE ?)';
        $like     = '%' . $search . '%';
        $params   = array_merge($params, [$like, $like, $like]);
    }

    $sql = "SELECT
                s.sys_uid, s.student_id, s.full_name, s.gender,
                s.date_of_birth, s.phone, s.phone2, s.email,
                s.father_name, s.mother_name, s.address,
                s.photo_path, s.ssc_batch,
                su.is_active, su.last_login,
                e.enrollment_id, e.class_id, e.session_id, e.group_id,
                e.status AS enrollment_status, e.roll_number, e.admitted_at,
                c.class_num, c.label AS class_label,
                g.group_name,
                sess.session_year, sess.label AS session_label
            FROM students s
            JOIN system_users su ON su.sys_uid = s.sys_uid
            LEFT JOIN enrollments e ON e.sys_uid = s.sys_uid
            LEFT JOIN classes c ON c.class_id = e.class_id
            LEFT JOIN `groups` g ON g.group_id = e.group_id
            LEFT JOIN sessions sess ON sess.session_id = e.session_id
            WHERE " . implode(' AND ', $where) . "
            ORDER BY c.class_num, e.roll_number IS NULL, e.roll_number, s.full_name";

    try {
        $rows = dbQuery($sql, $params)->fetchAll();
        ok(['students' => $rows, 'count' => count($rows)]);
    } catch (Throwable $e) {
        error_log('EMS students fetch: ' . $e->getMessage());
        fail('Failed to fetch students.');
    }
}

// ── TOGGLE active/inactive ────────────────────────────────────────
if ($action === 'toggle') {
    $uid = trim($_POST['sys_uid'] ?? '');
    if (empty($uid)) fail('Invalid student.');

    $current = (int)(sv("SELECT is_active FROM system_users WHERE sys_uid=? AND role='student'", [$uid]) ?? -1);
    if ($current === -1) fail('Student not found.');

    $newVal = $current ? 0 : 1;
    dbQuery("UPDATE system_users SET is_active=? WHERE sys_uid=?", [$newVal, $uid]);

    $name = (string)(sv("SELECT full_name FROM students WHERE sys_uid=?", [$uid]) ?? '');
    log_activity($_SESSION['ems_uid'], 'toggle_student', 'students', $uid,
        ['name' => $name, 'active' => $newVal]);

    ok([
        'sys_uid'   => $uid,
        'is_active' => $newVal,
        'msg'       => '"' . $name . '" ' . ($newVal ? 'activated.' : 'deactivated.'),
    ]);
}

// ── RESET PASSWORD ────────────────────────────────────────────────
if ($action === 'reset_password') {
    $uid      = trim($_POST['sys_uid']      ?? '');
    $password = trim($_POST['new_password'] ?? '');

    if (empty($uid))      fail('Invalid student.');
    if (strlen($password) < 6) fail('Password must be at least 6 characters.');

    $exists = (int)(sv("SELECT COUNT(*) FROM system_users WHERE sys_uid=? AND role='student'", [$uid]) ?? 0);
    if (!$exists) fail('Student not found.');

    $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    dbQuery("UPDATE system_users SET password_hash=? WHERE sys_uid=?", [$hash, $uid]);

    $name = (string)(sv("SELECT full_name FROM students WHERE sys_uid=?", [$uid]) ?? '');
    log_activity($_SESSION['ems_uid'], 'reset_password', 'students', $uid, ['name' => $name]);

    ok(['msg' => 'Password reset for "' . $name . '" successfully.']);
}

// ── FETCH single student (for profile view) ───────────────────────
if ($action === 'get_student') {
    $uid = trim($_POST['sys_uid'] ?? '');
    if (empty($uid)) fail('Invalid student.');

    try {
        $student = dbQuery(
            "SELECT s.*, su.is_active, su.last_login, su.username
             FROM students s
             JOIN system_users su ON su.sys_uid = s.sys_uid
             WHERE s.sys_uid = ?",
            [$uid]
        )->fetch();

        if (!$student) fail('Student not found.');

        // All enrollments with class/group/session info
        $enrollments = dbQuery(
            "SELECT e.*, c.class_num, c.label AS class_label,
                    g.group_name, sess.session_year, sess.label AS session_label,
                    sess.is_current,
                    ms.subject_name AS main_subject_name,
                    fs.subject_name AS fourth_subject_name
             FROM enrollments e
             JOIN classes c ON c.class_id = e.class_id
             JOIN sessions sess ON sess.session_id = e.session_id
             LEFT JOIN `groups` g ON g.group_id = e.group_id
             LEFT JOIN subjects ms ON ms.subject_id = e.main_subject_id
             LEFT JOIN subjects fs ON fs.subject_id = e.fourth_subject_id
             WHERE e.sys_uid = ?
             ORDER BY sess.session_year DESC",
            [$uid]
        )->fetchAll();

        ok(['student' => $student, 'enrollments' => $enrollments]);
    } catch (Throwable $e) {
        error_log('EMS get_student: ' . $e->getMessage());
        fail('Failed to fetch student data.');
    }
}

// ── FULL EDIT student info + optional photo ───────────────────────
if ($action === 'full_edit') {
    $uid = trim($_POST['sys_uid'] ?? '');
    if (empty($uid)) fail('Invalid student.');

    // Fetch current student record for diff
    $current = dbQuery(
        "SELECT full_name, student_id, gender, date_of_birth, ssc_batch,
                phone, phone2, email, father_name, mother_name, address, photo_path
         FROM students WHERE sys_uid=?",
        [$uid]
    )->fetch();
    if (!$current) fail('Student not found.');

    // Required fields (always sent)
    $fullName  = trim($_POST['full_name']  ?? '');
    $studentId = trim($_POST['student_id'] ?? '');
    if (empty($fullName))  fail('Full name is required.');
    if (empty($studentId)) fail('Student ID is required.');
    if (sv("SELECT 1 FROM students WHERE student_id = ? AND sys_uid <> ?", [$studentId, $uid])
        || sv("SELECT 1 FROM system_users WHERE username = ? AND sys_uid <> ?", [$studentId, $uid])) fail('Another student already has this Student ID.');

    // List of changed text fields sent from frontend
    $changedFields = json_decode($_POST['changed_fields'] ?? '[]', true);
    if (!is_array($changedFields)) $changedFields = [];

    // Map of all possible text columns → POST keys
    $allFields = [
        'full_name'     => 'full_name',
        'student_id'    => 'student_id',
        'gender'        => 'gender',
        'date_of_birth' => 'date_of_birth',
        'ssc_batch'     => 'ssc_batch',
        'phone'         => 'phone',
        'phone2'        => 'phone2',
        'email'         => 'email',
        'father_name'   => 'father_name',
        'mother_name'   => 'mother_name',
        'address'       => 'address',
    ];

    // Build update SET clause — only changed fields
    $setCols   = [];
    $setVals   = [];
    $logChanges = [];

    foreach ($allFields as $col => $postKey) {
        if (!in_array($col, $changedFields)) continue;
        $newVal = isset($_POST[$postKey]) ? trim($_POST[$postKey]) : null;
        $oldVal = $current[$col];
        $setCols[] = "$col=?";
        $setVals[] = ($newVal === '') ? null : $newVal;
        $logChanges[$col] = ['from' => $oldVal, 'to' => ($newVal === '') ? null : $newVal];
    }

    // Handle photo upload
    $photoPath = null;
    if (!empty($_FILES['photo']['tmp_name']) && $_FILES['photo']['error'] === UPLOAD_ERR_OK) {
        $file    = $_FILES['photo'];
        $imageInfo = @getimagesize($file['tmp_name']);
        
        if (!$imageInfo) {
            fail('Invalid image file.');
        }
        
        $mime = $imageInfo['mime'];
        
        $allowed = [
            'image/jpeg',
            'image/png',
            'image/gif',
            'image/webp'
        ];
        
        if (!in_array($mime, $allowed)) {
            fail('Invalid image type. Use JPG, PNG, GIF, or WebP.');
        }
        if ($file['size'] > 3 * 1024 * 1024) fail('Photo must be under 3 MB.');

        $extMap   = ['image/jpeg'=>'jpg','image/png'=>'png','image/gif'=>'gif','image/webp'=>'webp'];
        $ext      = $extMap[$mime];
        $dir      = __DIR__ . '/../../uploads/student/photos/';
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $filename = $uid . '.' . $ext;
        $dest     = $dir . $filename;

        // Delete old photo (any extension) to avoid orphaned files
        if ($current['photo_path'] && file_exists(__DIR__ . '/../../' . $current['photo_path'])) {
            @unlink(__DIR__ . '/../../' . $current['photo_path']);
        }

        if (!move_uploaded_file($file['tmp_name'], $dest)) fail('Failed to save photo. Check server write permissions.');
        $photoPath = 'uploads/student/photos/' . $filename;
        $setCols[] = 'photo_path=?';
        $setVals[] = $photoPath;
        $logChanges['photo_path'] = ['from' => $current['photo_path'], 'to' => $photoPath];
    }

    // Nothing to update?
    if (empty($setCols)) fail('No changes detected.');

    // Run update
    $setVals[] = $uid;
    try {
        dbQuery("UPDATE students SET " . implode(', ', $setCols) . " WHERE sys_uid=?", $setVals);
        // Students log in with their Student ID, so the login name follows it.
        if (isset($logChanges['student_id'])) dbQuery("UPDATE system_users SET username=? WHERE sys_uid=? AND username=?", [$studentId, $uid, $current['student_id']]);
    } catch (Throwable $e) {
        error_log('EMS full_edit student: ' . $e->getMessage());
        fail('Could not save. Please check the dates and numbers and try again.');
    }

    // Descriptive activity log
    $changedLabels = array_keys($logChanges);
    $humanFields   = [
        'full_name'=>'Name','student_id'=>'Student ID','gender'=>'Gender',
        'date_of_birth'=>'Date of Birth','ssc_batch'=>'SSC Batch',
        'phone'=>'Phone','phone2'=>'Phone 2','email'=>'Email',
        'father_name'=>"Father's Name",'mother_name'=>"Mother's Name",
        'address'=>'Address','photo_path'=>'Photo',
    ];
    $changedHuman = array_map(fn($k) => $humanFields[$k] ?? $k, $changedLabels);

    log_activity($_SESSION['ems_uid'], 'edit_student', 'students', $uid, [
        'name'    => $fullName,
        'changed' => $changedHuman,
        'details' => $logChanges,
    ]);

    $changedStr = implode(', ', $changedHuman);
    ok(['msg' => 'Updated ' . $changedStr . ' for "' . $fullName . '".', 'photo_path' => $photoPath]);
}


// ── COUNT serial for Student ID preview (admission page) ─────────
if ($action === 'count_serial') {
    $classId   = (int)($_POST['class_id']   ?? 0);
    $sessionId = (int)($_POST['session_id'] ?? 0);

    if ($classId < 1 || $sessionId < 1) fail('Invalid class or session.');

    ok(['serial' => enrollment_next_roll($classId, $sessionId) - 1]);
}

// ── GET CHOICE SUBJECTS for admission page (Main/4th/Eliminate) ──
if ($action === 'get_choice_subjects') {
    $classId = (int)($_POST['class_id'] ?? 0);
    $groupId = (int)($_POST['group_id'] ?? 0);

    if ($classId < 1 || $groupId < 1) fail('Invalid class or group.');

    try {
        ok(enrollment_choice_subjects($classId, $groupId));
    } catch (Throwable $e) {
        error_log('EMS get_choice_subjects: ' . $e->getMessage());
        fail('Failed to load subjects.');
    }
}

// ── CHANGE roll, group, subjects or status of one class record ────
if ($action === 'save_enrollment') {
    $id  = (int)($_POST['enrollment_id'] ?? 0);
    $en  = dbQuery("SELECT e.*, c.class_num, c.label AS class_label, s.full_name FROM enrollments e
                    JOIN classes c ON c.class_id = e.class_id JOIN students s ON s.sys_uid = e.sys_uid WHERE e.enrollment_id = ?", [$id])->fetch();
    if (!$en || !in_array($en['status'], ['active', 'left'], true)) fail('This class record can not be changed.');

    $roll   = (int)($_POST['roll_number'] ?? 0);
    $status = ($_POST['status'] ?? '') === 'left' ? 'left' : 'active';
    if ($roll < 1) fail('Please enter a roll number.');
    $other = sv("SELECT s.full_name FROM enrollments e JOIN students s ON s.sys_uid = e.sys_uid
                 WHERE e.class_id = ? AND e.session_id = ? AND e.roll_number = ? AND e.enrollment_id <> ? AND e.status <> 'left' LIMIT 1",
        [$en['class_id'], $en['session_id'], $roll, $id]);
    if ($other && $status === 'active') fail("Roll $roll already belongs to $other.");

    $c = enrollment_check_choices((int)$en['class_id'], (int)$en['class_num'], (int)($_POST['group_id'] ?? 0),
        (int)($_POST['main_subject_id'] ?? 0), (int)($_POST['fourth_subject_id'] ?? 0), (int)($_POST['eliminated_subject_id'] ?? 0));
    if (is_string($c)) fail('Please ' . $c);

    try {
        dbQuery("UPDATE enrollments SET roll_number=?, status=?, group_id=?, main_subject_id=?, fourth_subject_id=?, eliminated_subject_id=? WHERE enrollment_id=?",
            [$roll, $status, $c['group_id'], $c['main'], $c['fourth'], $c['elim'], $id]);
    } catch (Throwable $e) {
        error_log('EMS save_enrollment: ' . $e->getMessage());
        fail('Could not save. Please try again.');
    }
    log_activity($_SESSION['ems_uid'], 'edit_student', 'students', $en['sys_uid'],
        ['name' => $en['full_name'], 'changed' => ['Class details'], 'details' => ['roll_number' => ['from' => $en['roll_number'], 'to' => $roll], 'status' => ['from' => $en['status'], 'to' => $status]]]);
    ok(['msg' => 'Class details of "' . $en['full_name'] . '" were saved.']);
}

if ($action === 'quick_edit') {
    $uid    = trim($_POST['sys_uid']     ?? '');
    $phone  = trim($_POST['phone']       ?? '');
    $phone2 = trim($_POST['phone2']      ?? '');
    $email  = trim($_POST['email']       ?? '');
    $addr   = trim($_POST['address']     ?? '');

    if (empty($uid)) fail('Invalid student.');

    $exists = (int)(sv("SELECT COUNT(*) FROM students WHERE sys_uid=?", [$uid]) ?? 0);
    if (!$exists) fail('Student not found.');

    dbQuery(
        "UPDATE students SET phone=?, phone2=?, email=?, address=? WHERE sys_uid=?",
        [$phone ?: null, $phone2 ?: null, $email ?: null, $addr ?: null, $uid]
    );

    $name = (string)(sv("SELECT full_name FROM students WHERE sys_uid=?", [$uid]) ?? '');
    log_activity($_SESSION['ems_uid'], 'edit_student', 'students', $uid, ['name' => $name]);

    ok(['msg' => 'Contact info updated for "' . $name . '".']);
}

fail('Unknown action.');