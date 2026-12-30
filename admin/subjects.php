<?php
/**
 * EMS Admin — Subjects Management (AJAX, no page reload)
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Subjects';
$activeNav  = 'subjects';
$breadcrumb = ['Academic Setup', 'Subjects'];

// Reference data for dropdowns — fetched once server-side
function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$classes = safeRows("SELECT * FROM classes ORDER BY class_num");
$groups  = safeRows("SELECT * FROM `groups`  ORDER BY group_id");

// Initial subject data — JS will own this after load
$initialSubjects = safeRows(
    "SELECT s.subject_id, s.subject_name, s.subject_code, s.is_active,
            s.class_id, s.group_id,
            s.written_marks, s.mcq_marks, s.exam_duration, s.is_choice,
            c.class_num, c.label AS class_label,
            g.group_name,
            (SELECT COUNT(*) FROM exam_subjects es WHERE es.subject_id=s.subject_id) AS exam_count,
            (SELECT COUNT(*) FROM class_routine cr WHERE cr.subject_id=s.subject_id) AS routine_count
     FROM subjects s
     JOIN classes c ON c.class_id=s.class_id
     LEFT JOIN `groups` g ON g.group_id=s.group_id
     ORDER BY c.class_num, g.group_id IS NULL DESC, g.group_name, s.subject_name"
);

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Subjects</div>
      <div class="page-sub">
        <i class="fas fa-book"></i>
        Define subjects per class &amp; group
        <span style="font-size:4px">●</span>
        <span id="hdrStats" style="color:var(--text-muted)">Loading…</span>
      </div>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary" onclick="openSubjectModal()">
        <i class="fas fa-plus"></i> Add Subject
      </button>
    </div>
  </div>
</div>

<!-- ══ Class filter tabs ══════════════════════════════════════════ -->
<div class="class-tabs" id="classTabs">
  <div class="ctab active" data-class="0" onclick="setClassFilter(0)">
    <i class="fas fa-layer-group"></i> All Classes
    <span class="ctab-count" id="cnt-0">—</span>
  </div>
  <?php foreach ($classes as $cls): ?>
  <div class="ctab" data-class="<?= $cls['class_id'] ?>" onclick="setClassFilter(<?= $cls['class_id'] ?>)">
    <?= h($cls['label']) ?>
    <span class="ctab-count" id="cnt-<?= $cls['class_id'] ?>">—</span>
  </div>
  <?php endforeach; ?>
</div>

<!-- ══ Toolbar ════════════════════════════════════════════════════ -->
<div class="subj-toolbar">
  <div class="subj-toolbar-left"></div>
  <div class="subj-count-label" id="subjCountLabel"></div>
</div>

<!-- ══ Subject list ═══════════════════════════════════════════════ -->
<div id="subjList">
  <div class="no-results">
    <i class="fas fa-spinner spin"></i>
    <h3>Loading subjects…</h3>
  </div>
</div>

<!-- ══ Add / Edit Modal ═══════════════════════════════════════════ -->
<!-- Triggered by openSubjectModal() / editSubject() -->
<div id="subjectModalBd" style="display:none"></div>

<!-- ══ CSRF token holder ══════════════════════════════════════════ -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<!-- ══ Embedded data for JS ═══════════════════════════════════════ -->
<?php $pageData = ['classes' => $classes, 'groups' => $groups, 'subjects' => array_values($initialSubjects)]; ?>

<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>