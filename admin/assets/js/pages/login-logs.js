/* EMS admin - login-logs page */
/* ════════════════════════════════════════════════════════════════
   LOGIN LOGS — Full AJAX JS
   ════════════════════════════════════════════════════════════════ */
const AJAX_URL = EMS.base + '/admin/ajax/login-logs';
const BASE_JS  = EMS.base;

const AVATARS = {
  student_male:   BASE_JS + '/assets/images/student-avatar-m.jpg',
  student_female: BASE_JS + '/assets/images/student-avatar-f.jpg',
  teacher_male:   BASE_JS + '/assets/images/teacher-avatar-m.jpg',
  teacher_female: BASE_JS + '/assets/images/teacher-avatar-f.jpg',
  admin:          BASE_JS + '/assets/images/admin-avatar.jpg',
};

const pager = EMS.pager({ inside: 'paginationBar', key: 'logs', draw: () => loadLogs(), top: 'logsTop' });
let request = 0; // number of the newest list request; older answers are ignored
let roleFilter      = '';
let searchDebounce  = null;

/* ── CSRF ── */
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

/* ── AJAX ── */
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k, v); });
  const res  = await fetch(AJAX_URL, { method:'POST', body:fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

/* ── Date helpers ── */
function fmtDateTime(dt) {
  if (!dt) return '—';
  const d = new Date(dt.replace(' ', 'T'));
  return d.toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }) + ', ' +
         d.toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' });
}
function timeAgo(dt) {
  if (!dt) return '';
  const diffMs = Date.now() - new Date(dt.replace(' ', 'T')).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1)   return 'just now';
  if (mins < 60)  return mins + 'm ago';
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)   return hrs + 'h ago';
  const days = Math.floor(hrs / 24);
  if (days < 30)  return days + 'd ago';
  return Math.floor(days/30) + 'mo ago';
}

/* ── Device icon mapping ── */
function deviceIcon(type) {
  const t = (type || '').toLowerCase();
  if (t.includes('smartphone') || t.includes('mobile')) return 'fa-mobile-screen';
  if (t.includes('tablet')) return 'fa-tablet-screen-button';
  if (t.includes('desktop')) return 'fa-desktop';
  return 'fa-display';
}

/* ════════════════════════════════════════════════════════════════
   FILTER PANEL TOGGLE
   ════════════════════════════════════════════════════════════════ */
function toggleFilterPanel() {
  document.getElementById('filterHead').classList.toggle('open');
  document.getElementById('filterBody').classList.toggle('open');
}

function setRoleChip(btn, role) {
  roleFilter = role;
  document.querySelectorAll('.ll-role-chip').forEach(c => c.classList.toggle('active', c === btn));
  pager.first();
  loadLogs();
}

function debouncedFilter() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => { pager.first(); loadLogs(); }, 350);
}

function applyFilters() {
  pager.first();
  loadLogs();
}

function resetFilters() {
  document.getElementById('fSearch').value    = '';
  document.getElementById('fStatus').value    = '';
  document.getElementById('fDevice').value    = '';
  document.getElementById('fDateFrom').value  = '';
  document.getElementById('fDateTo').value    = '';
  roleFilter = '';
  document.querySelectorAll('.ll-role-chip').forEach(c => c.classList.toggle('active', c.dataset.role === ''));
  document.querySelectorAll('.ll-qd-btn').forEach(b => b.classList.remove('active'));
  pager.first();
  loadLogs();
}

/* Quick date presets */
function quickDate(range, btn) {
  document.querySelectorAll('.ll-qd-btn').forEach(b => b.classList.remove('active'));
  const today = new Date();
  const fmt = EMS.ymd;

  if (range === 'today') {
    document.getElementById('fDateFrom').value = fmt(today);
    document.getElementById('fDateTo').value   = fmt(today);
    btn.classList.add('active');
  } else if (range === 'week') {
    const past = new Date(today); past.setDate(past.getDate() - 6);
    document.getElementById('fDateFrom').value = fmt(past);
    document.getElementById('fDateTo').value   = fmt(today);
    btn.classList.add('active');
  } else if (range === 'month') {
    const first = new Date(today.getFullYear(), today.getMonth(), 1);
    document.getElementById('fDateFrom').value = fmt(first);
    document.getElementById('fDateTo').value   = fmt(today);
    btn.classList.add('active');
  }
  pager.first();
  loadLogs();
}

/* ── Build active-filter chip summary ── */
function renderActiveChips() {
  const chips = [];
  const search = document.getElementById('fSearch').value.trim();
  const status = document.getElementById('fStatus').value;
  const device = document.getElementById('fDevice').value;
  const from   = document.getElementById('fDateFrom').value;
  const to     = document.getElementById('fDateTo').value;

  if (roleFilter) chips.push({ key:'role', label: 'Role: ' + roleFilter.charAt(0).toUpperCase() + roleFilter.slice(1) });
  if (search)     chips.push({ key:'search', label: 'Search: "' + search + '"' });
  if (status)     chips.push({ key:'status', label: status === 'success' ? 'Successful only' : 'Failed only' });
  if (device)     chips.push({ key:'device', label: 'Device: ' + device });
  if (from || to) chips.push({ key:'date', label: 'Date: ' + (from||'…') + ' → ' + (to||'…') });

  const wrap = document.getElementById('activeChips');
  const badge = document.getElementById('filterCountBadge');
  badge.textContent = chips.length;
  badge.classList.toggle('show', chips.length > 0);

  if (!chips.length) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  wrap.style.display = 'flex';
  wrap.innerHTML = chips.map(c =>
    `<span class="ll-achip">${esc(c.label)} <button onclick="removeChip('${c.key}')"><i class="fas fa-xmark"></i></button></span>`
  ).join('');
}

function removeChip(key) {
  if (key === 'role') {
    roleFilter = '';
    document.querySelectorAll('.ll-role-chip').forEach(c => c.classList.toggle('active', c.dataset.role === ''));
  }
  if (key === 'search') document.getElementById('fSearch').value = '';
  if (key === 'status') document.getElementById('fStatus').value = '';
  if (key === 'device') document.getElementById('fDevice').value = '';
  if (key === 'date') { document.getElementById('fDateFrom').value = ''; document.getElementById('fDateTo').value = ''; document.querySelectorAll('.ll-qd-btn').forEach(b=>b.classList.remove('active')); }
  pager.first();
  loadLogs();
}

/* ════════════════════════════════════════════════════════════════
   LOAD LOGS
   ════════════════════════════════════════════════════════════════ */
async function loadLogs() {
  const mine = ++request;
  renderActiveChips();

  document.getElementById('logsBody').innerHTML =
    '<tr><td colspan="7" style="text-align:center;padding:48px"><i class="fas fa-spinner spin" style="font-size:24px;color:var(--text-muted)"></i></td></tr>';

  const payload = {
    action: 'fetch_logs',
    role: roleFilter,
    status: document.getElementById('fStatus').value,
    device: document.getElementById('fDevice').value,
    date_from: document.getElementById('fDateFrom').value,
    date_to: document.getElementById('fDateTo').value,
    search: document.getElementById('fSearch').value.trim(),
    page: pager.page,
    per_page: pager.size,
  };

  const r = await ajax(payload);
  if (mine !== request) return;
  if (!r.ok) {
    pager.clear();
    document.getElementById('logsBody').innerHTML =
      `<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--red)"><i class="fas fa-triangle-exclamation"></i> ${esc(r.msg)}</td></tr>`;
    return;
  }

  renderStats(r.stats);
  renderTable(r.logs, r.total);
  pager.server(r.page, r.per_page, r.total);
}

/* ── Stat cards ── */
function renderStats(stats) {
  document.getElementById('llStats').innerHTML = `
    <div class="ll-stat">
      <div class="ll-stat-icon si-blue"><i class="fas fa-right-to-bracket"></i></div>
      <div><div class="ll-stat-val">${stats.today}</div><div class="ll-stat-lbl">Logins Today</div></div>
    </div>
    <div class="ll-stat">
      <div class="ll-stat-icon si-red"><i class="fas fa-triangle-exclamation"></i></div>
      <div><div class="ll-stat-val" style="color:${stats.failed_today>0?'var(--red)':'var(--text)'}">${stats.failed_today}</div><div class="ll-stat-lbl">Failed Today</div></div>
    </div>
    <div class="ll-stat">
      <div class="ll-stat-icon si-green"><i class="fas fa-calendar-week"></i></div>
      <div><div class="ll-stat-val">${stats.week}</div><div class="ll-stat-lbl">Last 7 Days</div></div>
    </div>
    <div class="ll-stat">
      <div class="ll-stat-icon si-purple"><i class="fas fa-globe"></i></div>
      <div><div class="ll-stat-val">${stats.unique_ips_week}</div><div class="ll-stat-lbl">Unique IPs (7d)</div></div>
    </div>`;
}

/* ── Table rows ── */
function renderTable(logs, total) {
  document.getElementById('resultCount').textContent = total + ' record' + (total !== 1 ? 's' : '');

  if (!logs.length) {
    document.getElementById('logsBody').innerHTML = `<tr><td colspan="7">
      <div class="ll-empty">
        <i class="fas fa-shield-halved"></i>
        <h3>No login records found</h3>
        <p>Try adjusting your filters, or check back after the next login.</p>
      </div>
    </td></tr>`;
    return;
  }

  document.getElementById('logsBody').innerHTML = logs.map(log => {
    const isKnown = !!log.is_known;
    const role    = log.display_role;

    // Avatar / fallback
    const avatarHtml = avatarFor(log, role, isKnown);

    const roleBadge = !isKnown
      ? '<span class="ll-role-badge lrb-unknown"><i class="fas fa-triangle-exclamation"></i> Unknown</span>'
      : role === 'student' ? '<span class="ll-role-badge lrb-student"><i class="fas fa-user-graduate"></i> Student</span>'
      : role === 'teacher' ? '<span class="ll-role-badge lrb-teacher"><i class="fas fa-chalkboard-teacher"></i> Teacher</span>'
      : '<span class="ll-role-badge lrb-admin"><i class="fas fa-user-shield"></i> Admin</span>';

    const nameLine = isKnown
      ? esc(log.display_name)
      : `<span class="ll-unknown">"${esc(log.display_name)}"</span>`;
    const metaLine = isKnown
      ? (role === 'student' ? esc(log.display_id || '') : '')
      : 'No matching account';

    const statusPill = log.success
      ? '<span class="ll-status-pill llsp-ok"><i class="fas fa-circle-check"></i> Success</span>'
      : '<span class="ll-status-pill llsp-fail"><i class="fas fa-circle-xmark"></i> Failed</span>';

    const historyBtn = isKnown
      ? `<button class="ll-history-btn" title="View full history for this account" onclick="openHistoryDrawer(${log.log_id}, ${esc(JSON.stringify(log.display_name))})"><i class="fas fa-list"></i></button>`
      : '';

    return `<tr class="${!log.success ? 'row-failed' : ''}">
      <td>
        <div class="ll-user-cell">
          ${avatarHtml}
          <div>
            <div class="ll-uname">${nameLine}</div>
            ${metaLine ? `<div class="ll-umeta">${esc(metaLine)}</div>` : ''}
          </div>
        </div>
      </td>
      <td>${roleBadge}</td>
      <td>
        <div class="ll-device-cell">
          <div class="ll-device-icon"><i class="fas ${deviceIcon(log.device_type)}"></i></div>
          <div>
            <div class="ll-device-name">${esc(log.device_type || 'Unknown')}</div>
            <div class="ll-device-sub">${esc(log.browser || '')}${log.os ? ' · ' + esc(log.os) : ''}</div>
          </div>
        </div>
      </td>
      <td>
        <div class="ll-ip">${esc(log.ip_address || '—')}</div>
        <div class="ll-location"><i class="fas fa-location-dot" style="font-size:9px"></i> ${esc(log.location || 'Unknown')}</div>
      </td>
      <td>
        <div class="ll-time">${fmtDateTime(log.login_at)}</div>
        <div class="ll-time-ago">${timeAgo(log.login_at)}</div>
      </td>
      <td>${statusPill}</td>
      <td>${historyBtn}</td>
    </tr>`;
  }).join('');
}

/* ── Avatar resolution ──
   Known users: real photo if available, else the role+gender default
   avatar image (never a plain colored letter — those images exist for
   exactly this purpose). Unknown/failed attempts: a letter from whatever
   name was actually typed, or a plain em dash if there's nothing usable
   to show (blank input, deleted account). */
function avatarFor(log, role, isKnown) {
  if (isKnown) {
    if (log.display_photo) {
      return `<img src="${BASE_JS}/${esc(log.display_photo)}" class="ll-avatar" alt=""
               onerror="this.onerror=null;this.src='${avatarSrc(role, log.display_gender)}'">`;
    }
    return roleAvatar(role, log.display_gender);
  }
  return unknownAvatar(log.display_name);
}

function avatarSrc(role, gender) {
  if (role === 'admin') return AVATARS.admin;
  return AVATARS[(role === 'teacher' ? 'teacher' : 'student') + (gender === 'female' ? '_female' : '_male')];
}
function roleAvatar(role, gender) {
  return `<img src="${avatarSrc(role, gender)}" class="ll-avatar" alt="">`;
}

function unknownAvatar(name) {
  const trimmed  = (name || '').trim();
  // Placeholder strings like "(blank)" or "(deleted account)" carry no
  // usable identity — show an em dash. Anything else typed into the login
  // box shows its first character as a letter.
  const isPlaceholder = !trimmed || trimmed.startsWith('(');
  const initial = isPlaceholder ? '—' : esc(trimmed.charAt(0).toUpperCase());
  return `<div class="ll-avatar-fallback" style="background:#dc2626">${initial}</div>`;
}

/* ════════════════════════════════════════════════════════════════
   FILTER META (device dropdown options)
   ════════════════════════════════════════════════════════════════ */
async function loadFilterMeta() {
  const r = await ajax({ action: 'fetch_filter_meta' });
  if (!r.ok) return;
  const sel = document.getElementById('fDevice');
  (r.devices || []).forEach(d => {
    const opt = document.createElement('option');
    opt.value = d; opt.textContent = d;
    sel.appendChild(opt);
  });
}

/* ════════════════════════════════════════════════════════════════
   HISTORY DRAWER (drill-in per account)
   ════════════════════════════════════════════════════════════════ */
function openHistoryDrawer(logId, displayName) {
  document.getElementById('lldOverlay').classList.add('open');
  document.getElementById('lldDrawer').classList.add('open');
  document.body.style.overflow = 'hidden';

  document.getElementById('lldTitle').textContent = displayName;
  document.getElementById('lldSub').textContent = 'Full login history for this account';
  document.getElementById('lldStats').innerHTML = '';
  historyPager.clear();
  document.getElementById('lldBody').innerHTML =
    '<div style="text-align:center;padding:32px"><i class="fas fa-spinner spin" style="font-size:22px;color:var(--text-muted)"></i></div>';

  historyLog = logId;
  historyPager.first();
  loadHistory();
}

let historyLog = 0;
const historyPager = EMS.pager({ inside: 'lldPager', key: 'login_history', draw: () => loadHistory(), top: 'lldBody' });

async function loadHistory() {
  const logId = historyLog;
  // The browser only ever has log_id, never the raw sys_uid (it's
  // intentionally stripped from every row for privacy). The server
  // resolves log_id -> sys_uid internally and returns the full history.
  const r = await ajax({ action: 'get_history_by_log', log_id: logId, page: historyPager.page, per_page: historyPager.size });
  if (logId !== historyLog) return;
  if (!r.ok) {
    historyPager.clear();
    document.getElementById('lldBody').innerHTML =
      `<div style="text-align:center;padding:32px;color:var(--red)"><i class="fas fa-triangle-exclamation"></i> ${esc(r.msg || 'Failed to load history.')}</div>`;
    return;
  }
  renderHistoryResult(r);
  historyPager.server(r.page, r.per_page, r.stats.total_attempts);
  document.getElementById('lldBody').scrollTop = 0;
}

function renderHistoryResult(r) {
  document.getElementById('lldStats').innerHTML = `
    <div class="lld-stat-box"><div class="lld-stat-val">${r.stats.total_attempts}</div><div class="lld-stat-lbl">Total Attempts</div></div>
    <div class="lld-stat-box"><div class="lld-stat-val" style="color:${r.stats.failed_attempts>0?'var(--red)':'var(--text)'}">${r.stats.failed_attempts}</div><div class="lld-stat-lbl">Failed</div></div>
    <div class="lld-stat-box"><div class="lld-stat-val" style="font-size:12px">${r.stats.last_success ? fmtDateTime(r.stats.last_success).split(',')[0] : '—'}</div><div class="lld-stat-lbl">Last Success</div></div>`;

  if (!r.logs.length) {
    document.getElementById('lldBody').innerHTML = '<div class="ll-empty" style="padding:24px"><i class="fas fa-inbox"></i><p>No history found.</p></div>';
    return;
  }

  document.getElementById('lldBody').innerHTML = r.logs.map(log => `
    <div class="lld-entry">
      <div class="lld-entry-icon" style="background:${log.success?'var(--green-bg)':'var(--red-bg)'};color:${log.success?'var(--green)':'var(--red)'}">
        <i class="fas ${log.success?'fa-circle-check':'fa-circle-xmark'}"></i>
      </div>
      <div class="lld-entry-info">
        <div><strong>${fmtDateTime(log.login_at)}</strong></div>
        <div class="lld-entry-meta">
          ${esc(log.device_type||'Unknown')} · ${esc(log.browser||'')} ${esc(log.os||'')}<br>
          IP: ${esc(log.ip_address||'—')} · ${esc(log.location||'Unknown')}
        </div>
      </div>
    </div>`).join('');
}

function closeHistoryDrawer() {
  document.getElementById('lldOverlay').classList.remove('open');
  document.getElementById('lldDrawer').classList.remove('open');
  document.body.style.overflow = '';
  historyLog = 0;
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeHistoryDrawer(); });

/* ── Init ── */
loadFilterMeta();
loadLogs();
