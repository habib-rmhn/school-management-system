<?php
/**
 * EMS Student — shared body of the exam pages (results, admit card, exam rooms).
 * Set $examIcon and $examHint first. The page script fills #exBody, see
 * student/assets/js/exams.js.
 */
require_once __DIR__ . '/../../includes/student-exams.php';

$enrollments = student_enrollments($_SESSION['ems_uid']);
$current = 0;
foreach ($enrollments as $e) if ($e['status'] === 'active') { $current = (int)$e['enrollment_id']; break; }
$flash = flash_get();
?>
<div class="ex-head">
  <div>
    <h1 class="ex-title"><i class="fas <?= h($examIcon) ?>"></i> <?= h($pageTitle) ?></h1>
    <p class="ex-hint"><?= h($examHint) ?></p>
  </div>
  <?php if ($enrollments): ?>
  <label class="ex-class"<?= count($enrollments) < 2 ? ' hidden' : '' ?>>
    <span>Class</span>
    <select id="exClass" class="filter-select">
      <?php foreach ($enrollments as $e): ?>
      <option value="<?= (int)$e['enrollment_id'] ?>"<?= (int)$e['enrollment_id'] === $current ? ' selected' : '' ?>>
        <?= h($e['class_label'] . ($e['group_name'] ? ' (' . $e['group_name'] . ')' : '') . ', ' . $e['session_year'] . ($e['status'] === 'active' ? ' - now' : '')) ?>
      </option>
      <?php endforeach; ?>
    </select>
  </label>
  <?php endif; ?>
</div>

<?php if ($flash): ?>
<div class="alert alert-<?= h($flash['type']) ?> mb-3" role="alert"><i class="fas fa-circle-info"></i><span><?= h($flash['message']) ?></span></div>
<?php endif; ?>

<?php if ($enrollments): ?>
<div id="exBody" aria-live="polite"></div>
<?php else: ?>
<div class="alert alert-warning"><i class="fas fa-triangle-exclamation"></i>
  <span>You are not added to any class yet. Please contact the school office.</span></div>
<?php endif; ?>
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">
<script src="<?= asset('student/assets/js/exams.js') ?>"></script>
