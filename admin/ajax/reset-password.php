<?php
/**
 * EMS Admin — Reset Passwords AJAX Handler  (admin/ajax/reset-password.php)
 *
 * A unified password reset hub across all three roles (student/teacher/admin).
 *
 * Actions:
 *   fetch_users      — unified searchable list across students/teachers/admins
 *   get_user         — single user detail (for the confirm panel)
 *   reset_password   — set a new password for any role
 *   generate_password— easy to read random password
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
$actorUid = $_SESSION['ems_uid'];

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
function rows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$action = trim($_POST['action'] ?? '');

/* ── Password that is easy to read, say and type: two words and three digits, like MangoRiver482 ── */
function generateEasyPassword(): string {
    $words = ['Mango','River','Lemon','Tiger','Cloud','Paddy','Lotus','Eagle','Green','Honey','Candle','Garden','Rocket','Silver','Banana','Pencil','Window',
              'Orange','Flower','Yellow','Market','Bridge','Winter','Summer','Monsoon','Forest','Island','Planet','Rabbit','Kitten','Butter','Ginger','Papaya',
              'Potato','Tomato','Carrot','Ribbon','Basket','Hammer','Ladder','Marble','Violet','Purple','Golden','Simple','Bright','Happy','Quick','Brave','Clever'];
    return $words[random_int(0, count($words) - 1)] . $words[random_int(0, count($words) - 1)] . random_int(200, 999);
}

// ═══════════════════════════════════════════════════════════════
// ACTION: generate_password
// Returns a fresh random password for the form to prefill
// ═══════════════════════════════════════════════════════════════
if ($action === 'generate_password') {
    ok(['password' => generateEasyPassword()]);
}

// ── One list row, the same shape for every role ──────────────────
const USER_SQL = [
    // One class per student: the running one, else the newest.
    'student' => "SELECT s.sys_uid, s.full_name, s.gender, s.photo_path, s.student_id AS identifier, su.username, su.is_active, su.last_login,
                         c.label AS class_label, g.group_name, sess.label AS session_label, e.roll_number, 'student' AS role
                  FROM students s
                  JOIN system_users su ON su.sys_uid = s.sys_uid AND su.role = 'student'
                  LEFT JOIN enrollments e ON e.enrollment_id = (
                      SELECT x.enrollment_id FROM enrollments x JOIN sessions xs ON xs.session_id = x.session_id
                      WHERE x.sys_uid = s.sys_uid /*PICK*/
                      ORDER BY xs.is_current DESC, x.status = 'active' DESC, xs.session_year DESC, x.enrollment_id DESC LIMIT 1)
                  LEFT JOIN classes c ON c.class_id = e.class_id
                  LEFT JOIN `groups` g ON g.group_id = e.group_id
                  LEFT JOIN sessions sess ON sess.session_id = e.session_id",
    'teacher' => "SELECT t.sys_uid, t.full_name, t.gender, t.photo_path, su.username AS identifier, su.username, su.is_active, su.last_login,
                         t.designation AS class_label, NULL AS group_name, NULL AS session_label, NULL AS roll_number, 'teacher' AS role
                  FROM teachers t
                  JOIN system_users su ON su.sys_uid = t.sys_uid AND su.role = 'teacher'",
    'admin'   => "SELECT su.sys_uid, su.username AS full_name, NULL AS gender, NULL AS photo_path, su.username AS identifier, su.username, su.is_active, su.last_login,
                         'Administrator' AS class_label, NULL AS group_name, NULL AS session_label, NULL AS roll_number, 'admin' AS role
                  FROM system_users su",
];

/** Everyone of one role who matches the filters. */
function findUsers(string $role, int $sessionId, int $classId, string $status, string $search): array {
    $where = ['1=1']; $params = []; $pick = '';
    if ($role === 'student') {
        if ($sessionId > 0) { $pick .= ' AND x.session_id = ?'; $params[] = $sessionId; }
        if ($classId   > 0) { $pick .= ' AND x.class_id = ?';   $params[] = $classId; }
        if ($pick) $where[] = 'e.enrollment_id IS NOT NULL';
    }
    if ($role === 'admin') $where[] = "su.role = 'admin'";
    if ($status !== '') { $where[] = 'su.is_active = ?'; $params[] = (int)$status; }
    if ($search !== '') {
        $fields = ['student' => ['s.full_name', 's.student_id', 'su.username'], 'teacher' => ['t.full_name', 'su.username', 't.designation'], 'admin' => ['su.username']][$role];
        $where[] = '(' . implode(' OR ', array_map(fn($f) => "$f LIKE ?", $fields)) . ')';
        foreach ($fields as $_) $params[] = '%' . $search . '%';
    }
    $order = ['student' => 'c.class_num, e.roll_number IS NULL, e.roll_number, s.full_name', 'teacher' => 't.full_name', 'admin' => 'su.username'][$role];
    return dbQuery(str_replace('/*PICK*/', $pick, USER_SQL[$role]) . ' WHERE ' . implode(' AND ', $where) . " ORDER BY $order", $params)->fetchAll();
}

// ═══════════════════════════════════════════════════════════════
// ACTION: fetch_users
// One role's list, and how many people every role has with the same search and status
// ═══════════════════════════════════════════════════════════════
if ($action === 'fetch_users') {
    $role      = trim($_POST['role']       ?? '');
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $search    = trim($_POST['search']      ?? '');
    $statusF   = trim($_POST['status']      ?? ''); // '', '1' active, '0' inactive
    if (!isset(USER_SQL[$role])) fail('Invalid role.');

    try {
        $lists = [];
        foreach (array_keys(USER_SQL) as $r) $lists[$r] = findUsers($r, $sessionId, $classId, $statusF, $search);
        ok(['users' => $lists[$role], 'counts' => array_map('count', $lists)]);
    } catch (Throwable $e) {
        error_log('EMS reset-password fetch_users: ' . $e->getMessage());
        fail('Failed to load users.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: get_user
// Single user detail — used right before showing the reset panel
// ═══════════════════════════════════════════════════════════════
if ($action === 'get_user') {
    $uid  = trim($_POST['sys_uid'] ?? '');
    $role = trim($_POST['role']    ?? '');
    if ($uid === '' || !isset(USER_SQL[$role])) fail('Invalid user.');

    try {
        $user = dbQuery(USER_SQL[$role] . " WHERE su.sys_uid = ? AND su.role = ?", [$uid, $role])->fetch();
        if (!$user) fail('User not found.');

        // Recent login history (last 5) for context
        $logins = rows(
            "SELECT login_at, ip_address, device_type, location, success
             FROM login_logs WHERE sys_uid=? ORDER BY login_at DESC LIMIT 5",
            [$uid]
        );

        ok(['user' => $user, 'recent_logins' => $logins]);
    } catch (Throwable $e) {
        error_log('EMS reset-password get_user: ' . $e->getMessage());
        fail('Failed to load user.');
    }
}

// ═══════════════════════════════════════════════════════════════
// ACTION: reset_password
// Sets a new bcrypt password hash for the given user (any role)
// ═══════════════════════════════════════════════════════════════
if ($action === 'reset_password') {
    $uid      = trim($_POST['sys_uid']      ?? '');
    $role     = trim($_POST['role']         ?? '');
    $password = (string)($_POST['new_password'] ?? '');

    if (empty($uid))  fail('Invalid user.');
    if (!in_array($role, ['student','teacher','admin'], true)) fail('Invalid role.');
    if (strlen($password) < 6)   fail('Password must be at least 6 characters.');
    if (strlen($password) > 72)  fail('Password is too long (max 72 characters).');
    if ($password !== trim($password)) fail('The password can not start or end with a space.');

    $exists = (int)(sv("SELECT COUNT(*) FROM system_users WHERE sys_uid=? AND role=?", [$uid, $role]) ?? 0);
    if (!$exists) fail('User not found or role mismatch.');

    try {
        $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
        dbQuery("UPDATE system_users SET password_hash=? WHERE sys_uid=?", [$hash, $uid]);

        // Resolve a display name for the log + response
        $name = '';
        if ($role === 'student') {
            $name = (string)(sv("SELECT full_name FROM students WHERE sys_uid=?", [$uid]) ?? '');
        } elseif ($role === 'teacher') {
            $name = (string)(sv("SELECT full_name FROM teachers WHERE sys_uid=?", [$uid]) ?? '');
        } else {
            $name = (string)(sv("SELECT username FROM system_users WHERE sys_uid=?", [$uid]) ?? 'Admin');
        }

        log_activity($actorUid, 'reset_password', $role . 's', $uid, ['name' => $name]);

        $selfReset = ($uid === $actorUid);

        ok([
            'msg'        => 'New password saved for ' . $name . '.',
            'self_reset' => $selfReset,
        ]);
    } catch (Throwable $e) {
        error_log('EMS reset_password: ' . $e->getMessage());
        fail('Failed to reset password. Please try again.');
    }
}

fail('Unknown action.');