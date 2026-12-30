<?php
/**
 * EMS Admin — Activity Log
 * Full system activity history — students (login/logout), teachers, and
 * admin actions. Fully AJAX-driven: filter, search, paginate — no GET
 * params, no page reloads. Avatars use the actor's real photo when
 * available, falling back to role+gender-aware default avatars.
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Activity Log';
$activeNav  = 'activity-log';
$breadcrumb = ['System', 'Activity Log'];

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Activity Log</div>
      <div class="page-sub">
        <i class="fas fa-list-check"></i>
        Every action across the system — who did what, and when
      </div>
    </div>
    <div class="page-actions">
      <a href="login-logs" class="btn btn-outline">
        <i class="fas fa-shield-halved"></i> Login Logs
      </a>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     STATS
     ════════════════════════════════════════════════════════════ -->
<div class="al-stats" id="alStats">
  <div class="al-stat"><div class="al-stat-icon si-blue"><i class="fas fa-spinner spin"></i></div><div><div class="al-stat-val">—</div><div class="al-stat-lbl">Loading…</div></div></div>
</div>

<!-- ════════════════════════════════════════════════════════════
     FILTER PANEL
     ════════════════════════════════════════════════════════════ -->
<div class="al-filter-card">
  <div class="al-filter-head" id="filterHead" onclick="toggleFilterPanel()">
    <div class="al-filter-head-left">
      <div class="al-filter-title"><i class="fas fa-filter"></i> Filters</div>
      <span class="al-filter-badge" id="filterCountBadge">0</span>
      <div class="al-role-chips" onclick="event.stopPropagation()">
        <button class="al-role-chip active" data-role="" onclick="setRoleChip(this,'')"><i class="fas fa-layer-group"></i> All</button>
        <button class="al-role-chip" data-role="student" onclick="setRoleChip(this,'student')"><i class="fas fa-user-graduate"></i> Students</button>
        <button class="al-role-chip" data-role="teacher" onclick="setRoleChip(this,'teacher')"><i class="fas fa-chalkboard-teacher"></i> Teachers</button>
        <button class="al-role-chip" data-role="admin" onclick="setRoleChip(this,'admin')"><i class="fas fa-user-shield"></i> Admin</button>
      </div>
    </div>
    <i class="fas fa-chevron-down al-filter-chevron"></i>
  </div>

  <div class="al-filter-body" id="filterBody">
    <div class="al-filter-grid">
      <div class="al-fg">
        <label><i class="fas fa-magnifying-glass"></i> Search</label>
        <div class="al-search-wrap">
          <i class="fas fa-search"></i>
          <input type="text" id="fSearch" placeholder="Name, action, student ID…" oninput="debouncedFilter()">
        </div>
      </div>
      <div class="al-fg">
        <label><i class="fas fa-bolt"></i> Action Type</label>
        <select id="fActionType" class="al-ctrl" onchange="applyFilters()">
          <option value="">All Actions</option>
        </select>
      </div>
      <div class="al-fg">
        <label><i class="fas fa-chalkboard-teacher"></i> Specific Teacher</label>
        <select id="fTeacher" class="al-ctrl" onchange="applyFilters()">
          <option value="">All Teachers</option>
        </select>
      </div>
      <div class="al-fg">
        <label><i class="fas fa-layer-group"></i> Class</label>
        <select id="fClass" class="al-ctrl" onchange="applyFilters()">
          <option value="">All Classes</option>
        </select>
      </div>
      <div class="al-fg">
        <label><i class="fas fa-calendar-alt"></i> Session</label>
        <select id="fSession" class="al-ctrl" onchange="applyFilters()">
          <option value="">All Sessions</option>
        </select>
      </div>
      <div class="al-fg">
        <label><i class="fas fa-calendar-day"></i> From Date</label>
        <input type="date" id="fDateFrom" class="al-ctrl al-date" onchange="applyFilters()">
      </div>
      <div class="al-fg">
        <label><i class="fas fa-calendar-day"></i> To Date</label>
        <input type="date" id="fDateTo" class="al-ctrl al-date" onchange="applyFilters()">
      </div>
    </div>

    <div class="al-filter-actions">
      <button class="btn btn-sm btn-outline" onclick="resetFilters()"><i class="fas fa-rotate-left"></i> Reset All</button>
    </div>
  </div>
</div>

<!-- Active filter chips summary -->
<div class="al-active-chips" id="activeChips" style="display:none"></div>

<!-- ════════════════════════════════════════════════════════════
     ACTIVITY FEED
     ════════════════════════════════════════════════════════════ -->
<div class="al-feed-wrap" id="feedTop">
  <div class="al-feed-head-bar">
    <div class="al-quick-dates">
      <button class="al-qd-btn" onclick="quickDate('today',this)"><i class="fas fa-sun"></i> Today</button>
      <button class="al-qd-btn" onclick="quickDate('week',this)"><i class="fas fa-calendar-week"></i> Last 7 Days</button>
      <button class="al-qd-btn" onclick="quickDate('month',this)"><i class="fas fa-calendar"></i> This Month</button>
    </div>
    <span id="resultCount" style="font-size:12.5px;color:var(--text-muted);font-weight:600"></span>
  </div>

  <div id="feedBody">
    <div style="text-align:center;padding:48px"><i class="fas fa-spinner spin" style="font-size:24px;color:var(--text-muted)"></i></div>
  </div>

  <div id="paginationBar"></div>
</div>
<div class="ems-note"><i class="fas fa-broom"></i> Activity records are kept for 1 year. Older ones are deleted automatically.</div>

<!-- ── Note about students ─────────────────────────────────────── -->
<div class="alert alert-info" style="margin-top:16px">
  <i class="fas alert-info-icon fa-circle-info"></i>
  <div>
    <strong>About student activity:</strong>
    Students only appear here for account actions like logging in or out — they
    don't create or modify academic records. Attendance, marks, and other data
    changes always show under the teacher or admin who performed them.
  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>