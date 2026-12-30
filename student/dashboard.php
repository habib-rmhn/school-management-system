<?php
/**
 * EMS Student — Dashboard  v1.0
 * Next exam, simple quick-glance stats, today's classes and big
 * tappable action tiles. Designed for Class 6–10 students in a rural school —
 * minimal text, large icons, no jargon.
 */
require_once __DIR__ . '/../includes/student-session.php';
require_once __DIR__ . '/../includes/exam-rules.php';

$pageTitle = 'Home';
$activeNav = 'dashboard';

// ── Helpers ───────────────────────────────────────────────────────
function ssafeVal(string $sql, array $p = []): mixed {
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; }
    catch (Throwable $e) { return null; }
}
function ssafeRow(string $sql, array $p = []): ?array {
    try { $r = dbQuery($sql, $p)->fetch(); return $r ?: null; }
    catch (Throwable $e) { return null; }
}
function ssafeAll(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); }
    catch (Throwable $e) { return []; }
}

$uid = $_SESSION['ems_uid'];

// ── Current active enrollment ──────────────────────────────────────
$enroll = ssafeRow(
    "SELECT e.*, c.label AS class_label,
            sess.session_year, g.group_name
     FROM enrollments e
     JOIN classes c ON c.class_id = e.class_id
     JOIN sessions sess ON sess.session_id = e.session_id
     LEFT JOIN `groups` g ON g.group_id = e.group_id
     WHERE e.sys_uid = ? AND e.status = 'active'
     ORDER BY e.enrollment_id DESC LIMIT 1",
    [$uid]
);
$enrollmentId = $enroll['enrollment_id'] ?? null;

// ── Attendance (%): this month, or the whole year when this month has none ──
$attPct = null; $attLabel = 'Attendance';
if ($enrollmentId) {
    foreach (['Attendance this month' => date('Y-m-01'), 'Attendance this year' => '1970-01-01'] as $label => $from) {
        $att = ssafeRow("SELECT COUNT(*) AS days, SUM(status IN ('present','late')) AS came FROM attendance WHERE enrollment_id = ? AND att_date >= ?", [$enrollmentId, $from]);
        if ($att && (int)$att['days']) { $attPct = round($att['came'] / $att['days'] * 100); $attLabel = $label; break; }
    }
}

// ── Last published result, also from an earlier class ──────────────
$lastResult = ssafeRow(
    "SELECT ers.gpa, ex.exam_name
     FROM exam_results_summary ers
     JOIN exams ex ON ex.exam_id = ers.exam_id
     JOIN enrollments e ON e.enrollment_id = ers.enrollment_id
     WHERE e.sys_uid = ? AND ex.status = 'published'
     ORDER BY ex.published_at DESC LIMIT 1",
    [$uid]
);

// ── Unpaid fees of every class, so an old fee is not forgotten ─────
$dueAmount = (float)(ssafeVal(
    "SELECT SUM(GREATEST(pd.amount_due - COALESCE(pr.paid, 0), 0))
     FROM payment_dues pd
     JOIN enrollments e ON e.enrollment_id = pd.enrollment_id
     LEFT JOIN (SELECT due_id, SUM(amount_paid) AS paid FROM payment_records GROUP BY due_id) pr ON pr.due_id = pd.due_id
     WHERE e.sys_uid = ?",
    [$uid]
) ?? 0);

// ── Next exam paper this student sits ──────────────────────────────
$nextExam = null;
if ($enroll) {
    foreach (ssafeAll(
        "SELECT ex.exam_name, ex.group_id AS exam_group_id, es.exam_date, es.start_time, es.subject_id,
                s.subject_name, s.is_choice, s.group_id AS subj_group_id
         FROM exams ex
         JOIN exam_subjects es ON es.exam_id = ex.exam_id
         JOIN subjects s ON s.subject_id = es.subject_id
         WHERE ex.class_id = ? AND ex.session_id = ? AND ex.status <> 'published' AND es.exam_date >= ?
         ORDER BY es.exam_date, es.start_time",
        [$enroll['class_id'], $enroll['session_id'], date('Y-m-d')]
    ) as $paper) {
        if (exam_subject_applies($enroll, $paper, (int)$paper['exam_group_id'])) { $nextExam = $paper; break; }
    }
}
$daysToExam = $nextExam ? (int)round((strtotime($nextExam['exam_date']) - strtotime(date('Y-m-d'))) / 86400) : null;
$whenExam   = match (true) { $daysToExam === null => '—', $daysToExam === 0 => 'Today', $daysToExam === 1 => 'Tomorrow', default => $daysToExam . ' days' };

// ── Today's classes (from routine) ─────────────────────────────────
$todayClasses = [];
if ($enroll) {
    $dow = (int)date('w');               // 0=Sun in PHP
    $dowMap = [0=>1, 1=>2, 2=>3, 3=>4, 4=>5, 5=>0, 6=>0]; // map PHP Sun-Sat to school's Sat=0..Thu=5; Fri has none
    $schoolDow = $dowMap[$dow] ?? null;
    if ($schoolDow !== null && $dow != 5) { // skip Friday (weekend)
        $todayClasses = ssafeAll(
            "SELECT cr.period_number, cr.start_time, cr.end_time, sub.subject_name, t.full_name AS teacher_name
             FROM class_routine cr
             LEFT JOIN subjects sub ON sub.subject_id = cr.subject_id
             LEFT JOIN teachers t ON t.sys_uid = cr.teacher_uid
             WHERE cr.class_id = ? AND cr.session_id = ? AND cr.day_of_week = ?
               AND (cr.group_id IS NULL OR cr.group_id = 0 OR cr.group_id = ?) AND cr.period_number >= 1
             ORDER BY cr.period_number ASC",
            [$enroll['class_id'], $enroll['session_id'], $schoolDow, (int)$enroll['group_id']]
        );
    }
}

require_once __DIR__ . '/includes/student-sidebar.php';

$fmtTk = fn($n) => '৳ ' . number_format((float)($n ?? 0), 0);
?>

<?php if (!$enroll): ?>
<div class="alert alert-warning mb-4">
  <i class="fas fa-triangle-exclamation"></i>
  <span>You don't have an active class enrollment right now. Please contact your school admin office.</span>
</div>
<?php endif; ?>

<!-- ═══════════════════════════════════════════════════════════════
     QUICK STATS — simple, icon + number + label
     ═══════════════════════════════════════════════════════════════ -->
<?php if ($nextExam): ?>
<a href="<?= BASE_URL ?>/student/admit-card" class="sd-exam">
  <i class="fas fa-bell"></i>
  <span>
    <strong><?= h($nextExam['subject_name']) ?> exam: <?= $daysToExam < 2 ? $whenExam : date('l, d F', strtotime($nextExam['exam_date'])) ?></strong>
    <small><?= h($nextExam['exam_name']) ?><?= $nextExam['start_time'] ? ' · ' . date('h:i A', strtotime($nextExam['start_time'])) : '' ?> · See your admit card</small>
  </span>
  <i class="fas fa-chevron-right"></i>
</a>
<?php endif; ?>

<div class="stats-grid">

  <a href="<?= BASE_URL ?>/student/attendance" class="stat-card">
    <div class="stat-icon si-blue"><i class="fas fa-calendar-check"></i></div>
    <div class="stat-text">
      <div class="stat-value"><?= $attPct !== null ? $attPct . '%' : '—' ?></div>
      <div class="stat-label"><?= $attPct !== null ? $attLabel : 'No attendance yet' ?></div>
    </div>
  </a>

  <a href="<?= BASE_URL ?>/student/results" class="stat-card">
    <div class="stat-icon si-green"><i class="fas fa-star"></i></div>
    <div class="stat-text">
      <div class="stat-value"><?= $lastResult ? number_format((float)$lastResult['gpa'], 2) : '—' ?></div>
      <div class="stat-label"><?= $lastResult ? 'GPA · ' . h($lastResult['exam_name']) : 'No result yet' ?></div>
    </div>
  </a>

  <a href="<?= BASE_URL ?>/student/payments" class="stat-card">
    <div class="stat-icon si-amber"><i class="fas fa-money-bill-wave"></i></div>
    <div class="stat-text">
      <div class="stat-value"><?= $fmtTk($dueAmount) ?></div>
      <div class="stat-label"><?= $dueAmount > 0 ? 'Fees due' : 'No fees due' ?></div>
    </div>
  </a>

  <a href="<?= BASE_URL ?>/student/admit-card" class="stat-card">
    <div class="stat-icon si-purple"><i class="fas fa-file-pen"></i></div>
    <div class="stat-text">
      <div class="stat-value"><?= $whenExam ?></div>
      <div class="stat-label"><?= $nextExam ? 'Next exam' : 'No exam soon' ?></div>
    </div>
  </a>

</div>

<!-- ═══════════════════════════════════════════════════════════════
     TODAY'S CLASSES
     ═══════════════════════════════════════════════════════════════ -->
<div class="card">
  <div class="card-header">
    <div class="card-title-group">
      <div class="card-title"><i class="fas fa-sun"></i> Today's Classes</div>
      <div class="card-subtitle"><?= date('l, d F') ?></div>
    </div>
    <a href="<?= BASE_URL ?>/student/routine" class="btn btn-sm btn-outline">Full Routine</a>
  </div>

  <?php if (date('w') == 5): ?>
    <div class="empty-state">
      <i class="fas fa-mug-hot"></i>
      <p>It's Friday — no classes today. Enjoy your day off!</p>
    </div>
  <?php elseif (empty($todayClasses)): ?>
    <div class="empty-state">
      <i class="fas fa-calendar-xmark"></i>
      <p>No classes have been added for today yet.</p>
    </div>
  <?php else: ?>
    <?php foreach ($todayClasses as $cls):
        $now  = date('H:i:s');
        $isOn = $cls['start_time'] && $cls['end_time'] && $now >= $cls['start_time'] && $now <= $cls['end_time'];
        $over = $cls['end_time'] && $now > $cls['end_time']; ?>
      <div class="sd-class<?= $isOn ? ' is-now' : ($over ? ' is-over' : '') ?>">
        <div class="sd-time">
          <strong><?= $cls['start_time'] ? date('h:i A', strtotime($cls['start_time'])) : 'Period ' . (int)$cls['period_number'] ?></strong>
          <small><?= $cls['end_time'] ? 'to ' . date('h:i A', strtotime($cls['end_time'])) : '' ?></small>
        </div>
        <div class="sd-subject">
          <strong><?= h($cls['subject_name'] ?? 'Free period') ?></strong>
          <?php if ($cls['teacher_name']): ?><small><?= h($cls['teacher_name']) ?></small><?php endif; ?>
        </div>
        <?php if ($isOn): ?><span class="badge badge-green">Now</span><?php endif; ?>
      </div>
    <?php endforeach; ?>
  <?php endif; ?>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     BIG ACTION TILES — most-used pages, one tap away
     ═══════════════════════════════════════════════════════════════ -->
<div class="card">
  <div class="card-header">
    <div class="card-title"><i class="fas fa-bolt"></i> Quick Access</div>
  </div>
  <div class="card-body">
    <div class="action-grid">
      <a href="<?= BASE_URL ?>/student/routine" class="action-tile">
        <div class="at-icon si-blue"><i class="fas fa-calendar-week"></i></div>
        <div class="at-label">Class Routine</div>
      </a>
      <a href="<?= BASE_URL ?>/student/attendance" class="action-tile">
        <div class="at-icon si-green"><i class="fas fa-calendar-check"></i></div>
        <div class="at-label">My Attendance</div>
      </a>
      <a href="<?= BASE_URL ?>/student/results" class="action-tile">
        <div class="at-icon si-purple"><i class="fas fa-chart-simple"></i></div>
        <div class="at-label">My Results</div>
      </a>
      <a href="<?= BASE_URL ?>/student/admit-card" class="action-tile">
        <div class="at-icon si-amber"><i class="fas fa-id-card"></i></div>
        <div class="at-label">Admit Card</div>
      </a>
      <a href="<?= BASE_URL ?>/student/seat-plan" class="action-tile">
        <div class="at-icon si-sky"><i class="fas fa-door-open"></i></div>
        <div class="at-label">Exam Room</div>
      </a>
      <a href="<?= BASE_URL ?>/student/payments" class="action-tile">
        <div class="at-icon si-red"><i class="fas fa-money-bill-wave"></i></div>
        <div class="at-label">My Payments</div>
      </a>
      <a href="<?= BASE_URL ?>/student/profile" class="action-tile">
        <div class="at-icon si-blue"><i class="fas fa-user"></i></div>
        <div class="at-label">My Profile</div>
      </a>
    </div>
  </div>
</div>

<?php require_once __DIR__ . '/includes/student-footer.php'; ?>