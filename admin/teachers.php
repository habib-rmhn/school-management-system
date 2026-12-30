<?php
/**
 * EMS Admin — Teachers Management
 * Full AJAX, no page reloads.
 * Add / Edit / Toggle / Reset Password / Delete / View Profile / Upload Photo
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Teachers';
$activeNav  = 'teachers';
$breadcrumb = ['People', 'Teachers'];

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Teachers</div>
      <div class="page-sub">
        <i class="fas fa-chalkboard-teacher"></i>
        <span id="hdrStats">Loading…</span>
      </div>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary" onclick="openAddModal()">
        <i class="fas fa-user-plus"></i> Add Teacher
      </button>
    </div>
  </div>
</div>

<!-- ══ Toolbar ════════════════════════════════════════════════════ -->
<div class="t-toolbar">
  <div class="t-filter-group" style="max-width:140px">
    <label>Status</label>
    <select class="t-select" id="fStatus" onchange="applyFilters()">
      <option value="">All</option>
      <option value="1" selected>Active</option>
      <option value="0">Inactive</option>
    </select>
  </div>

  <div class="t-filter-group">
    <label>Search</label>
    <div class="t-search-wrap">
    <i class="fas fa-magnifying-glass"></i>
    <input type="text" class="t-input" id="fSearch"
           placeholder="Name, username, designation, phone…"
           oninput="debounceSearch()" autocomplete="off">
    </div> 
  </div>

  <div class="t-toolbar-actions">
    <button class="btn btn-outline btn-sm" onclick="clearFilters()">
      <i class="fas fa-xmark"></i> Clear
    </button>
  </div>
</div>

<!-- ══ Result bar ═════════════════════════════════════════════════ -->
<div class="t-result-bar">
  <span class="t-result-info" id="resultInfo">Loading…</span>
  <div style="display:flex;align-items:center;gap:8px">
    <div class="view-toggle">
      <button class="view-btn" id="btnGrid"  onclick="setView('grid')"  title="Card view"><i class="fas fa-grip"></i></button>
      <button class="view-btn" id="btnTable" onclick="setView('list')"  title="List view"><i class="fas fa-list"></i></button>
    </div>
  </div>
</div>

<!-- ══ Teachers list ══════════════════════════════════════════════ -->
<div id="teachersList">
  <div class="no-teachers">
    <i class="fas fa-spinner spin"></i>
    <h3>Loading…</h3>
  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>