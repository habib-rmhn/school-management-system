/* EMS admin - activity-log page */
/* ════════════════════════════════════════════════════════════════
   ACTIVITY LOG — Full AJAX JS  (mirrors login-logs.php pattern)
   ════════════════════════════════════════════════════════════════ */
const AJAX_URL = EMS.base + '/admin/ajax/activity-log';
const BASE_JS  = EMS.base;

const AVATARS = {
  student_male:   BASE_JS + '/assets/images/student-avatar-m.jpg',
  student_female: BASE_JS + '/assets/images/student-avatar-f.jpg',
  teacher_male:   BASE_JS + '/assets/images/teacher-avatar-m.jpg',
  teacher_female: BASE_JS + '/assets/images/teacher-avatar-f.jpg',
  admin:          BASE_JS + '/assets/images/admin-avatar.jpg',
};

const pager = EMS.pager({ inside: 'paginationBar', key: 'logs', draw: () => loadLogs(), top: 'feedTop' });
let request = 0; // number of the newest list request; older answers are ignored
let roleFilter     = '';
let searchDebounce = null;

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
function fmtDateShort(dt) {
  if (!dt) return '—';
  const d = new Date(dt.replace(' ', 'T'));
  return d.toLocaleDateString('en-GB', { day:'2-digit', month:'short' }) + ', ' +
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

/* ════════════════════════════════════════════════════════════════
   FILTER PANEL
   ════════════════════════════════════════════════════════════════ */
function toggleFilterPanel() {
  document.getElementById('filterHead').classList.toggle('open');
  document.getElementById('filterBody').classList.toggle('open');
}

function setRoleChip(btn, role) {
  roleFilter = role;
  document.querySelectorAll('.al-role-chip').forEach(c => c.classList.toggle('active', c === btn));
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
  document.getElementById('fSearch').value     = '';
  document.getElementById('fActionType').value = '';
  document.getElementById('fTeacher').value    = '';
  document.getElementById('fClass').value      = '';
  document.getElementById('fSession').value    = '';
  document.getElementById('fDateFrom').value   = '';
  document.getElementById('fDateTo').value     = '';
  roleFilter = '';
  document.querySelectorAll('.al-role-chip').forEach(c => c.classList.toggle('active', c.dataset.role === ''));
  document.querySelectorAll('.al-qd-btn').forEach(b => b.classList.remove('active'));
  pager.first();
  loadLogs();
}

/* Quick date presets */
function quickDate(range, btn) {
  document.querySelectorAll('.al-qd-btn').forEach(b => b.classList.remove('active'));
  const today = new Date();
  const fmt = EMS.ymd;

  if (range === 'today') {
    document.getElementById('fDateFrom').value = fmt(today);
    document.getElementById('fDateTo').value   = fmt(today);
  } else if (range === 'week') {
    const past = new Date(today); past.setDate(past.getDate() - 6);
    document.getElementById('fDateFrom').value = fmt(past);
    document.getElementById('fDateTo').value   = fmt(today);
  } else if (range === 'month') {
    const first = new Date(today.getFullYear(), today.getMonth(), 1);
    document.getElementById('fDateFrom').value = fmt(first);
    document.getElementById('fDateTo').value   = fmt(today);
  }
  btn.classList.add('active');
  pager.first();
  loadLogs();
}

/* ── Active filter chip summary ── */
function renderActiveChips() {
  const chips = [];
  const search   = document.getElementById('fSearch').value.trim();
  const actionTy = document.getElementById('fActionType').value;
  const teacher  = document.getElementById('fTeacher').value;
  const cls      = document.getElementById('fClass').value;
  const session  = document.getElementById('fSession').value;
  const from     = document.getElementById('fDateFrom').value;
  const to       = document.getElementById('fDateTo').value;

  if (roleFilter) chips.push({ key:'role', label: 'Role: ' + roleFilter.charAt(0).toUpperCase() + roleFilter.slice(1) });
  if (search)     chips.push({ key:'search', label: 'Search: "' + search + '"' });
  if (actionTy)   chips.push({ key:'action_type', label: 'Action: ' + (document.querySelector(`#fActionType option[value="${actionTy}"]`)?.textContent || actionTy) });
  if (teacher)    chips.push({ key:'teacher', label: 'Teacher: ' + (document.querySelector(`#fTeacher option[value="${teacher}"]`)?.textContent || teacher) });
  if (cls)        chips.push({ key:'class', label: 'Class: ' + (document.querySelector(`#fClass option[value="${cls}"]`)?.textContent || cls) });
  if (session)    chips.push({ key:'session', label: 'Session: ' + (document.querySelector(`#fSession option[value="${session}"]`)?.textContent || session) });
  if (from || to) chips.push({ key:'date', label: 'Date: ' + (from||'…') + ' → ' + (to||'…') });

  const wrap  = document.getElementById('activeChips');
  const badge = document.getElementById('filterCountBadge');
  badge.textContent = chips.length;
  badge.classList.toggle('show', chips.length > 0);

  if (!chips.length) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  wrap.style.display = 'flex';
  wrap.innerHTML = chips.map(c =>
    `<span class="al-achip">${esc(c.label)} <button onclick="removeChip('${c.key}')"><i class="fas fa-xmark"></i></button></span>`
  ).join('');
}

function removeChip(key) {
  if (key === 'role') {
    roleFilter = '';
    document.querySelectorAll('.al-role-chip').forEach(c => c.classList.toggle('active', c.dataset.role === ''));
  }
  if (key === 'search')       document.getElementById('fSearch').value = '';
  if (key === 'action_type')  document.getElementById('fActionType').value = '';
  if (key === 'teacher')      document.getElementById('fTeacher').value = '';
  if (key === 'class')        document.getElementById('fClass').value = '';
  if (key === 'session')      document.getElementById('fSession').value = '';
  if (key === 'date') { document.getElementById('fDateFrom').value = ''; document.getElementById('fDateTo').value = ''; document.querySelectorAll('.al-qd-btn').forEach(b=>b.classList.remove('active')); }
  pager.first();
  loadLogs();
}

/* ════════════════════════════════════════════════════════════════
   LOAD LOGS
   ════════════════════════════════════════════════════════════════ */
async function loadLogs() {
  const mine = ++request;
  renderActiveChips();

  document.getElementById('feedBody').innerHTML =
    '<div style="text-align:center;padding:48px"><i class="fas fa-spinner spin" style="font-size:24px;color:var(--text-muted)"></i></div>';

  const payload = {
    action: 'fetch_logs',
    role: roleFilter,
    actor: document.getElementById('fTeacher').value,
    action_type: document.getElementById('fActionType').value,
    class_id: document.getElementById('fClass').value,
    session_id: document.getElementById('fSession').value,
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
    document.getElementById('feedBody').innerHTML =
      `<div style="text-align:center;padding:32px;color:var(--red)"><i class="fas fa-triangle-exclamation"></i> ${esc(r.msg)}</div>`;
    return;
  }

  renderStats(r.stats);
  renderFeed(r.logs, r.total);
  pager.server(r.page, r.per_page, r.total);
}

/* ── Stat cards ── */
function renderStats(stats) {
  document.getElementById('alStats').innerHTML = `
    <div class="al-stat">
      <div class="al-stat-icon si-blue"><i class="fas fa-clock-rotate-left"></i></div>
      <div><div class="al-stat-val">${stats.today}</div><div class="al-stat-lbl">Actions Today</div></div>
    </div>
    <div class="al-stat">
      <div class="al-stat-icon si-sky"><i class="fas fa-calendar-week"></i></div>
      <div><div class="al-stat-val">${stats.week}</div><div class="al-stat-lbl">Last 7 Days</div></div>
    </div>
    <div class="al-stat">
      <div class="al-stat-icon si-cyan"><i class="fas fa-user-graduate"></i></div>
      <div><div class="al-stat-val">${stats.student}</div><div class="al-stat-lbl">Student Actions</div></div>
    </div>
    <div class="al-stat">
      <div class="al-stat-icon si-green"><i class="fas fa-chalkboard-teacher"></i></div>
      <div><div class="al-stat-val">${stats.teacher}</div><div class="al-stat-lbl">Teacher Actions</div></div>
    </div>
    <div class="al-stat">
      <div class="al-stat-icon si-purple"><i class="fas fa-user-shield"></i></div>
      <div><div class="al-stat-val">${stats.admin}</div><div class="al-stat-lbl">Admin Actions</div></div>
    </div>`;
}

/* ── Avatar resolution ── */
function avatarFor(log) {
  if (log.actor_photo) {
    return `<img src="${BASE_JS}/${esc(log.actor_photo)}" class="al-avatar" alt=""
             onerror="this.onerror=null;this.src='${AVATARS[log.actor_role + (log.actor_gender === 'female' ? '_female' : '_male')]}'">`;
  }
  return fallbackAvatar(log.actor_role, log.actor_gender, log.actor_name);
}

function fallbackAvatar(role, gender, name) {
  let src;
  if (role === 'admin') src = AVATARS.admin;
  else if (role === 'teacher') src = gender === 'female' ? AVATARS.teacher_female : AVATARS.teacher_male;
  else if (role === 'student') src = gender === 'female' ? AVATARS.student_female : AVATARS.student_male;
  else return `<div class="al-avatar-fallback" style="background:#64748b">${esc((name||'?').trim().charAt(0).toUpperCase() || '?')}</div>`;
  return `<img src="${src}" class="al-avatar" alt="">`;
}

function roleBadge(role) {
  if (role === 'student') return '<span class="al-role-badge arb-student"><i class="fas fa-user-graduate"></i> Student</span>';
  if (role === 'teacher') return '<span class="al-role-badge arb-teacher"><i class="fas fa-chalkboard-teacher"></i> Teacher</span>';
  if (role === 'admin')   return '<span class="al-role-badge arb-admin"><i class="fas fa-user-shield"></i> Admin</span>';
  return '';
}

/* ── Feed rows ── */
function renderFeed(logs, total) {
  document.getElementById('resultCount').textContent = total + ' record' + (total !== 1 ? 's' : '');

  if (!logs.length) {
    document.getElementById('feedBody').innerHTML = `
      <div class="al-empty">
        <i class="fas fa-inbox"></i>
        <h3>No activity found</h3>
        <p>Try adjusting your filters, or check back after the next action is logged.</p>
      </div>`;
    return;
  }

  document.getElementById('feedBody').innerHTML = logs.map(log => `
    <div class="al-row">
      ${avatarFor(log)}
      <div class="al-body">
        <div class="al-main">
          <div class="al-text">
            <span class="al-actor">${esc(log.actor_name)}</span>
            <span style="color:var(--text-light)"> — </span>
            ${log.description}
          </div>
          <div class="al-time-col">
            <div class="al-time">${fmtDateTime(log.logged_at)}</div>
            <div class="al-time-ago">${timeAgo(log.logged_at)}</div>
          </div>
        </div>
        <div class="al-meta-row">
          ${roleBadge(log.actor_role)}
          <span class="al-action-chip" style="background:${log.icon_bg};color:${log.icon_color}">
            <i class="fas ${log.icon}"></i> ${esc(log.action_label)}
          </span>
          <span class="al-mtime al-sub"><i class="fas fa-clock"></i> ${fmtDateShort(log.logged_at)}</span>
        </div>
      </div>
    </div>`).join('');
}

/* ════════════════════════════════════════════════════════════════
   FILTER META (action types, teachers, classes, sessions)
   ════════════════════════════════════════════════════════════════ */
async function loadFilterMeta() {
  const r = await ajax({ action: 'fetch_filter_meta' });
  if (!r.ok) return;

  const actSel = document.getElementById('fActionType');
  (r.action_types || []).forEach(a => {
    const opt = document.createElement('option');
    opt.value = a.value; opt.textContent = a.label;
    actSel.appendChild(opt);
  });

  const teacherSel = document.getElementById('fTeacher');
  (r.teachers || []).forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.sys_uid; opt.textContent = t.full_name;
    teacherSel.appendChild(opt);
  });

  const classSel = document.getElementById('fClass');
  (r.classes || []).forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.class_id; opt.textContent = c.label;
    classSel.appendChild(opt);
  });

  const sessionSel = document.getElementById('fSession');
  (r.sessions || []).forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.session_id; opt.textContent = s.label;
    sessionSel.appendChild(opt);
  });
}

/* ── Init ── */
loadFilterMeta();
loadLogs();
