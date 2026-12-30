/* EMS admin - reset-password page */
/* ════════════════════════════════════════════════════════════════
   RESET PASSWORDS — Full AJAX JS
   ════════════════════════════════════════════════════════════════ */
const AJAX_URL = EMS.base + '/admin/ajax/reset-password';
const BASE_JS  = EMS.base;
const AVATAR   = EMS.base + '/assets/images/';
const MY_UID   = document.getElementById('myUid').value;

let currentUsers   = [];
let activeRole     = 'student';
let statusFilter   = '';
let searchDebounce = null;
let selectedUser    = null;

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
function ph(s) { return (!s || String(s).trim() === '') ? '—' : esc(s); }
/* Own photo, else the default picture of the role */
function avatarImg(u, cls) {
  const plain = AVATAR + (u.role === 'admin' ? 'admin-avatar.jpg' : `${u.role}-avatar-${u.gender === 'female' ? 'f' : 'm'}.jpg`);
  return `<img src="${u.photo_path ? BASE_JS + '/' + esc(u.photo_path) : plain}" class="${cls}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${plain}'">`;
}

/* ════════════════════════════════════════════════════════════════
   ROLE TAB SWITCHING
   ════════════════════════════════════════════════════════════════ */
function setRoleTab(btn, role) {
  activeRole = role;
  document.querySelectorAll('.rp-role-tab').forEach(t => t.classList.toggle('active', t === btn));

  // Session/Class filters only make sense for students
  const showClassFilters = (role === 'student');
  document.getElementById('sessionFilterWrap').style.display = showClassFilters ? '' : 'none';
  document.getElementById('classFilterWrap').style.display   = showClassFilters ? '' : 'none';

  loadUsers();
}

function setStatusFilter(btn, status) {
  statusFilter = status;
  document.querySelectorAll('.rp-chip').forEach(c => c.classList.toggle('active', c === btn));
  loadUsers();
}

function debouncedSearch() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(loadUsers, 350);
}

/* ════════════════════════════════════════════════════════════════
   LOAD USERS
   ════════════════════════════════════════════════════════════════ */
const pager = EMS.pager({ after: 'usersGrid', key: 'passwords', sizes: [24, 48, 96], draw: () => renderGrid() });
let request = 0; // number of the newest list request; older answers are ignored

async function loadUsers(quiet) {
  const mine = ++request;
  if (quiet !== true) {
    pager.first(); pager.clear();
    document.getElementById('usersGrid').innerHTML =
      '<div class="rp-empty"><i class="fas fa-spinner spin"></i><h3>Loading…</h3><p></p></div>';
  }
  const r = await ajax({
    action: 'fetch_users',
    role: activeRole,
    session_id: document.getElementById('selSession').value,
    class_id:   document.getElementById('selClass').value,
    status: statusFilter,
    search: document.getElementById('rpSearch').value.trim(),
  });
  if (mine !== request) return;

  if (!r.ok) {
    document.getElementById('usersGrid').innerHTML =
      `<div class="rp-empty"><i class="fas fa-triangle-exclamation"></i><h3>Could not load the list</h3><p>${esc(r.msg)}</p><button class="btn btn-primary" onclick="loadUsers()">Try again</button></div>`;
    return;
  }

  currentUsers = r.users || [];
  document.getElementById('cntStudent').textContent = r.counts.student;
  document.getElementById('cntTeacher').textContent = r.counts.teacher;
  document.getElementById('cntAdmin').textContent   = r.counts.admin;
  renderGrid();
}

/* ── Render grid ── */
function renderGrid() {
  document.getElementById('resultCount').textContent =
    currentUsers.length + ' ' + (activeRole === 'student' ? 'student' : activeRole === 'teacher' ? 'teacher' : 'admin') +
    (currentUsers.length !== 1 ? 's' : '') + ' found';

  const rows = pager.slice(currentUsers);
  if (currentUsers.length === 0) {
    document.getElementById('usersGrid').innerHTML = `
      <div class="rp-empty">
        <i class="fas fa-user-slash"></i>
        <h3>No users found</h3>
        <p>Try adjusting the search, status filter${activeRole === 'student' ? ', session, or class' : ''}.</p>
      </div>`;
    return;
  }

  document.getElementById('usersGrid').innerHTML = rows.map(u => {
    const isSelf     = (u.sys_uid === MY_UID);
    const isInactive = !parseInt(u.is_active);
    const avatarHtml = avatarImg(u, 'rp-card-avatar');

    let metaParts = [];
    if (u.role === 'student') {
      metaParts.push(esc(u.identifier));
      if (u.class_label) metaParts.push(esc(u.class_label) + (u.group_name ? ' · ' + esc(u.group_name) : '') + (u.roll_number ? ' · Roll ' + u.roll_number : ''));
    } else if (u.role === 'teacher') {
      metaParts.push('@' + esc(u.username));
      if (u.class_label) metaParts.push(esc(u.class_label));
    } else {
      metaParts.push('@' + esc(u.username));
      metaParts.push('Administrator');
    }

    return `<div class="rp-card ${isSelf ? 'is-self' : ''} ${isInactive ? 'is-inactive' : ''}"
                 role="button" tabindex="0" onclick="openResetModal('${u.sys_uid}', '${u.role}')"
                 onkeydown="if(event.key==='Enter')this.click()">
      ${avatarHtml}
      <div class="rp-card-info">
        <div class="rp-card-name">
          ${esc(u.full_name)}
          ${isSelf ? '<span class="rp-self-badge">You</span>' : ''}
        </div>
        <div class="rp-card-meta">${metaParts.join(' &middot; ')}</div>
      </div>
      <div class="rp-card-status">
        <span class="rp-status-dot ${isInactive ? 'rsd-inactive' : 'rsd-active'}" title="${isInactive ? 'Inactive' : 'Active'}"></span>
      </div>
      <i class="fas fa-chevron-right rp-card-arrow"></i>
    </div>`;
  }).join('');
}

/* ════════════════════════════════════════════════════════════════
   RESET MODAL
   ════════════════════════════════════════════════════════════════ */
let opened = 0;
async function openResetModal(sysUid, role) {
  document.getElementById('rpModalOverlay').classList.add('open');
  document.getElementById('rpFormState').style.display    = '';
  document.getElementById('rpSuccessState').style.display = 'none';
  document.getElementById('rpmUserStrip').innerHTML =
    '<div style="text-align:center;width:100%;padding:10px"><i class="fas fa-spinner spin" style="color:var(--text-muted)"></i></div>';

  resetFormFields();

  selectedUser = null;
  const mine = ++opened;
  const r = await ajax({ action:'get_user', sys_uid: sysUid, role });
  if (mine !== opened) return; // closed, or another person was opened
  if (!r.ok) {
    showToast('danger','Error', r.msg);
    closeResetModal();
    return;
  }

  selectedUser = r.user;
  renderUserStrip(r.user);
  renderRecentLogins(r.recent_logins || []);

  const isSelf = (sysUid === MY_UID);
  document.getElementById('rpmSelfWarn').style.display = isSelf ? '' : 'none';

  setTimeout(() => document.getElementById('newPassword').focus(), 100);
}

function renderUserStrip(u) {
  const avatarHtml = avatarImg(u, 'rpm-user-avatar');

  let metaLine = '@' + esc(u.username);
  if (u.role === 'student') {
    metaLine = esc(u.identifier) + (u.class_label ? ' &middot; ' + esc(u.class_label) : '') + (u.group_name ? ' · ' + esc(u.group_name) : '');
  } else if (u.role === 'teacher') {
    metaLine += u.class_label ? ' &middot; ' + esc(u.class_label) : '';
  } else {
    metaLine += ' &middot; Administrator';
  }

  const roleLabel = u.role === 'student' ? 'Student' : u.role === 'teacher' ? 'Teacher' : 'Admin';
  const roleBadgeClass = u.role === 'student' ? 'badge-blue' : u.role === 'teacher' ? 'badge-green' : 'badge-purple';

  document.getElementById('rpmUserStrip').innerHTML = `
    ${avatarHtml}
    <div>
      <div class="rpm-user-name">${esc(u.full_name)}</div>
      <div class="rpm-user-meta">${metaLine}</div>
      <span class="badge ${roleBadgeClass}" style="margin-top:6px;display:inline-flex">${roleLabel}</span>
      ${!parseInt(u.is_active) ? '<span class="badge badge-red" style="margin-top:6px;margin-left:5px;display:inline-flex"><i class="fas fa-ban"></i> Inactive</span>' : ''}
    </div>`;
}

function renderRecentLogins(logins) {
  const wrap = document.getElementById('rpmRecentList');
  if (!logins.length) {
    wrap.innerHTML = '<div class="rpm-recent-item"><i class="fas fa-circle-info"></i> No login history yet.</div>';
    document.getElementById('rpmRecentToggle').style.display = '';
    return;
  }
  wrap.innerHTML = logins.map(l => {
    const date = new Date(l.login_at.replace(' ', 'T'));
    const dateStr = date.toLocaleDateString('en-GB',{day:'2-digit',month:'short'}) + ', ' + date.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
    const ok = parseInt(l.success);
    return `<div class="rpm-recent-item ${!ok ? 'fail' : ''}">
      <i class="fas ${ok ? 'fa-circle-check' : 'fa-circle-xmark'}"></i>
      ${dateStr} &middot; ${esc(l.device_type || 'Unknown device')} ${l.location ? '· ' + esc(l.location) : ''} ${!ok ? '(failed)' : ''}
    </div>`;
  }).join('');
  document.getElementById('rpmRecentToggle').style.display = '';
}

function toggleRecentLogins() {
  document.getElementById('rpmRecentToggle').classList.toggle('open');
  document.getElementById('rpmRecentList').classList.toggle('open');
}

function closeResetModal() {
  document.getElementById('rpModalOverlay').classList.remove('open');
  document.getElementById('rpFinalPassword').textContent = '';
  selectedUser = null;
  opened++;
}

function resetFormFields() {
  document.getElementById('newPassword').value = '';
  showPassword(true);
  document.getElementById('rpmRecentToggle').classList.remove('open');
  document.getElementById('rpmRecentList').classList.remove('open');
  updateStrength('');
}

/* The admin gives this password to someone else, so it is shown while typing. It can be hidden. */
function showPassword(show) {
  document.getElementById('newPassword').type = show ? 'text' : 'password';
  document.getElementById('togglePwdBtn').innerHTML = `<i class="fas ${show ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
}

/* ── Password strength meter ── */
function updateStrength(pwd) {
  const fill  = document.getElementById('strengthFill');
  const label = document.getElementById('strengthLabel');

  if (!pwd) { fill.style.width = '0%'; fill.style.background = 'var(--border)'; label.textContent = 'At least 6 characters'; return; }

  let score = 0;
  if (pwd.length >= 6)  score++;
  if (pwd.length >= 10) score++;
  if (/[A-Z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;

  const levels = [
    { pct:20,  color:'var(--red)',   text:'Too weak' },
    { pct:40,  color:'var(--red)',   text:'Weak' },
    { pct:60,  color:'var(--amber)', text:'Fair' },
    { pct:80,  color:'var(--sky)',   text:'Good' },
    { pct:100, color:'var(--green)', text:'Strong' },
  ];
  const lvl = levels[Math.min(score, 4)];
  fill.style.width = lvl.pct + '%';
  fill.style.background = lvl.color;
  label.textContent = pwd.length < 6 ? `${pwd.length}/6 characters minimum` : lvl.text;
}

async function generatePassword() {
  const r = await ajax({ action:'generate_password' });
  if (!r.ok) { showToast('danger','Error', r.msg); return; }
  document.getElementById('newPassword').value = r.password;
  showPassword(true);
  updateStrength(r.password);
}

/* ── Submit reset ── */
async function submitReset() {
  if (!selectedUser) return;
  const user = selectedUser;
  const pwd  = document.getElementById('newPassword').value.trim();

  if (pwd.length < 6) { showToast('warning','Too Short','Password must be at least 6 characters.'); return; }

  const isSelf = (user.sys_uid === MY_UID);

  const doSubmit = async () => {
    const btn = document.getElementById('submitResetBtn');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…';

    const r = await ajax({
      action: 'reset_password',
      sys_uid: user.sys_uid,
      role: user.role,
      new_password: pwd,
    });

    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-key"></i> Save New Password';

    if (!r.ok) { showToast('danger','Error', r.msg); return; }

    showSuccessState(r.msg, user.identifier, pwd);
    loadUsers(true);
  };

  if (isSelf) {
    window.openModal({
      icon: 'fa-triangle-exclamation', iconClass: 'icon-warning',
      title: 'Reset Your Own Password?',
      subtitle: 'You will need the new password to log in next time',
      body: '<p style="font-size:13.5px;color:var(--text-sub)">Make sure you have written down or memorized the new password before continuing.</p>',
      confirmLabel: 'Yes, Reset It', confirmClass: 'btn-danger',
      onConfirm: doSubmit,
    });
  } else {
    doSubmit();
  }
}

/* ── Success state ── */
function showSuccessState(msg, id, pwd) {
  document.getElementById('rpFormState').style.display    = 'none';
  document.getElementById('rpSuccessState').style.display = '';
  document.getElementById('rpSuccessMsg').textContent      = msg;
  document.getElementById('rpFinalUser').textContent       = id;
  document.getElementById('rpFinalPassword').textContent   = pwd;
  document.getElementById('copyPwdBtn').classList.remove('copied');
  document.getElementById('copyPwdBtn').innerHTML = '<i class="fas fa-copy"></i> Copy';
}

async function copyPassword() {
  const text = 'User ID: ' + document.getElementById('rpFinalUser').textContent + '\nPassword: ' + document.getElementById('rpFinalPassword').textContent;
  if (!await EMS.copy(text)) { showToast('warning','Copy Failed','Please write the password down.'); return; }
  const btn = document.getElementById('copyPwdBtn');
  btn.classList.add('copied');
  btn.innerHTML = '<i class="fas fa-circle-check"></i> Copied!';
  setTimeout(() => { btn.classList.remove('copied'); btn.innerHTML = '<i class="fas fa-copy"></i> Copy'; }, 2000);
}

/* ── Overlay click-to-close ── */
document.getElementById('rpModalOverlay').addEventListener('click', e => {
  if (e.target.id === 'rpModalOverlay') closeResetModal();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('.ems-modal-bd') && document.getElementById('rpModalOverlay').classList.contains('open')) closeResetModal();
});

loadUsers();
