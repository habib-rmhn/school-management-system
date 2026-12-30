<?php
/**
 * EMS Admin — Payments AJAX Handler  (admin/ajax/payments.php)
 *
 * Actions:
 *   fetch_students         — students for a session/class/group with due summary
 *   fetch_student_ledger   — full due + payment history for one enrollment
 *   add_due                — new due for one student, or for a whole class
 *   edit_due               — change fee name, amount, scholarship or date
 *   delete_due             — delete a due (only if nothing was paid on it)
 *   record_payment         — record money received against a due
 *   delete_payment_record  — remove a wrongly entered payment
 *
 * Every change to a due first locks its row, so two clicks or two admins at the
 * same moment can never take more money than the balance.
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
$uid      = $_SESSION['ems_uid'];

function ok(array $data = []): void {
    global $newToken;
    echo json_encode(array_merge(['ok' => true, 'csrf' => $newToken], $data)); exit;
}
function fail(string $msg): void {
    global $newToken;
    if (db()->inTransaction()) db()->rollBack();
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => $newToken]); exit;
}

/** Who appears here: current students, plus anyone (even left/passed) who still has dues on record. */
const PAY_WHO = "(e.status = 'active' OR EXISTS (SELECT 1 FROM payment_dues x WHERE x.enrollment_id = e.enrollment_id))";
/** Amount paid so far, per due. */
const PAY_SUMS = "(SELECT due_id, SUM(amount_paid) AS paid FROM payment_records GROUP BY due_id)";

/** Sets a due's status from the money really received, and returns it. */
function recalcDueStatus(int $dueId): string {
    $row = dbQuery(
        "SELECT pd.amount_due, COALESCE(SUM(pr.amount_paid),0) AS paid
         FROM payment_dues pd LEFT JOIN payment_records pr ON pr.due_id = pd.due_id
         WHERE pd.due_id = ? GROUP BY pd.due_id", [$dueId]
    )->fetch();
    if (!$row) return 'unpaid';
    $due = (float)$row['amount_due']; $paid = (float)$row['paid'];
    // A 100% scholarship leaves nothing to pay, so it counts as paid.
    $status = $paid >= $due - 0.004 ? 'paid' : ($paid > 0 ? 'partial' : 'unpaid');
    dbQuery("UPDATE payment_dues SET status = ? WHERE due_id = ?", [$status, $dueId]);
    return $status;
}

function computeAmountDue(float $full, float $scholarshipPct): float {
    return round($full * (1 - max(0, min(100, $scholarshipPct)) / 100), 2);
}

/** Locks a due until the transaction ends and returns it with 'paid'. */
function lockDue(int $dueId): array {
    $due = $dueId > 0 ? dbQuery("SELECT * FROM payment_dues WHERE due_id = ? FOR UPDATE", [$dueId])->fetch() : null;
    if (!$due) fail('This due was not found. It may have been deleted.');
    $due['paid'] = (float)dbQuery("SELECT COALESCE(SUM(amount_paid),0) FROM payment_records WHERE due_id = ?", [$dueId])->fetchColumn();
    return $due;
}

function validDate(string $d): bool {
    $x = DateTime::createFromFormat('!Y-m-d', $d);
    return $x && $x->format('Y-m-d') === $d;
}

/** Fee name, amount and date fields shared by add_due and edit_due. */
function readDueFields(): array {
    $fee  = trim($_POST['fee_type'] ?? '');
    $full = round((float)($_POST['amount_full'] ?? 0), 2);
    $date = trim($_POST['due_date'] ?? '') ?: null;
    $sch  = round((float)($_POST['scholarship_pct'] ?? 0), 2);
    if ($fee === '')               fail('Please write the fee name.');
    if (mb_strlen($fee) > 60)      fail('Fee name is too long (60 letters at most).');
    if ($full <= 0)                fail('Amount must be more than zero.');
    if ($full > 9999999)           fail('Amount is too large.');
    if ($date && !validDate($date)) fail('The due date is not valid.');
    if ($sch < 0 || $sch > 100)    fail('Scholarship must be between 0 and 100.');
    return [$fee, $full, $date, $sch];
}

$action = trim($_POST['action'] ?? '');

try {

// ═══════════════════════════════════════════════════════════════
// fetch_students
// ═══════════════════════════════════════════════════════════════
if ($action === 'fetch_students') {
    $sessionId = (int)($_POST['session_id'] ?? 0);
    $classId   = (int)($_POST['class_id']   ?? 0);
    $groupId   = (int)($_POST['group_id']   ?? 0);
    $status    = trim($_POST['status'] ?? ''); // '', 'owing', 'unpaid', 'partial', 'paid', 'none'
    $search    = trim($_POST['search'] ?? '');
    if ($sessionId < 1) fail('Please select a session.');

    $where = ['e.session_id = ?', PAY_WHO];
    $params = [$sessionId];
    if ($classId > 0) { $where[] = 'e.class_id = ?'; $params[] = $classId; }
    if ($groupId > 0) { $where[] = 'e.group_id = ?'; $params[] = $groupId; }

    $all = dbQuery(
        "SELECT s.sys_uid, s.student_id, s.full_name, s.gender, s.photo_path,
                e.enrollment_id, e.roll_number, e.status AS enrollment_status, e.scholarship_pct AS default_scholarship,
                c.label AS class_label, c.class_num, g.group_name,
                COALESCE(SUM(pd.amount_due),0) AS total_due,
                COALESCE(SUM(p.paid),0)        AS total_paid,
                COUNT(pd.due_id)               AS due_count
         FROM enrollments e
         JOIN students s ON s.sys_uid = e.sys_uid
         JOIN classes c ON c.class_id = e.class_id
         LEFT JOIN `groups` g ON g.group_id = e.group_id
         LEFT JOIN payment_dues pd ON pd.enrollment_id = e.enrollment_id
         LEFT JOIN " . PAY_SUMS . " p ON p.due_id = pd.due_id
         WHERE " . implode(' AND ', $where) . "
         GROUP BY e.enrollment_id
         ORDER BY c.class_num, e.group_id, e.roll_number IS NULL, e.roll_number, s.full_name",
        $params
    )->fetchAll();

    // The figures on top describe the whole class; the search and status buttons only shorten the list.
    $sum = ['total_due' => 0.0, 'total_paid' => 0.0, 'students' => count($all), 'owing' => 0];
    foreach ($all as &$st) {
        $due = (float)$st['total_due']; $paid = (float)$st['total_paid'];
        $st['balance'] = round($due - $paid, 2);
        $st['pay_status'] = !(int)$st['due_count'] ? 'none'
            : ($st['balance'] <= 0 ? 'paid' : ($paid > 0 ? 'partial' : 'unpaid'));
        $sum['total_due'] += $due; $sum['total_paid'] += $paid;
        if ($st['balance'] > 0) $sum['owing']++;
    }
    unset($st);
    $sum['total_balance'] = round($sum['total_due'] - $sum['total_paid'], 2);

    $list = array_values(array_filter($all, function ($s) use ($status, $search) {
        if ($status === 'owing' && $s['balance'] <= 0) return false;
        if ($status !== '' && $status !== 'owing' && $s['pay_status'] !== $status) return false;
        return $search === '' || mb_stripos($s['full_name'], $search) !== false
            || stripos((string)$s['student_id'], $search) !== false || (string)$s['roll_number'] === $search;
    }));
    ok(['students' => $list, 'summary' => $sum]);
}

// ═══════════════════════════════════════════════════════════════
// fetch_student_ledger
// ═══════════════════════════════════════════════════════════════
if ($action === 'fetch_student_ledger') {
    $enrollmentId = (int)($_POST['enrollment_id'] ?? 0);
    $student = dbQuery(
        "SELECT s.sys_uid, s.student_id, s.full_name, s.gender, s.photo_path,
                e.enrollment_id, e.roll_number, e.scholarship_pct AS default_scholarship,
                c.label AS class_label, sess.label AS session_label
         FROM enrollments e
         JOIN students s ON s.sys_uid = e.sys_uid
         JOIN classes c ON c.class_id = e.class_id
         JOIN sessions sess ON sess.session_id = e.session_id
         WHERE e.enrollment_id = ?", [$enrollmentId]
    )->fetch();
    if (!$student) fail('Student not found.');

    $dues = dbQuery(
        "SELECT pd.*, COALESCE(p.paid,0) AS paid_amount
         FROM payment_dues pd LEFT JOIN " . PAY_SUMS . " p ON p.due_id = pd.due_id
         WHERE pd.enrollment_id = ?
         ORDER BY pd.amount_due <= COALESCE(p.paid,0), pd.due_date IS NULL, pd.due_date, pd.due_id",
        [$enrollmentId]
    )->fetchAll();
    $records = [];
    foreach (dbQuery(
        "SELECT pr.*, su.username AS received_by_name
         FROM payment_records pr
         JOIN payment_dues pd ON pd.due_id = pr.due_id
         LEFT JOIN system_users su ON su.sys_uid = pr.received_by
         WHERE pd.enrollment_id = ? ORDER BY pr.paid_at DESC, pr.record_id DESC", [$enrollmentId]
    )->fetchAll() as $r) $records[$r['due_id']][] = $r;

    foreach ($dues as &$d) {
        $d['records'] = $records[$d['due_id']] ?? [];
        $d['balance'] = round((float)$d['amount_due'] - (float)$d['paid_amount'], 2);
    }
    unset($d);
    $due  = array_sum(array_column($dues, 'amount_due'));
    $paid = array_sum(array_column($dues, 'paid_amount'));
    ok(['student' => $student, 'dues' => $dues,
        'totals' => ['due' => $due, 'paid' => $paid, 'balance' => round($due - $paid, 2)]]);
}

// ═══════════════════════════════════════════════════════════════
// add_due
// ═══════════════════════════════════════════════════════════════
if ($action === 'add_due') {
    [$fee, $full, $date, $customSch] = readDueFields();
    $useDefault = (int)($_POST['use_default_scholarship'] ?? 1) === 1;
    $allowSame  = (int)($_POST['allow_same'] ?? 0) === 1;
    $single     = ($_POST['mode'] ?? 'single') === 'single';

    if ($single) {
        $targets = dbQuery("SELECT enrollment_id, scholarship_pct FROM enrollments WHERE enrollment_id = ?",
            [(int)($_POST['enrollment_id'] ?? 0)])->fetchAll();
        if (!$targets) fail('Please choose a student.');
    } else {
        $sessionId = (int)($_POST['session_id'] ?? 0);
        $classId   = (int)($_POST['class_id'] ?? 0);
        $groupId   = (int)($_POST['group_id'] ?? 0);
        if ($sessionId < 1 || $classId < 1) fail('Please choose a class.');
        $sql = "SELECT enrollment_id, scholarship_pct FROM enrollments WHERE session_id = ? AND class_id = ? AND status = 'active'";
        $p = [$sessionId, $classId];
        if ($groupId > 0) { $sql .= ' AND group_id = ?'; $p[] = $groupId; }
        $targets = dbQuery($sql, $p)->fetchAll();
        if (!$targets) fail('There are no current students in this class.');
    }

    db()->beginTransaction();
    $ids = array_map('intval', array_column($targets, 'enrollment_id'));
    $ph  = implode(',', array_fill(0, count($ids), '?'));
    dbQuery("SELECT enrollment_id FROM enrollments WHERE enrollment_id IN ($ph) FOR UPDATE", $ids)->fetchAll();
    $same = array_map('intval', dbQuery(
        "SELECT DISTINCT enrollment_id FROM payment_dues
         WHERE enrollment_id IN ($ph) AND fee_type = ? AND due_date <=> ?", array_merge($ids, [$fee, $date])
    )->fetchAll(PDO::FETCH_COLUMN));

    if ($same && !$allowSame) {
        db()->rollBack();
        $left = count($ids) - count($same);
        echo json_encode(['ok' => false, 'csrf' => $newToken, 'code' => 'same_due', 'same' => count($same), 'left' => $left,
            'msg' => $single ? "This student already has \"$fee\" with the same date."
                             : count($same) . " student(s) already have \"$fee\" with the same date."]);
        exit;
    }
    $skipSame = (int)($_POST['skip_same'] ?? 0) === 1;

    $created = 0; $skipped = 0;
    foreach ($targets as $t) {
        $eid = (int)$t['enrollment_id'];
        if ($skipSame && in_array($eid, $same, true)) { $skipped++; continue; }
        $sch = $useDefault ? (float)$t['scholarship_pct'] : $customSch;
        $amount = computeAmountDue($full, $sch);
        dbQuery(
            "INSERT INTO payment_dues (enrollment_id, fee_type, amount_full, scholarship_pct, amount_due, due_date, status, created_by, created_at)
             VALUES (?,?,?,?,?,?,?,?,NOW())",
            [$eid, $fee, $full, $sch, $amount, $date, $amount <= 0 ? 'paid' : 'unpaid', $uid]
        );
        $created++;
    }
    db()->commit();
    log_activity($uid, 'add_payment_due', 'payment_dues', $single ? (string)$ids[0] : "bulk_class_{$classId}",
        ['fee_type' => $fee, 'amount' => $full, 'students' => $created]);
    ok(['created' => $created, 'skipped' => $skipped,
        'msg' => "\"$fee\" added for $created student" . ($created === 1 ? '' : 's') . ($skipped ? ", $skipped skipped." : '.')]);
}

// ═══════════════════════════════════════════════════════════════
// edit_due
// ═══════════════════════════════════════════════════════════════
if ($action === 'edit_due') {
    [$fee, $full, $date, $sch] = readDueFields();
    db()->beginTransaction();
    $due = lockDue((int)($_POST['due_id'] ?? 0));
    $amount = computeAmountDue($full, $sch);
    if ($amount < $due['paid'] - 0.004) {
        fail('The student has already paid ' . number_format($due['paid'], 2) . '. The new amount cannot be less than that.');
    }
    dbQuery("UPDATE payment_dues SET fee_type = ?, amount_full = ?, scholarship_pct = ?, amount_due = ?, due_date = ? WHERE due_id = ?",
        [$fee, $full, $sch, $amount, $date, $due['due_id']]);
    recalcDueStatus((int)$due['due_id']);
    db()->commit();
    log_activity($uid, 'edit_payment_due', 'payment_dues', (string)$due['due_id'],
        ['fee_type' => $fee, 'old_amount' => $due['amount_due'], 'amount' => $amount]);
    ok(['msg' => "\"$fee\" updated."]);
}

// ═══════════════════════════════════════════════════════════════
// delete_due
// ═══════════════════════════════════════════════════════════════
if ($action === 'delete_due') {
    db()->beginTransaction();
    $due = lockDue((int)($_POST['due_id'] ?? 0));
    if ((int)dbQuery("SELECT COUNT(*) FROM payment_records WHERE due_id = ?", [$due['due_id']])->fetchColumn()) {
        fail('Money was already received for this due. Remove those payments first.');
    }
    dbQuery("DELETE FROM payment_dues WHERE due_id = ?", [$due['due_id']]);
    db()->commit();
    log_activity($uid, 'delete_payment_due', 'payment_dues', (string)$due['due_id'],
        ['fee_type' => $due['fee_type'], 'amount' => $due['amount_due'], 'enrollment_id' => $due['enrollment_id']]);
    ok(['msg' => "\"{$due['fee_type']}\" deleted."]);
}

// ═══════════════════════════════════════════════════════════════
// record_payment
// ═══════════════════════════════════════════════════════════════
if ($action === 'record_payment') {
    $amount = round((float)($_POST['amount_paid'] ?? 0), 2);
    $note   = trim($_POST['note'] ?? '');
    $date   = trim($_POST['paid_date'] ?? '') ?: date('Y-m-d');
    if ($amount <= 0)                fail('Payment amount must be more than zero.');
    if (mb_strlen($note) > 255)      fail('Note is too long.');
    if (!validDate($date))           fail('The payment date is not valid.');
    if ($date > date('Y-m-d'))       fail('The payment date cannot be in the future.');

    db()->beginTransaction();
    $due = lockDue((int)($_POST['due_id'] ?? 0));
    $remaining = round((float)$due['amount_due'] - $due['paid'], 2);
    if ($remaining <= 0)      fail('This due is already fully paid.');
    if ($amount > $remaining) fail('Only ' . number_format($remaining, 2) . ' is left to pay on this due.');

    $paidAt = $date === date('Y-m-d') ? date('Y-m-d H:i:s') : "$date 12:00:00";
    dbQuery("INSERT INTO payment_records (due_id, amount_paid, paid_at, received_by, note) VALUES (?,?,?,?,?)",
        [$due['due_id'], $amount, $paidAt, $uid, $note ?: null]);
    $recordId = (int)db()->lastInsertId();
    $status = recalcDueStatus((int)$due['due_id']);
    db()->commit();
    log_activity($uid, 'record_payment', 'payment_dues', (string)$due['due_id'],
        ['fee_type' => $due['fee_type'], 'amount' => $amount, 'new_status' => $status]);
    ok(['msg' => 'Received ৳ ' . number_format($amount, 2) . ' for ' . $due['fee_type'] . '.',
        'new_status' => $status, 'record_id' => $recordId]);
}

// ═══════════════════════════════════════════════════════════════
// delete_payment_record
// ═══════════════════════════════════════════════════════════════
if ($action === 'delete_payment_record') {
    $recordId = (int)($_POST['record_id'] ?? 0);
    db()->beginTransaction();
    $dueId = (int)dbQuery("SELECT due_id FROM payment_records WHERE record_id = ?", [$recordId])->fetchColumn();
    if (!$dueId) fail('This payment was not found. It may have been removed already.');
    $due = lockDue($dueId);
    $rec = dbQuery("SELECT * FROM payment_records WHERE record_id = ?", [$recordId])->fetch();
    if (!$rec) fail('This payment was removed already.');
    dbQuery("DELETE FROM payment_records WHERE record_id = ?", [$recordId]);
    $status = recalcDueStatus($dueId);
    db()->commit();
    log_activity($uid, 'delete_payment_record', 'payment_records', (string)$recordId,
        ['amount' => $rec['amount_paid'], 'paid_at' => $rec['paid_at'], 'due_id' => $dueId]);
    ok(['msg' => 'Payment of ৳ ' . number_format((float)$rec['amount_paid'], 2) . ' removed.', 'new_status' => $status]);
}

fail('Unknown action.');

} catch (Throwable $e) {
    error_log("EMS payments [$action]: " . $e->getMessage());
    fail('Something went wrong. Nothing was saved, please try again.');
}