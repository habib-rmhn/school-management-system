/* EMS admin - teachers page */
/* ═══════════════════════════════════════════════════════════════
   TEACHERS — full AJAX
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL   = EMS.base + '/admin/ajax/teachers';
const BASE_JS    = EMS.base;
const AVT_TEACH_M = EMS.base + '/assets/images/teacher-avatar-m.jpg';
const AVT_TEACH_F = EMS.base + '/assets/images/teacher-avatar-f.jpg';
const PHOTO_BASE = EMS.base + '/uploads/teacher/photos/';

let teachers  = [];
let viewMode  = localStorage.getItem('ems_teachers_view') || 'list';
let editingUid = null;
let _editOrigTeacher = null;
let _sTimer   = null;

// ── CSRF ────────────────────────────────────────────────────────
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

// ── AJAX ────────────────────────────────────────────────────────
async function ajax(data, files) {
  const fd = new FormData();
  data.csrf_token = getToken();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k, v); });
  if (files) Object.entries(files).forEach(([k,f]) => fd.append(k, f));
  const res  = await fetch(AJAX_URL, { method: 'POST', body: fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

// ── Escape ───────────────────────────────────────────────────────
function esc(s) {
  if (!s) return '—';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function escE(s, fb='—') { return (!s || String(s).trim()==='') ? fb : esc(s); }
// Plain attribute/value escaping — no em-dash fallback, safe for <input value="">
function escAttr(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── Global tooltip (fixed position, appended to body — never clipped) ─
function showSaTip(el, text) {
  let tip = document.getElementById('globalSaTip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'globalSaTip';
    tip.className = 'global-sa-tip';
    document.body.appendChild(tip);
  }
  tip.textContent = text;
  tip.classList.add('show');

  const r = el.getBoundingClientRect();
  // Position off-screen first so we can measure its rendered size
  tip.style.left = '-9999px';
  tip.style.top  = '-9999px';
  const tr = tip.getBoundingClientRect();

  let left = r.right - tr.width;
  if (left < 8) left = 8;
  if (left + tr.width > window.innerWidth - 8) left = window.innerWidth - tr.width - 8;

  let top = r.top - tr.height - 6; // prefer above
  if (top < 8) top = r.bottom + 6; // flip below if not enough room

  tip.style.left = left + 'px';
  tip.style.top  = top + 'px';
}
function hideSaTip() {
  const tip = document.getElementById('globalSaTip');
  if (tip) tip.classList.remove('show');
}

// ── Photo URL ────────────────────────────────────────────────────
function avatarFor(gender) {
  return gender === 'female' ? AVT_TEACH_F : AVT_TEACH_M;
}
function photoUrl(t) {
  return t.photo_path ? BASE_JS + '/' + t.photo_path : avatarFor(t.gender);
}

// ── Format date ──────────────────────────────────────────────────
function fmtDate(d) {
  if (!d) return '—';
  const p = d.split('-');
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return p[2] + ' ' + m[+p[1]-1] + ' ' + p[0];
}

// ── Filters ──────────────────────────────────────────────────────
function debounceSearch() { clearTimeout(_sTimer); _sTimer = setTimeout(applyFilters, 350); }

function clearFilters() {
  document.getElementById('fStatus').value = '1';
  document.getElementById('fSearch').value = '';
  applyFilters();
}

const pager = EMS.pager({ after: 'teachersList', key: 'teachers', draw: () => render() });
let lastFilter = '', request = 0;

async function applyFilters() {
  const mine = ++request;
  const filter = {
    action: 'fetch',
    status: document.getElementById('fStatus').value,
    search: document.getElementById('fSearch').value.trim(),
  };
  // Another filter starts at page 1 again. After an edit the same page stays open.
  const same = JSON.stringify(filter) === lastFilter;
  if (!same) { lastFilter = JSON.stringify(filter); pager.first(); pager.clear(); showLoading(); }
  const res = await ajax(filter);
  if (mine !== request) return;
  if (!res.ok) { showLoadError(res.msg); return; }
  teachers = res.teachers || [];
  render();
}

function showLoadError(msg) {
  lastFilter = '';
  document.getElementById('teachersList').innerHTML =
    '<div class="card"><div class="no-teachers"><i class="fas fa-triangle-exclamation"></i><h3>Could not load the list</h3>' +
    '<p>' + esc(msg) + '</p><button class="btn btn-primary" onclick="applyFilters()"><i class="fas fa-rotate-right"></i> Try again</button></div></div>';
}
function showLoading() {
  document.getElementById('teachersList').innerHTML =
    '<div class="no-teachers"><i class="fas fa-spinner spin" style="font-size:36px"></i>' +
    '<h3 style="margin-top:12px;font-weight:500">Loading…</h3></div>';
}

// ── View ─────────────────────────────────────────────────────────
function setView(mode) {
  viewMode = mode;
  localStorage.setItem('ems_teachers_view', mode);
  document.getElementById('btnGrid').classList.toggle('active',  mode==='grid');
  document.getElementById('btnTable').classList.toggle('active', mode==='list');
  render();
}

// ── Render ───────────────────────────────────────────────────────
function render() {
  const total  = teachers.length;
  const active = teachers.filter(t => parseInt(t.is_active)).length;

  document.getElementById('hdrStats').innerHTML =
    '<strong>' + total + '</strong> teacher' + (total!==1?'s':'') + ' found' +
    ' &nbsp;·&nbsp; <span style="color:var(--green);font-weight:600">' + active + ' active</span>' +
    (total-active>0 ? ' <span style="color:var(--text-muted)">' + (total-active) + ' inactive</span>' : '');
  document.getElementById('resultInfo').textContent = total + ' teacher' + (total!==1?'s':'');

  const rows = pager.slice(teachers);
  if (total === 0) {
    document.getElementById('teachersList').innerHTML =
      '<div class="card"><div class="no-teachers">' +
        '<i class="fas fa-chalkboard-teacher"></i>' +
        '<h3>No teachers found</h3>' +
        '<p>Try adjusting the filters or <button onclick="openAddModal()" class="btn btn-sm btn-primary" style="margin-left:4px"><i class="fas fa-plus"></i> Add Teacher</button></p>' +
      '</div></div>';
    return;
  }

  viewMode === 'grid' ? renderGrid(rows) : renderList(rows);
}

// ── Card grid ────────────────────────────────────────────────────
function renderGrid(rows) {
  let html = '<div class="teachers-grid">';
  rows.forEach(t => {
    const active = parseInt(t.is_active);
    const photo  = photoUrl(t);
    const uid    = t.sys_uid;
    const routes = parseInt(t.routine_count || 0);

    html +=
      '<div class="teacher-card' + (active?'':' inactive') + '" onclick=\'viewProfile("' + uid + '")\'>' +
        '<div class="tc-status-dot ' + (active?'active':'inactive') + '"></div>' +
        '<img class="tc-photo" src="' + photo + '" alt="" ' +
             'onerror="this.src=avatarFor(\'' + (t.gender||'') + '\')">' +
        '<div class="tc-name">' + esc(t.full_name) + '</div>' +
        (t.designation ? '<div class="tc-designation">' + esc(t.designation) + '</div>' : '') +
        '<div class="tc-meta">' +
          (t.phone ? '<div><i class="fas fa-phone" style="font-size:10px;color:var(--text-light)"></i> ' + esc(t.phone) + '</div>' : '') +
        '</div>' +
        '<div class="tc-username">@' + esc(t.username) + '</div>' +
        '<div class="tc-actions" onclick="event.stopPropagation()">' +
          '<button class="ta-btn" title="Edit teacher" onclick=\'openEditModal("' + uid + '")\'><i class="fas fa-pen"></i></button>' +
          '<button class="ta-btn" title="Reset password" onclick=\'openResetPwd("' + uid + '",' + EMS.arg(t.full_name) + ')\'><i class="fas fa-key"></i></button>' +
          '<button class="ta-btn ' + (active?'danger':'success') + '" ' +
            'title="' + (active?'Deactivate':'Activate') + '" ' +
            'onclick=\'toggleTeacher("' + uid + '",' + EMS.arg(t.full_name) + ')\'>' +
            '<i class="fas ' + (active?'fa-user-slash':'fa-user-check') + '"></i></button>' +
          (routes === 0
            ? '<button class="ta-btn danger" title="Delete teacher" onclick=\'confirmDelete("' + uid + '",' + EMS.arg(t.full_name) + ')\'><i class="fas fa-trash"></i></button>'
            : '<div class="ta-btn-disabled" tabindex="0" onmouseenter="showSaTip(this,\'Assigned to ' + routes + ' routine slot(s). Remove assignments first.\')" onmouseleave="hideSaTip()" onfocus="showSaTip(this,\'Assigned to ' + routes + ' routine slot(s). Remove assignments first.\')" onblur="hideSaTip()"><i class="fas fa-trash"></i></div>') +
        '</div>' +
      '</div>';
  });
  html += '</div>';
  document.getElementById('teachersList').innerHTML = html;
}

// ── List view ─────────────────────────────────────────────────────
function renderList(rows) {
  let html =
    '<div class="card p-0 mb-0"><div class="teachers-table-wrap">' +
    '<table class="teachers-table"><thead><tr>' +
      '<th style="width:90px"></th>' +
      '<th>Name</th>' +
      '<th>Username</th>' +
      '<th>Phone</th>' +
      '<th style="width:120px">Actions</th>' +
    '</tr></thead><tbody>';

  rows.forEach(t => {
    const active = parseInt(t.is_active);
    const photo  = photoUrl(t);
    const uid    = t.sys_uid;
    const routes = parseInt(t.routine_count || 0);

    html +=
      '<tr class="' + (active?'':'inactive') + '" onclick=\'viewProfile("' + uid + '")\'>' +
        '<td><img class="tbl-photo" src="' + photo + '" alt="" onerror="this.src=avatarFor(\'' + (t.gender||'') + '\')"></td>' +
        '<td>' +
          '<div class="tbl-name">' + esc(t.full_name) + '</div>' +
          (t.designation ? '<div class="tbl-desig">' + esc(t.designation) + '</div>' : '') +
          (!active ? '<span style="font-size:11px;color:var(--text-muted)"><span class="status-dot inactive" style="margin-right:3px"></span>Inactive</span>' : '') +
        '</td>' +
        '<td><span class="tbl-username">@' + esc(t.username) + '</span></td>' +
        '<td>' + escE(t.phone) + '</td>' +
        '<td onclick="event.stopPropagation()"><div class="ta-actions">' +
          '<button class="ta-btn" title="Edit"    onclick=\'openEditModal("' + uid + '")\'><i class="fas fa-pen"></i></button>' +
          '<button class="ta-btn" title="Pwd"     onclick=\'openResetPwd("' + uid + '",' + EMS.arg(t.full_name) + ')\'><i class="fas fa-key"></i></button>' +
          '<button class="ta-btn ' + (active?'danger':'success') + '" ' +
            'title="' + (active?'Deactivate':'Activate') + '" ' +
            'onclick=\'toggleTeacher("' + uid + '",' + EMS.arg(t.full_name) + ')\'>' +
            '<i class="fas ' + (active?'fa-user-slash':'fa-user-check') + '"></i></button>' +
          (routes===0
            ? '<button class="ta-btn danger" title="Delete" onclick=\'confirmDelete("' + uid + '",' + EMS.arg(t.full_name) + ')\'><i class="fas fa-trash"></i></button>'
            : '<div class="ta-btn-disabled" tabindex="0" onmouseenter="showSaTip(this,\'Assigned to ' + routes + ' routine slots.\')" onmouseleave="hideSaTip()" onfocus="showSaTip(this,\'Assigned to ' + routes + ' routine slots.\')" onblur="hideSaTip()"><i class="fas fa-trash"></i></div>') +
        '</div></td>' +
      '</tr>';
  });

  html += '</tbody></table></div></div>';
  document.getElementById('teachersList').innerHTML = html;
}

// ── VIEW PROFILE ─────────────────────────────────────────────────
async function viewProfile(uid) {
  const res = await ajax({ action: 'get_teacher', sys_uid: uid });
  if (!res.ok) { showToast('danger','Error',res.msg); return; }

  const t  = res.teacher;
  const as = res.assignments || [];
  const active = parseInt(t.is_active);
  const photo  = t.photo_path ? BASE_JS + '/' + t.photo_path : avatarFor(t.gender);

  const body =
    '<div class="profile-hd">' +
      '<img class="profile-photo-lg" src="' + photo + '" ' +
           'onerror="this.src=avatarFor(\'' + (t.gender||'') + '\')">' +
      '<div>' +
        '<div class="profile-name">'  + esc(t.full_name)   + '</div>' +
        '<div class="profile-desig">' + escE(t.designation,'Teacher') + '</div>' +
        '<div class="profile-meta">' +
          '<span class="badge ' + (active?'badge-green':'badge-gray') + '">' + (active?'Active':'Inactive') + '</span>' +
          '<span class="badge badge-blue" style="font-family:monospace">@' + esc(t.username) + '</span>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="p-info-grid">' +
      '<div class="p-info-item"><div class="p-info-label">Phone</div><div class="p-info-val">' + escE(t.phone) + '</div></div>' +
      '<div class="p-info-item"><div class="p-info-label">Email</div><div class="p-info-val">' + escE(t.email) + '</div></div>' +
      '<div class="p-info-item"><div class="p-info-label">Joining Date</div><div class="p-info-val">' + fmtDate(t.joining_date) + '</div></div>' +
      '<div class="p-info-item"><div class="p-info-label">Last Login</div><div class="p-info-val">' + fmtDate(t.last_login ? t.last_login.split(' ')[0] : null) + '</div></div>' +
    '</div>' +
    '<div class="assign-section">' +
      '<h4>Assigned Classes &amp; Subjects</h4>' +
      (as.length === 0
        ? '<p style="font-size:13px;color:var(--text-muted)">No routine assignments yet.</p>'
        : as.map(a =>
            '<div class="assign-row">' +
              '<span class="badge ' + (a.is_current?'badge-blue':'badge-gray') + '">' + esc(a.session_label||'') + '</span>' +
              '<span style="font-weight:600">' + esc(a.class_label) + '</span>' +
              (a.subject_name ? '<span style="color:var(--text-muted);font-size:12.5px">· ' + esc(a.subject_name) + '</span>' : '') +
            '</div>'
          ).join('')
      ) +
    '</div>';

  window.openModal({
    icon: 'fa-chalkboard-teacher', iconClass: 'icon-info',
    title: 'Teacher Profile', body,
    confirmLabel: 'Edit Teacher', confirmClass: 'btn-primary',
    cancelLabel: 'Close',
    onConfirm: function() { openEditModal(uid); },
  });
}

// ── ADD modal ────────────────────────────────────────────────────
function openAddModal() {
  editingUid = null;
  _editOrigTeacher = null;
  const body = buildTeacherForm(null);
  window.openModal({
    icon:'fa-user-plus', iconClass:'icon-success',
    title:'Add New Teacher', body,
    confirmLabel:'Add Teacher', confirmClass:'btn-success',
    cancelLabel:'Cancel',
    onConfirm: function() {
      // Capture synchronously before modal closes
      const name     = (document.getElementById('tfName')?.value     || '').trim();
      const desig    = (document.getElementById('tfDesig')?.value    || '').trim();
      const gender   = (document.getElementById('tfGender')?.value   || '').trim();
      const phone    = (document.getElementById('tfPhone')?.value    || '').trim();
      const email    = (document.getElementById('tfEmail')?.value    || '').trim();
      const joining  = (document.getElementById('tfJoining')?.value  || '').trim();
      const username = (document.getElementById('tfUsername')?.value || '').trim();
      const password = (document.getElementById('tfPwd')?.value      || '').trim();
      const photoFile = document.getElementById('tfPhoto')?.files?.[0] || null;

      if (!name)              { showToast('warning','Required','Please enter the teacher\'s full name.'); return; }
      if (!username)          { showToast('warning','Required','Please enter a username.'); return; }
      if (password.length<6)  { showToast('warning','Too Short','Password must be at least 6 characters.'); return; }

      _submitAddTeacher({ name, desig, gender, phone, email, joining, username, password, photoFile });
    },
  });
  setTimeout(() => { document.getElementById('tfName')?.focus(); genTfPwd(); }, 120);
}

async function _submitAddTeacher(d) {
  const fd = new FormData();
  fd.append('csrf_token',   getToken());
  fd.append('action',       'add');
  fd.append('full_name',    d.name);
  fd.append('designation',  d.desig);
  fd.append('gender',       d.gender);
  fd.append('phone',        d.phone);
  fd.append('email',        d.email);
  fd.append('joining_date', d.joining);
  fd.append('username',     d.username);
  fd.append('password',     d.password);
  if (d.photoFile) fd.append('photo', d.photoFile);

  try {
    const raw  = await fetch(AJAX_URL, { method:'POST', body:fd });
    const text = await raw.text();
    let res;
    try { res = JSON.parse(text); } catch(e) { console.error('Non-JSON:',text); showToast('danger','Server Error','Unexpected response.'); return; }
    if (res.csrf) setToken(res.csrf);
    if (!res.ok) { showToast('danger','Error',res.msg); openAddModal(); return; }
    teachers.unshift(res.teacher);
    showToast('success','Added!',res.msg);
    render();
  } catch(err) {
    console.error(err);
    showToast('danger','Network Error','Could not reach the server.');
  }
}

// ── EDIT modal ────────────────────────────────────────────────────
async function openEditModal(uid) {
  // Fetch fresh data (not stale cache)
  const res = await ajax({ action: 'get_teacher', sys_uid: uid });
  if (!res.ok) { showToast('danger','Error',res.msg); return; }
  const t = res.teacher;

  editingUid = uid;
  _editOrigTeacher = {
    full_name:    (t.full_name    || '').trim(),
    designation:  (t.designation  || '').trim(),
    gender:       (t.gender       || ''),
    phone:        (t.phone        || '').trim(),
    email:        (t.email        || '').trim(),
    joining_date: (t.joining_date || ''),
    username:     (t.username     || '').trim(),
  };

  const body = buildTeacherForm(t);
  window.openModal({
    icon:'fa-pen', iconClass:'icon-info',
    title:'Edit Teacher', subtitle: esc(t.full_name), body,
    confirmLabel:'Save Changes', confirmClass:'btn-primary',
    cancelLabel:'Cancel',
    onConfirm: function() {
      const orig = _editOrigTeacher;
      const cur = {
        full_name:    (document.getElementById('tfName')?.value    || '').trim(),
        designation:  (document.getElementById('tfDesig')?.value   || '').trim(),
        gender:       (document.getElementById('tfGender')?.value  || ''),
        phone:        (document.getElementById('tfPhone')?.value   || '').trim(),
        email:        (document.getElementById('tfEmail')?.value   || '').trim(),
        joining_date: (document.getElementById('tfJoining')?.value || '').trim(),
        username:     (document.getElementById('tfUsername')?.value|| '').trim(),
      };
      // Capture File NOW before modal closes
      const photoFile = document.getElementById('tfPhoto')?.files?.[0] || null;

      if (!cur.full_name) { showToast('warning','Required','Full name is required.'); return; }
      if (!cur.username)  { showToast('warning','Required','Username is required.'); return; }
      if (!/^[a-zA-Z0-9._-]+$/.test(cur.username)) { showToast('warning','Invalid Username','Letters, numbers, dots, hyphens, underscores only.'); return; }

      const changedKeys = Object.keys(cur).filter(k => cur[k] !== orig[k]);
      if (changedKeys.length === 0 && !photoFile) {
        showToast('warning','No Changes','You haven\'t made any changes.');
        return;
      }

      // Modal closes here — all data already captured above
      _submitEditTeacher(uid, cur, changedKeys, photoFile);
    },
  });
  setTimeout(() => document.getElementById('tfName')?.focus(), 80);
}

async function _submitEditTeacher(uid, cur, changedKeys, photoFile) {
  const fd = new FormData();
  fd.append('csrf_token',     getToken());
  fd.append('action',         'full_edit_teacher');
  fd.append('sys_uid',        uid);
  fd.append('full_name',      cur.full_name);  // always for validation
  changedKeys.forEach(k => fd.append(k, cur[k]));
  fd.append('changed_fields', JSON.stringify(changedKeys));
  if (photoFile) fd.append('photo', photoFile);

  try {
    const raw  = await fetch(AJAX_URL, { method:'POST', body:fd });
    const text = await raw.text();
    let res;
    try { res = JSON.parse(text); } catch(e) { console.error('Non-JSON:',text); showToast('danger','Server Error','Unexpected response.'); return; }
    if (res.csrf) setToken(res.csrf);
    if (!res.ok) { showToast('danger','Error',res.msg); return; }
    // Update local cache
    teachers = teachers.map(t => t.sys_uid===uid
      ? { ...t, ...Object.fromEntries(changedKeys.map(k=>[k,cur[k]])),
          ...(res.photo_path ? { photo_path: res.photo_path } : {}) }
      : t
    );
    showToast('success','Updated',res.msg);
    render();
  } catch(err) {
    console.error(err);
    showToast('danger','Network Error','Could not reach the server.');
  }
}

function buildTeacherForm(t) {
  const isEdit   = !!t;
  const gender   = t?.gender || '';
  const photo    = isEdit && t.photo_path ? BASE_JS + '/' + t.photo_path : avatarFor(gender);
  return (
    '<div class="t-form-grid">' +

      // Photo — both add and edit
      '<div class="form-group mb-0 full">' +
        '<label class="form-label">Profile Photo</label>' +
        '<div class="edit-photo-wrap">' +
          '<div class="edit-photo-ring" onclick="document.getElementById(\'tfPhoto\').click()">' +
            '<img class="edit-photo-preview" id="tfPhotoPreview" src="' + photo + '" alt="" onerror="this.src=avatarFor(document.getElementById(\'tfGender\')?.value||\'\')">' +
            '<div class="edit-photo-overlay">' +
              '<i class="fas fa-camera"></i>' +
              '<span>Change</span>' +
            '</div>' +
          '</div>' +
          '<div class="edit-photo-info">' +
            '<input type="file" id="tfPhoto" accept="image/jpeg,image/png,image/gif,image/webp" style="display:none" onchange="previewTfPhoto(this)">' +
            '<button type="button" class="btn btn-sm btn-ghost" onclick="document.getElementById(\'tfPhoto\').click()">' +
              '<i class="fas fa-upload"></i> Choose Photo' +
            '</button>' +
            '<p>JPG, PNG, GIF or WebP · Max 3 MB.' + (isEdit ? ' Old photo deleted when new one is chosen.' : '') + '</p>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="form-group mb-0 full">' +
        '<label class="form-label">Full Name <span class="req">*</span></label>' +
        '<input type="text" id="tfName" class="form-control" placeholder="Teacher\'s full name" maxlength="120" value="' + escAttr(t?.full_name||'') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Designation</label>' +
        '<input type="text" id="tfDesig" class="form-control" placeholder="e.g. Assistant Teacher" maxlength="80" value="' + escAttr(t?.designation||'') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Gender</label>' +
        '<select id="tfGender" class="form-control" onchange="updateTfPhotoAvatar()">' +
          '<option value="">— Select —</option>' +
          '<option value="male"'   + (gender==='male'   ? ' selected' : '') + '>Male</option>' +
          '<option value="female"' + (gender==='female' ? ' selected' : '') + '>Female</option>' +
        '</select>' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Joining Date</label>' +
        '<input type="date" id="tfJoining" class="form-control" value="' + escAttr(t?.joining_date||'') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Phone</label>' +
        '<input type="tel" id="tfPhone" class="form-control" placeholder="01XXXXXXXXX" maxlength="20" value="' + escAttr(t?.phone||'') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Email</label>' +
        '<input type="email" id="tfEmail" class="form-control" placeholder="teacher@school.edu.bd" maxlength="120" value="' + escAttr(t?.email||'') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Username <span class="req">*</span></label>' +
        '<input type="text" id="tfUsername" class="form-control" placeholder="e.g. teacher.name" maxlength="60" autocomplete="off" value="' + escAttr(t?.username||'') + '">' +
        '<div class="form-hint"><i class="fas fa-circle-info"></i>Letters, dots, hyphens only.</div>' +
      '</div>' +

      (!isEdit
        ? 
          '<div class="form-group mb-0 full">' +
            '<label class="form-label">Password <span class="req">*</span></label>' +
            '<div style="position:relative">' +
              '<input type="text" id="tfPwd" class="form-control" placeholder="Min 6 characters" oninput="checkTfPwd(this.value)" autocomplete="new-password" style="padding-right:80px">' +
              '<button type="button" onclick="genTfPwd()" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);height:24px;padding:0 8px;font-size:11px;font-weight:600;background:var(--primary-xlight);color:var(--primary);border:none;border-radius:3px;cursor:pointer;font-family:inherit">' +
                '<i class="fas fa-dice"></i> Auto' +
              '</button>' +
            '</div>' +
            '<div class="pwd-strength-wrap"><div class="pwd-strength-fill" id="tfPwdBar" style="width:0%"></div></div>' +
          '</div>'
        : '') +
    '</div>'
  );
}

function previewTfPhoto(input) {
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById('tfPhotoPreview');
    if (img) img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// Swap avatar preview when gender changes (only if no custom photo selected)
function updateTfPhotoAvatar() {
  const photoInput = document.getElementById('tfPhoto');
  if (photoInput?.files?.length) return; // custom photo chosen — don't override
  const gender = document.getElementById('tfGender')?.value || '';
  const img    = document.getElementById('tfPhotoPreview');
  if (img) img.src = avatarFor(gender);
}

function checkTfPwd(val) {
  const bar = document.getElementById('tfPwdBar');
  if (!bar) return;
  const len = val.length;
  let pct=0, color='var(--border)';
  if      (len>=12){ pct=100; color='var(--green)'; }
  else if (len>=8) { pct=66;  color='var(--amber)'; }
  else if (len>=6) { pct=33;  color='var(--red)'; }
  else if (len>0)  { pct=10;  color='var(--red)'; }
  bar.style.width = pct+'%'; bar.style.background = color;
}

function genTfPwd() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!';
  let pwd = '';
  for (let i=0;i<10;i++) pwd += chars[Math.floor(Math.random()*chars.length)];
  const inp = document.getElementById('tfPwd');
  if (inp) { inp.value = pwd; checkTfPwd(pwd); }
}


// ── TOGGLE ───────────────────────────────────────────────────────
async function toggleTeacher(uid, name) {
  const t = teachers.find(x => x.sys_uid===uid);
  const active = parseInt(t?.is_active||0);
  window.openModal({
    icon:         active ? 'fa-user-slash' : 'fa-user-check',
    iconClass:    active ? 'icon-danger'   : 'icon-success',
    title:        active ? 'Deactivate Teacher?' : 'Activate Teacher?',
    subtitle:     name,
    body:         active
      ? 'This teacher will <strong>not be able to log in</strong> until reactivated.'
      : 'This teacher will be able to log in again.',
    confirmLabel: active ? 'Yes, Deactivate' : 'Yes, Activate',
    confirmClass: active ? 'btn-danger'      : 'btn-success',
    onConfirm: async function() {
      const res = await ajax({ action:'toggle', sys_uid:uid });
      if (!res.ok) { showToast('danger','Error',res.msg); return; }
      teachers = teachers.map(t => t.sys_uid===uid ? {...t, is_active:res.is_active} : t);
      showToast(res.is_active?'success':'info', res.is_active?'Activated':'Deactivated', res.msg);
      render();
    },
  });
}

// ── RESET PASSWORD ────────────────────────────────────────────────
function openResetPwd(uid, name) {
  const body =
    '<div class="form-group">' +
      '<label class="form-label">New Password <span class="req">*</span></label>' +
      '<div style="position:relative">' +
        '<input type="text" id="rPwd" class="form-control" placeholder="Min 6 characters" oninput="checkRPwd(this.value)" autocomplete="new-password" style="padding-right:80px">' +
        '<button type="button" onclick="genRPwd()" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);height:24px;padding:0 8px;font-size:11px;font-weight:600;background:var(--primary-xlight);color:var(--primary);border:none;border-radius:3px;cursor:pointer;font-family:inherit">' +
          '<i class="fas fa-dice"></i> Auto' +
        '</button>' +
      '</div>' +
      '<div class="pwd-strength-wrap"><div class="pwd-strength-fill" id="rPwdBar" style="width:0%"></div></div>' +
      '<div class="form-hint"><i class="fas fa-circle-info"></i> Teacher will use this to log in with their username</div>' +
    '</div>';

  window.openModal({
    icon:'fa-key', iconClass:'icon-warning',
    title:'Reset Password', subtitle:name, body,
    confirmLabel:'Reset Password', confirmClass:'btn-primary', cancelLabel:'Cancel',
    onConfirm: async function() {
      const pwd = (document.getElementById('rPwd')?.value||'').trim();
      if (pwd.length<6) { showToast('warning','Too Short','Password must be at least 6 characters.'); openResetPwd(uid,name); return; }
      const res = await ajax({ action:'reset_password', sys_uid:uid, new_password:pwd });
      if (!res.ok) { showToast('danger','Error',res.msg); return; }
      showToast('success','Done',res.msg);
    },
  });
  setTimeout(() => { genRPwd(); document.getElementById('rPwd')?.focus(); }, 80);
}

function checkRPwd(v) {
  const bar = document.getElementById('rPwdBar'); if(!bar)return;
  const l=v.length; let p=0,c='var(--border)';
  if(l>=12){p=100;c='var(--green)';}else if(l>=8){p=66;c='var(--amber)';}else if(l>=6){p=33;c='var(--red)';}else if(l>0){p=10;c='var(--red)';}
  bar.style.width=p+'%';bar.style.background=c;
}
function genRPwd() {
  const chars='ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!';
  let pwd=''; for(let i=0;i<10;i++) pwd+=chars[Math.floor(Math.random()*chars.length)];
  const inp=document.getElementById('rPwd'); if(inp){inp.value=pwd;checkRPwd(pwd);}
}

// ── DELETE ───────────────────────────────────────────────────────
function confirmDelete(uid, name) {
  window.openModal({
    icon:'fa-trash', iconClass:'icon-danger',
    title:'Delete Teacher?', subtitle:name,
    body:'All data for <strong>' + esc(name) + '</strong> will be permanently removed.<br>This <strong>cannot be undone</strong>.',
    confirmLabel:'Yes, Delete', confirmClass:'btn-danger',
    onConfirm: async function() {
      const res = await ajax({ action:'delete', sys_uid:uid });
      if (!res.ok) { showToast('danger','Cannot Delete',res.msg); return; }
      teachers = teachers.filter(t => t.sys_uid !== uid);
      showToast('success','Deleted',res.msg);
      render();
    },
  });
}

// ── Init ─────────────────────────────────────────────────────────
document.getElementById('btnGrid').classList.toggle('active',  viewMode === 'grid');
document.getElementById('btnTable').classList.toggle('active', viewMode === 'list');
applyFilters();
