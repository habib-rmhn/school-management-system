<?php
/**
 * EMS Admin — Students List
 * AJAX-powered, no page reloads.
 * Photos from /uploads/student/photos/{sys_uid}.jpg
 * Fallback: /assets/images/student-avatar-m.jpg or student-avatar-f.jpg
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Students';
$activeNav  = 'students';
$breadcrumb = ['People', 'Students'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

// Reference data for filters
$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$groups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

// Default to current session
$currentSession = null;
foreach ($sessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

// ── Flash (e.g. from admission redirect) ─────────────────────────
$flash = null;
if (!empty($_SESSION['ems_flash'])) {
    $flash = $_SESSION['ems_flash'];
    unset($_SESSION['ems_flash']);
}

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Flash toast from admission redirect ════════════════════════ -->
<?php if ($flash): ?>
<script>
window.addEventListener('load', function() {
  if (typeof window.showToast === 'function') {
    window.showToast(
      <?= json_encode($flash['type']) ?>,
      <?= json_encode($flash['type'] === 'success' ? 'Admitted!' : 'Error') ?>,
      <?= json_encode($flash['msg']) ?>
    );
  }
});
</script>
<?php endif; ?>

<!-- ══ Page Header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Students</div>
      <div class="page-sub">
        <i class="fas fa-users"></i>
        <span id="hdrStats">Loading…</span>
      </div>
    </div>
    <div class="page-actions">
      <a href="<?= BASE_URL ?>/admin/admission" class="btn btn-primary">
        <i class="fas fa-user-plus"></i> New Admission
      </a>
    </div>
  </div>
</div>

<!-- ══ Filter Bar ═════════════════════════════════════════════════ -->
<div class="filter-bar" id="filterBar">

  <!-- Session -->
  <div class="filter-group" style="min-width:150px">
    <label>Session</label>
    <select class="filter-select" id="fSession" onchange="applyFilters()">
      <option value="">All Sessions</option>
      <?php foreach ($sessions as $s): ?>
        <option value="<?= $s['session_id'] ?>"
          <?= $s['is_current'] ? 'selected' : '' ?>>
          <?= h($s['label']) ?>
          <?= $s['is_current'] ? '(Current)' : '' ?>
        </option>
      <?php endforeach; ?>
    </select>
  </div>

  <!-- Class -->
  <div class="filter-group" style="min-width:120px">
    <label>Class</label>
    <select class="filter-select" id="fClass" onchange="onClassChange(); applyFilters()">
      <option value="">All Classes</option>
      <?php foreach ($classes as $c): ?>
        <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>">
          <?= h($c['label']) ?>
        </option>
      <?php endforeach; ?>
    </select>
  </div>

  <!-- Group — hidden until a class with groups is selected -->
  <div class="filter-group" id="fGroupWrap" style="min-width:120px;display:none">
    <label>Group</label>
    <select class="filter-select" id="fGroup" onchange="applyFilters()">
      <option value="">All Groups</option>
      <?php foreach ($groups as $g): ?>
        <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>

  <!-- Status -->
  <div class="filter-group" style="min-width:110px">
    <label>Status</label>
    <select class="filter-select" id="fStatus" onchange="applyFilters()">
      <option value="">All</option>
      <option value="1" selected>Active</option>
      <option value="0">Inactive</option>
    </select>
  </div>

  <!-- Search -->
  <div class="filter-group" style="min-width:180px">
    <label>Search</label>
    <div class="search-wrap">
      <i class="fas fa-magnifying-glass"></i>
      <input type="text" class="filter-input" id="fSearch"
             placeholder="Name, Student ID, Phone…"
             oninput="debounceSearch()" autocomplete="off">
    </div>
  </div>

  <!-- Filter actions -->
  <div class="filter-actions">
    <button class="btn btn-outline btn-sm" onclick="clearFilters()" title="Clear all filters">
      <i class="fas fa-xmark"></i> Clear
    </button>
  </div>
</div>

<!-- ══ Toolbar ════════════════════════════════════════════════════ -->
<div class="students-toolbar">
  <div class="toolbar-left">
    <span class="result-info" id="resultInfo">Loading…</span>
  </div>
  <div style="display:flex;align-items:center;gap:8px">

    <!-- Download (current filter) -->
    <button class="btn btn-outline btn-sm" onclick="downloadFiltered()">
      <i class="fas fa-download"></i> Download
    </button>

    <!-- View toggle -->
    <div class="view-toggle">
      <button class="view-btn" id="btnGrid" onclick="setView('grid')" title="Card view">
        <i class="fas fa-grip"></i>
      </button>
      <button class="view-btn" id="btnTable" onclick="setView('list')" title="List view">
        <i class="fas fa-list"></i>
      </button>
    </div>
  </div>
</div>

<!-- ══ Students list (dynamic) ═══════════════════════════════════ -->
<div id="studentsList">
  <div class="no-students">
    <i class="fas fa-spinner spin"></i>
    <h3>Loading students…</h3>
  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>