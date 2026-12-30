/* EMS admin - sessions page */
/* ═══════════════════════════════════════════════════════════════
   SESSIONS — Full AJAX, zero page reloads
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL   = EMS.base + '/admin/ajax/sessions';
const CURR_YEAR  = EMS.page.year;

// State — JS owns this
let sessions     = EMS.page.sessions;
let existingYears= EMS.page.existingYears;

// ── CSRF ────────────────────────────────────────────────────────
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

// ── AJAX ────────────────────────────────────────────────────────
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k, v); });
  const res  = await fetch(AJAX_URL, { method:'POST', body:fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

// ── Escape HTML ──────────────────────────────────────────────────
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── Format date ──────────────────────────────────────────────────
function fmtDate(d) {
  if (!d) return null;
  const parts = d.split('-');
  if (parts.length < 3) return d;
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return parseInt(parts[2]) + ' ' + months[parseInt(parts[1])-1] + ' ' + parts[0];
}

// ── Render banner ────────────────────────────────────────────────
function renderBanner() {
  const cur = sessions.find(s => parseInt(s.is_current));
  const wrap = document.getElementById('bannerWrap');

  if (!cur) {
    wrap.innerHTML =
      '<div class="no-current-banner">' +
        '<i class="fas fa-triangle-exclamation"></i>' +
        '<p><strong>No active session set!</strong> ' +
        'Student admission, exams, attendance, and payments all require an active session. ' +
        'Click <strong>"Set as Current"</strong> on an existing session or create a new one.</p>' +
      '</div>';
    return;
  }

  const sd = fmtDate(cur.start_date);
  const ed = fmtDate(cur.end_date);
  const dateStr = sd ? (ed ? sd + ' – ' + ed : sd) : '';

  wrap.innerHTML =
    '<div class="current-banner" style="margin-bottom:24px">' +
      '<div class="cb-left">' +
        '<div class="cb-icon"><i class="fas fa-calendar-check"></i></div>' +
        '<div>' +
          '<div class="cb-title">Current Active Session</div>' +
          '<div class="cb-year">' + esc(cur.session_year) + '</div>' +
          '<div class="cb-label">' + esc(cur.label) + (dateStr ? ' &nbsp;·&nbsp; ' + esc(dateStr) : '') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="cb-meta">' +
        '<div class="cb-stat"><div class="cb-stat-val">' + (cur.active_enrollments||0) + '</div><div class="cb-stat-lbl">Active Students</div></div>' +
        '<div class="cb-divider"></div>' +
        '<div class="cb-stat"><div class="cb-stat-val">' + (cur.total_enrollments||0) + '</div><div class="cb-stat-lbl">Total Enrolled</div></div>' +
        '<div class="cb-divider"></div>' +
        '<div class="cb-stat"><div class="cb-stat-val">' + (cur.exam_count||0) + '</div><div class="cb-stat-lbl">Exams Created</div></div>' +
      '</div>' +
    '</div>';
}

// ── Render session list ──────────────────────────────────────────
function renderList() {
  const list = document.getElementById('sessionList');
  document.getElementById('hdrCount').textContent = sessions.length + ' session' + (sessions.length !== 1 ? 's' : '') + ' total';

  if (sessions.length === 0) {
    list.innerHTML =
      '<div style="text-align:center;padding:56px 24px;color:var(--text-muted)">' +
        '<i class="fas fa-calendar-xmark" style="font-size:44px;color:var(--text-light);display:block;margin-bottom:16px"></i>' +
        '<h3 style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px">No sessions yet</h3>' +
        '<p style="margin-bottom:20px">Create your first academic session to get started.</p>' +
        '<button class="btn btn-primary" onclick="openCreateModal()"><i class="fas fa-plus"></i> Create First Session</button>' +
      '</div>';
    return;
  }

  // Find current session label for "Set Current" modal body
  const currentLabel = (sessions.find(s => parseInt(s.is_current))?.label) || '';

  let html = '';
  sessions.forEach(s => {
    const isCurrent = parseInt(s.is_current);
    const totalData = parseInt(s.total_enrollments||0) + parseInt(s.exam_count||0) + parseInt(s.routine_count||0);
    const canDelete = !isCurrent && totalData === 0;
    const sd = fmtDate(s.start_date);
    const ed = fmtDate(s.end_date);
    const label = esc(s.label || 'Session ' + s.session_year);

    let delTip = isCurrent
      ? 'Cannot delete the active session.'
      : 'Has data (' + [
          parseInt(s.total_enrollments||0) > 0 ? s.total_enrollments + ' students' : '',
          parseInt(s.exam_count||0) > 0         ? s.exam_count + ' exams' : '',
          parseInt(s.routine_count||0) > 0       ? s.routine_count + ' routines' : '',
        ].filter(Boolean).join(', ') + '). Cannot delete.';

    html +=
      '<div class="session-row' + (isCurrent ? ' is-current' : '') + '" id="srow-' + s.session_id + '">' +
        '<div class="session-year-badge">' + esc(s.session_year) + '</div>' +
        '<div class="session-info">' +
          '<div class="session-label-text">' +
            label +
            (isCurrent ? ' <span class="current-tag"><i class="fas fa-circle-check"></i> Active</span>' : '') +
          '</div>' +
          '<div class="session-dates">' +
            (sd ? '<span><i class="fas fa-calendar-day"></i> ' + esc(sd) + (ed ? ' – ' + esc(ed) : '') + '</span>' :
                  '<span style="color:var(--text-light)"><i class="fas fa-calendar-xmark"></i> No dates set</span>') +
            '<span class="mobile-stats" style="display:none">' +
              '<i class="fas fa-users"></i> ' + (s.active_enrollments||0) + ' students' +
              ' &nbsp;·&nbsp; ' +
              '<i class="fas fa-file-alt"></i> ' + (s.exam_count||0) + ' exams' +
            '</span>' +
          '</div>' +
        '</div>' +
        '<div class="session-stats">' +
          '<div class="ss-stat"><div class="ss-val">' + (s.active_enrollments||0) + '</div><div class="ss-lbl">Active Students</div></div>' +
          '<div class="ss-divider"></div>' +
          '<div class="ss-stat"><div class="ss-val">' + (s.total_enrollments||0) + '</div><div class="ss-lbl">Total Enrolled</div></div>' +
          '<div class="ss-divider"></div>' +
          '<div class="ss-stat"><div class="ss-val">' + (s.exam_count||0) + '</div><div class="ss-lbl">Exams</div></div>' +
        '</div>' +
        '<div class="session-actions">' +
          (!isCurrent
            ? '<button class="btn btn-sm btn-primary" onclick=\'doSetCurrent(' + s.session_id + ',' + EMS.arg(s.label) + ',' + EMS.arg(currentLabel) + ')\'>' +
                '<i class="fas fa-circle-check"></i> Set Current</button>'
            : '<span class="btn btn-sm" style="background:var(--green-bg);color:var(--green);border:1px solid var(--green-border);cursor:default;pointer-events:none">' +
                '<i class="fas fa-circle-check"></i> Current</span>'
          ) +
          '<button class="btn btn-sm btn-outline" onclick=\'openEditModal(' + s.session_id + ')\'>' +
            '<i class="fas fa-pen"></i> Edit</button>' +
          (canDelete
            ? '<button class="btn btn-sm btn-danger" onclick=\'doDelete(' + s.session_id + ',' + EMS.arg(s.label) + ')\'>' +
                '<i class="fas fa-trash"></i></button>'
            : '<div class="btn-del-disabled" tabindex="0">' +
                '<i class="fas fa-trash"></i>' +
                '<span class="del-tip">' + esc(delTip) + '</span>' +
              '</div>'
          ) +
        '</div>' +
      '</div>';
  });

  list.innerHTML = html;
}

// ── Full render ──────────────────────────────────────────────────
function render() {
  renderBanner();
  renderList();
}

// ── Create Modal ─────────────────────────────────────────────────
let setCurrentChecked = !sessions.some(s => parseInt(s.is_current));

function openCreateModal() {
  const currentLabel = sessions.find(s => parseInt(s.is_current))?.label || '';
  setCurrentChecked = !sessions.some(s => parseInt(s.is_current));

  // Year pills
  let pills = '';
  for (let y = CURR_YEAR - 1; y <= CURR_YEAR + 3; y++) {
    const exists = existingYears.includes(y);
    pills += '<div class="year-pill' + (exists ? ' disabled' : '') + '" data-year="' + y + '"' +
      (!exists ? ' onclick="mdSelectYear(' + y + ')"' : '') + '>' +
      y + (exists ? ' <i class="fas fa-check" style="font-size:9px;color:var(--green)"></i>' : '') +
      '</div>';
  }

  const body =
    '<div style="margin-bottom:14px">' +
      '<div class="year-pills" id="mdYearPills">' + pills + '</div>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">Year<span class="req">*</span></label>' +
      '<input type="number" id="mdYear" class="form-control" placeholder="e.g. ' + (CURR_YEAR+1) + '" min="2000" max="2099" oninput="mdSyncPills();mdSyncLabel()">' +
      '<div class="form-hint"><i class="fas fa-circle-info"></i> January start year</div>' +
    '</div>' +
    '<div class="sess-form-grid" style="grid-template-columns:1fr 1fr">' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Start Date</label>' +
        '<input type="date" id="mdStart" class="form-control">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">End Date</label>' +
        '<input type="date" id="mdEnd" class="form-control">' +
      '</div>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">Label <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(auto-filled, editable)</span></label>' +
      '<input type="text" id="mdLabel" class="form-control" placeholder="e.g. Session ' + (CURR_YEAR+1) + '" maxlength="40">' +
    '</div>' +
    '<div class="toggle-wrap' + (setCurrentChecked ? ' checked' : '') + '" id="mdToggleWrap" onclick="mdToggleCurrent()">' +
      '<div class="toggle-switch"></div>' +
      '<input type="checkbox" id="mdSetCurrent"' + (setCurrentChecked ? ' checked' : '') + ' style="display:none">' +
      '<div class="toggle-text">' +
        '<div class="toggle-title">Set as Current Session</div>' +
        '<div class="toggle-desc" id="mdToggleDesc">' +
          (currentLabel
            ? '<strong style="color:var(--amber)">Warning: This will replace <em>' + esc(currentLabel) + '</em> as the active session.</strong>'
            : '<strong style="color:var(--primary)">Recommended — no session is currently active.</strong>') +
        '</div>' +
      '</div>' +
    '</div>';

  window.openModal({
    icon:         'fa-calendar-plus',
    iconClass:    'icon-success',
    title:        'Create New Session',
    body:         body,
    confirmLabel: 'Create Session',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm:    doCreate,
  });

 // setTimeout(() => { document.getElementById('mdYear')?.focus(); }, 80);
}

function mdSelectYear(y) {
  const inp = document.getElementById('mdYear');
  if (inp) inp.value = y;
  const s = document.getElementById('mdStart');
  const e = document.getElementById('mdEnd');
  if (s && !s.value) s.value = y + '-01-01';
  if (e && !e.value) e.value = y + '-12-31';
  mdSyncPills();
  mdSyncLabel();
}

function mdSyncPills() {
  const val = parseInt(document.getElementById('mdYear')?.value || '0');
  document.querySelectorAll('#mdYearPills .year-pill:not(.disabled)').forEach(p => {
    p.classList.toggle('selected', parseInt(p.dataset.year) === val);
  });
}

function mdSyncLabel() {
  const y = document.getElementById('mdYear')?.value?.trim();
  const l = document.getElementById('mdLabel');
  if (!y || isNaN(y) || !l) return;
  if (!l.dataset.edited) l.value = 'Session ' + y;
}

function mdToggleCurrent() {
  const wrap = document.getElementById('mdToggleWrap');
  const chk  = document.getElementById('mdSetCurrent');
  if (!wrap || !chk) return;
  chk.checked = !chk.checked;
  wrap.classList.toggle('checked', chk.checked);
}

// ── Create action ────────────────────────────────────────────────
async function doCreate() {
  const year  = (document.getElementById('mdYear')?.value   || '').trim();
  const label = (document.getElementById('mdLabel')?.value  || '').trim();
  const start = document.getElementById('mdStart')?.value   || '';
  const end   = document.getElementById('mdEnd')?.value     || '';
  const setCur= document.getElementById('mdSetCurrent')?.checked ? 1 : 0;

  if (!year) { showToast('warning', 'Required', 'Please enter or select a year.'); openCreateModal(); return; }

  showToast('info', 'Saving…', '', 3000);
  const res = await ajax({ action:'create', session_year:year, label:label||('Session '+year), start_date:start, end_date:end, set_current:setCur });

  if (!res.ok) { showToast('danger', 'Error', res.msg); openCreateModal(); return; }

  sessions = res.sessions;
  existingYears = sessions.map(s => parseInt(s.session_year));
  showToast('success', 'Created!', res.msg);
  render();
}

// ── Edit Modal ───────────────────────────────────────────────────
let editingId = null;

function openEditModal(sid) {
  editingId = sid;
  const s = sessions.find(x => parseInt(x.session_id) === sid);
  if (!s) return;

  const body =
    '<div class="alert alert-info" style="padding:10px 14px;font-size:12.5px;margin-bottom:16px">' +
      '<i class="fas fa-lock"></i> Year <strong>' + esc(s.session_year) + '</strong> is fixed and cannot be changed.' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">Label <span class="req">*</span></label>' +
      '<input type="text" id="editLabel" class="form-control" value="' + esc(s.label||'') + '" maxlength="40">' +
    '</div>' +
    '<div class="sess-form-grid" style="grid-template-columns:1fr 1fr">' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Start Date</label>' +
        '<input type="date" id="editStart" class="form-control" value="' + esc(s.start_date||'') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">End Date</label>' +
        '<input type="date" id="editEnd" class="form-control" value="' + esc(s.end_date||'') + '">' +
      '</div>' +
    '</div>';

  window.openModal({
    icon:         'fa-pen',
    iconClass:    'icon-info',
    title:        '<span class="md-title-row">' +
                    '<span class="md-title-text">Edit Session</span>' +
                    '<span class="md-class-chip">' + esc(s.label || 'Session ' + s.session_year) + '</span>' +
                  '</span>',
    subtitle:     '',
    body:         body,
    confirmLabel: 'Save Changes',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm:    doEdit,
  });

 // setTimeout(() => { document.getElementById('editLabel')?.focus(); }, 80);
}

async function doEdit() {
  const label = (document.getElementById('editLabel')?.value || '').trim();
  const start = document.getElementById('editStart')?.value || '';
  const end   = document.getElementById('editEnd')?.value   || '';

  if (!label) { showToast('warning', 'Required', 'Label cannot be empty.'); openEditModal(editingId); return; }

  showToast('info', 'Saving…', '', 3000);
  const res = await ajax({ action:'edit', session_id:editingId, label, start_date:start, end_date:end });

  if (!res.ok) { showToast('danger', 'Error', res.msg); openEditModal(editingId); return; }

  sessions = res.sessions;
  showToast('success', 'Updated!', res.msg);
  render();
}

// ── Set Current ──────────────────────────────────────────────────
async function doSetCurrent(sid, label, currentLabel) {
  const body = currentLabel
    ? '<strong>' + esc(currentLabel) + '</strong> will be deactivated.<br><strong>' + esc(label) + '</strong> will become the active session for all modules.'
    : '<strong>' + esc(label) + '</strong> will become the active session.';

  window.openModal({
    icon:'fa-circle-check', iconClass:'icon-info',
    title:'Set as Current Session?', subtitle: esc(label),
    body, confirmLabel:'Yes, Set Current', confirmClass:'btn-primary',
    onConfirm: async function() {
      showToast('info', 'Updating…', '', 3000);
      const res = await ajax({ action:'set_current', session_id:sid });
      if (!res.ok) { showToast('danger', 'Error', res.msg); return; }
      sessions = res.sessions;
      showToast('success', 'Done!', res.msg);
      render();
    }
  });
}

// ── Delete ───────────────────────────────────────────────────────
function doDelete(sid, label) {
  window.openModal({
    icon:'fa-trash', iconClass:'icon-danger',
    title:'Delete Session?', subtitle: esc(label),
    body: '<strong>' + esc(label) + '</strong> has no enrollments, exams, or routines.<br>This <strong>cannot be undone</strong>.',
    confirmLabel:'Yes, Delete', confirmClass:'btn-danger',
    onConfirm: async function() {
      showToast('info', 'Deleting…', '', 3000);
      const res = await ajax({ action:'delete', session_id:sid });
      if (!res.ok) { showToast('danger', 'Cannot Delete', res.msg); return; }

      // Animate row out
      const row = document.getElementById('srow-' + sid);
      if (row) {
        row.classList.add('removing');
        setTimeout(() => {
          sessions = res.sessions;
          existingYears = sessions.map(s => parseInt(s.session_year));
          render();
        }, 270);
      } else {
        sessions = res.sessions;
        existingYears = sessions.map(s => parseInt(s.session_year));
        render();
      }
      showToast('success', 'Deleted', res.msg);
    }
  });
}

// ── Mobile: show stats inline in dates row ───────────────────────
function syncMobileStats() {
  const isMobile = window.innerWidth <= 540;
  document.querySelectorAll('.session-stats').forEach(el => {
    el.style.display = isMobile ? 'none' : '';
  });
  document.querySelectorAll('.mobile-stats').forEach(el => {
    el.style.display = isMobile ? 'inline' : 'none';
  });
}
window.addEventListener('resize', syncMobileStats);

// ── Init ─────────────────────────────────────────────────────────
render();
syncMobileStats();

// Keep label in sync when user types year directly
document.addEventListener('input', function(e) {
  if (e.target && e.target.id === 'mdLabel') {
    e.target.dataset.edited = '1';
  }
});
