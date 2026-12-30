<?php
/**
 * EMS Admin — Login Logs
 * Full login/auth history across all roles — students, teachers, admin,
 * and failed attempts against unknown identifiers (security visibility).
 * AJAX-driven: filter, search, paginate, drill into one account's history.
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Login Logs';
$activeNav  = 'login-logs';
$breadcrumb = ['System', 'Login Logs'];

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Login Logs</div>
      <div class="page-sub">
        <i class="fas fa-shield-halved"></i>
        Track every login attempt — device, location, and success/failure
      </div>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     STATS
     ════════════════════════════════════════════════════════════ -->
<div class="ll-stats" id="llStats">
  <div class="ll-stat"><div class="ll-stat-icon si-blue"><i class="fas fa-spinner spin"></i></div><div><div class="ll-stat-val">—</div><div class="ll-stat-lbl">Loading…</div></div></div>
</div>

<!-- ════════════════════════════════════════════════════════════
     FILTER PANEL
     ════════════════════════════════════════════════════════════ -->
<div class="ll-filter-card">
  <div class="ll-filter-head" id="filterHead" onclick="toggleFilterPanel()">
    <div class="ll-filter-head-left">
      <div class="ll-filter-title"><i class="fas fa-filter"></i> Filters</div>
      <span class="ll-filter-badge" id="filterCountBadge">0</span>
      <div class="ll-role-chips" onclick="event.stopPropagation()">
        <button class="ll-role-chip active" data-role="" onclick="setRoleChip(this,'')"><i class="fas fa-layer-group"></i> All</button>
        <button class="ll-role-chip" data-role="student" onclick="setRoleChip(this,'student')"><i class="fas fa-user-graduate"></i> Students</button>
        <button class="ll-role-chip" data-role="teacher" onclick="setRoleChip(this,'teacher')"><i class="fas fa-chalkboard-teacher"></i> Teachers</button>
        <button class="ll-role-chip" data-role="admin" onclick="setRoleChip(this,'admin')"><i class="fas fa-user-shield"></i> Admin</button>
        <button class="ll-role-chip" data-role="unknown" onclick="setRoleChip(this,'unknown')"><i class="fas fa-triangle-exclamation"></i> Unknown</button>
      </div>
    </div>
    <i class="fas fa-chevron-down ll-filter-chevron"></i>
  </div>

  <div class="ll-filter-body" id="filterBody">
    <div class="ll-filter-grid">
      <div class="ll-fg">
        <label><i class="fas fa-magnifying-glass"></i> Search</label>
        <div class="ll-search-wrap">
          <i class="fas fa-search"></i>
          <input type="text" id="fSearch" placeholder="Name, ID, username, or IP…" oninput="debouncedFilter()">
        </div>
      </div>
      <div class="ll-fg">
        <label><i class="fas fa-circle-check"></i> Status</label>
        <select id="fStatus" class="ll-ctrl" onchange="applyFilters()">
          <option value="">All Attempts</option>
          <option value="success">Successful Only</option>
          <option value="failed">Failed Only</option>
        </select>
      </div>
      <div class="ll-fg">
        <label><i class="fas fa-display"></i> Device</label>
        <select id="fDevice" class="ll-ctrl" onchange="applyFilters()">
          <option value="">All Devices</option>
        </select>
      </div>
      <div class="ll-fg"></div>
      <div class="ll-fg">
        <label><i class="fas fa-calendar-day"></i> From Date</label>
        <input type="date" id="fDateFrom" class="ll-ctrl ll-date" onchange="applyFilters()">
      </div>
      <div class="ll-fg">
        <label><i class="fas fa-calendar-day"></i> To Date</label>
        <input type="date" id="fDateTo" class="ll-ctrl ll-date" onchange="applyFilters()">
      </div>
    </div>

    <div class="ll-filter-actions">
      <button class="btn btn-sm btn-outline" onclick="resetFilters()"><i class="fas fa-rotate-left"></i> Reset All</button>
    </div>
  </div>
</div>

<!-- Active filter chips summary -->
<div class="ll-active-chips" id="activeChips" style="display:none"></div>

<!-- ════════════════════════════════════════════════════════════
     TABLE
     ════════════════════════════════════════════════════════════ -->
<div class="ll-table-wrap" id="logsTop">
  <div class="ll-table-head-bar">
    <div class="ll-quick-dates">
      <button class="ll-qd-btn" onclick="quickDate('today',this)"><i class="fas fa-sun"></i> Today</button>
      <button class="ll-qd-btn" onclick="quickDate('week',this)"><i class="fas fa-calendar-week"></i> Last 7 Days</button>
      <button class="ll-qd-btn" onclick="quickDate('month',this)"><i class="fas fa-calendar"></i> This Month</button>
    </div>
    <span id="resultCount" style="font-size:12.5px;color:var(--text-muted);font-weight:600"></span>
  </div>

  <div class="table-wrap">
    <table class="ll-table">
      <thead>
        <tr>
          <th>User</th>
          <th>Role</th>
          <th>Device</th>
          <th>IP / Location</th>
          <th>Time</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody id="logsBody">
        <tr><td colspan="7" style="text-align:center;padding:48px"><i class="fas fa-spinner spin" style="font-size:24px;color:var(--text-muted)"></i></td></tr>
      </tbody>
    </table>
  </div>

  <div id="paginationBar"></div>
</div>
<div class="ems-note"><i class="fas fa-broom"></i> Login records are kept for <?= LOGIN_LOG_DAYS ?> days. Older ones are deleted automatically.</div>

<!-- ════════════════════════════════════════════════════════════
     DRILL-IN DRAWER (per-account login history)
     ════════════════════════════════════════════════════════════ -->
<div class="ll-drawer-overlay" id="lldOverlay" onclick="closeHistoryDrawer()"></div>
<div class="ll-drawer" id="lldDrawer">
  <div class="lld-header">
    <div>
      <div class="lld-title" id="lldTitle">Login History</div>
      <div class="lld-sub" id="lldSub"></div>
    </div>
    <button class="lld-close" onclick="closeHistoryDrawer()"><i class="fas fa-xmark"></i></button>
  </div>
  <div class="lld-stats" id="lldStats"></div>
  <div class="lld-body" id="lldBody">
    <div style="text-align:center;padding:32px"><i class="fas fa-spinner spin" style="font-size:22px;color:var(--text-muted)"></i></div>
  </div>
  <div id="lldPager"></div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>