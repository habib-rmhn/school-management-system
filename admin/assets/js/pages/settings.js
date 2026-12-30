/* EMS admin - settings page */
/* ================================================================
   EMS — Settings Page JS
   ================================================================ */
const AJAX = EMS.base + '/admin/ajax/settings';
const BASE = EMS.base;

const getToken = ()  => document.getElementById('csrfToken').value;
const setToken = (t) => { if (t) document.getElementById('csrfToken').value = t; };

async function ajax(data, isFormData) {
  let body;
  if (isFormData) {
    data.append('csrf_token', getToken());
    body = data;
  } else {
    data.csrf_token = getToken();
    const fd = new FormData();
    Object.entries(data).forEach(([k,v]) => { if (v!==null && v!==undefined) fd.append(k, String(v)); });
    body = fd;
  }
  const r = await fetch(AJAX, { method:'POST', body });
  const j = await r.json();
  setToken(j.csrf);
  return j;
}

/* ================================================================
   SECTION NAV
   ================================================================ */
function showPanel(name, btn) {
  document.querySelectorAll('.settings-panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
  document.querySelectorAll('.sn-item').forEach(b => b.classList.toggle('active', b === btn));
  if (name === 'system') loadSystemInfo();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ================================================================
   SCHOOL PROFILE
   ================================================================ */
async function saveProfile(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveProfile');
  const name = document.getElementById('schoolName').value.trim();
  if (!name) { showToast('warning','Required','School name cannot be empty.'); return; }

  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…';

  const r = await ajax({
    action: 'save_school_profile',
    school_name:    name,
    school_short_name: document.getElementById('schoolShort').value.trim(),
    school_address: document.getElementById('schoolAddress').value.trim(),
    school_phone:   document.getElementById('schoolPhone').value.trim(),
    school_email:   document.getElementById('schoolEmail').value.trim(),
  });

  btn.disabled = false;
  btn.innerHTML = '<i class="fas fa-floppy-disk"></i> Save Profile';

  if (!r.ok) { showToast('danger','Error', r.msg); return; }
  showToast('success','Saved', r.msg);
}

/* ── Logo upload ── */
function onLogoSelected(input) {
  const file = input.files?.[0];
  if (!file) return;

  if (file.size > 2*1024*1024) { showToast('warning','Too Large','Logo must be smaller than 2MB.'); input.value=''; return; }
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {
    showToast('warning','Invalid Type','Logo must be a JPG, PNG, or WEBP image.'); input.value=''; return;
  }

  // Optimistic local preview
  const reader = new FileReader();
  reader.onload = e => {
    const preview = document.getElementById('logoPreview');
    preview.classList.add('has-logo');
    preview.innerHTML = `<img src="${e.target.result}" alt="School logo" id="logoImg">`;
  };
  reader.readAsDataURL(file);

  uploadLogo(file);
}

async function uploadLogo(file) {
  const fd = new FormData();
  fd.append('action','upload_logo');
  fd.append('logo', file);

  showToast('info','Uploading…','Please wait',4000);
  const r = await ajax(fd, true);

  if (!r.ok) {
    showToast('danger','Upload Failed', r.msg);
    return;
  }

  // Confirm with server URL (cache-busted)
  const preview = document.getElementById('logoPreview');
  preview.innerHTML = `<img src="${r.logo_url}?t=${Date.now()}" alt="School logo" id="logoImg">`;
  preview.classList.add('has-logo');
  document.getElementById('btnRemoveLogo').style.display = '';
  showToast('success','Uploaded', r.msg);
}

async function removeLogo() {
  window.openModal({
    icon:'fa-trash', iconClass:'icon-danger',
    title:'Remove School Logo?',
    body:'<p style="font-size:14px;color:var(--text-sub);line-height:1.6">The logo will be removed from all printed documents until a new one is uploaded.</p>',
    confirmLabel:'Yes, Remove', confirmClass:'btn-danger',
    onConfirm: async () => {
      const r = await ajax({ action:'remove_logo' });
      if (!r.ok) { showToast('danger','Error', r.msg); return; }
      const preview = document.getElementById('logoPreview');
      preview.classList.remove('has-logo');
      preview.innerHTML = `<div class="logo-placeholder" id="logoPlaceholder"><i class="fas fa-image"></i><span>No Logo</span></div>`;
      document.getElementById('btnRemoveLogo').style.display = 'none';
      showToast('success','Removed', r.msg);
    }
  });
}

/* ================================================================
   PASSWORD CHANGE
   ================================================================ */
function checkPasswordStrength() {
  const val = document.getElementById('newPassword').value;
  const len    = val.length >= 8;
  const letter = /[A-Za-z]/.test(val);
  const number = /[0-9]/.test(val);

  setReq('reqLen', len);
  setReq('reqLetter', letter);
  setReq('reqNumber', number);

  let score = [len, letter, number, val.length >= 12, /[^A-Za-z0-9]/.test(val)].filter(Boolean).length;
  const fill  = document.getElementById('pwBarFill');
  const label = document.getElementById('pwStrengthLabel');

  const levels = [
    { w:'0%',   c:'var(--border)', t:'Enter a new password' },
    { w:'20%',  c:'var(--red)',    t:'Very weak' },
    { w:'40%',  c:'var(--red)',    t:'Weak' },
    { w:'60%',  c:'var(--amber)',  t:'Fair' },
    { w:'80%',  c:'var(--sky)',    t:'Good' },
    { w:'100%', c:'var(--green)',  t:'Strong' },
  ];
  const lvl = val.length === 0 ? levels[0] : levels[Math.min(score,5)];
  fill.style.width = lvl.w;
  fill.style.background = lvl.c;
  label.textContent = lvl.t;
  label.style.color = val.length === 0 ? 'var(--text-muted)' : lvl.c;

  checkPasswordMatch();
}

function setReq(id, met) {
  const el = document.getElementById(id);
  el.classList.toggle('met', met);
  el.querySelector('i').className = met ? 'fas fa-circle-check' : 'far fa-circle';
}

function checkPasswordMatch() {
  const newP = document.getElementById('newPassword').value;
  const conf = document.getElementById('confirmPassword').value;
  const hint = document.getElementById('matchHint');
  if (!conf) { hint.innerHTML=''; return; }
  if (newP === conf) {
    hint.innerHTML = '<i class="fas fa-circle-check" style="color:var(--green)"></i> <span style="color:var(--green)">Passwords match</span>';
  } else {
    hint.innerHTML = '<i class="fas fa-circle-xmark" style="color:var(--red)"></i> <span style="color:var(--red)">Passwords do not match</span>';
  }
}

async function changePassword(e) {
  e.preventDefault();
  const cur  = document.getElementById('curPassword').value;
  const newP = document.getElementById('newPassword').value;
  const conf = document.getElementById('confirmPassword').value;

  if (!cur) { showToast('warning','Required','Please enter your current password.'); return; }
  if (newP.length < 8) { showToast('warning','Too Short','New password must be at least 8 characters.'); return; }
  if (!/[A-Za-z]/.test(newP) || !/[0-9]/.test(newP)) { showToast('warning','Weak Password','Password must contain a letter and a number.'); return; }
  if (newP !== conf) { showToast('warning','Mismatch','New password and confirmation do not match.'); return; }

  const btn = document.getElementById('btnChangePassword');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Updating…';

  const r = await ajax({
    action: 'change_admin_password',
    current_password: cur,
    new_password: newP,
    confirm_password: conf,
  });

  btn.disabled = false;
  btn.innerHTML = '<i class="fas fa-shield-halved"></i> Update Password';

  if (!r.ok) { showToast('danger','Error', r.msg); return; }

  showToast('success','Password Changed', r.msg);
  document.getElementById('passwordForm').reset();
  document.getElementById('pwBarFill').style.width = '0%';
  document.getElementById('pwStrengthLabel').textContent = 'Enter a new password';
  document.getElementById('pwStrengthLabel').style.color = 'var(--text-muted)';
  document.getElementById('matchHint').innerHTML = '';
  ['reqLen','reqLetter','reqNumber'].forEach(id => setReq(id, false));
}

/* ================================================================
   SYSTEM INFO
   ================================================================ */
let sysInfoLoaded = false;

async function loadSystemInfo() {
  const btn = document.getElementById('btnRefreshSys');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Loading…';

  const r = await ajax({ action:'get_system_info' });

  btn.disabled = false;
  btn.innerHTML = '<i class="fas fa-rotate"></i> Refresh';

  if (!r.ok) {
    document.getElementById('sysInfoGrid').innerHTML =
      `<div class="sysinfo-item" style="grid-column:1/-1;text-align:center;color:var(--red)">${esc(r.msg)}</div>`;
    return;
  }
  sysInfoLoaded = true;

  document.getElementById('sysInfoGrid').innerHTML = `
    <div class="sysinfo-item">
      <div class="sysinfo-label">Students</div>
      <div class="sysinfo-value">${r.student_count}</div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">Teachers</div>
      <div class="sysinfo-value">${r.teacher_count}</div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">Database Size</div>
      <div class="sysinfo-value">${r.db_size_mb} <small>MB</small></div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">Uploaded Files</div>
      <div class="sysinfo-value">${r.uploads_size_mb} <small>MB</small></div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">Database Tables</div>
      <div class="sysinfo-value">${r.table_count}</div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">PHP Version</div>
      <div class="sysinfo-value" style="font-size:14px">${esc(r.php_version)}</div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">Database (MySQL)</div>
      <div class="sysinfo-value" style="font-size:14px">${esc(r.db_version)}</div>
    </div>
    <div class="sysinfo-item">
      <div class="sysinfo-label">Server Time (BST)</div>
      <div class="sysinfo-value" style="font-size:14px">${esc(r.server_time)}</div>
    </div>`;
}

const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

/* ================================================================
   MAINTENANCE MODE
   ================================================================ */
async function saveMaintenance() {
  const btn = document.getElementById('btnSaveMaintenance');
  const orig = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…';

  const active   = document.getElementById('maintToggle').checked ? 1 : 0;
  const message  = document.getElementById('maintMessage').value.trim();
  const etaDate  = document.getElementById('maintEtaDate').value.trim();
  const etaTime  = document.getElementById('maintEtaTime').value.trim();
  // Recombine into the same "YYYY-MM-DDTHH:MM" format the old single
  // datetime-local field produced, so the maintenance page and anything
  // else reading this stored value keep working unchanged.
  const eta = etaDate ? (etaDate + 'T' + (etaTime || '00:00')) : '';

  const j = await ajax({ action: 'save_maintenance', active, message, eta });

  btn.disabled = false;
  btn.innerHTML = orig;

  const statusEl = document.getElementById('maintStatusText');
  const navDotHost = document.querySelector('[data-panel="maintenance"]');

  if (!j.ok) {
    if (window.showToast) window.showToast('danger', 'Failed to Save', j.msg || 'Something went wrong.');
    return;
  }

  if (active) {
    statusEl.innerHTML = '<span class="maint-live"><i class="fas fa-circle"></i> Currently ON — students and teachers are seeing the maintenance page</span>';
    navDotHost.classList.add('sn-item-warn');
    if (!navDotHost.querySelector('.sn-live-dot')) {
      const dot = document.createElement('span');
      dot.className = 'sn-live-dot';
      navDotHost.appendChild(dot);
    }
  } else {
    statusEl.innerHTML = '<span class="maint-off">Currently off — everyone can use the system normally</span>';
    navDotHost.classList.remove('sn-item-warn');
    const existingDot = navDotHost.querySelector('.sn-live-dot');
    if (existingDot) existingDot.remove();
  }

  if (window.showToast) window.showToast('success', active ? 'Maintenance Mode Enabled' : 'Maintenance Mode Disabled', active ? 'Visitors will now see the maintenance page. You can keep working as normal.' : 'The system is back to normal for everyone.');
}
document.getElementById('btnSaveMaintenance').addEventListener('click', saveMaintenance);

/* ================================================================
   MAINTENANCE ETA — click-anywhere-to-open timepicker
   (date field keeps its normal native click behavior; only the
   time field is made to open its picker no matter where it's clicked)
   ================================================================ */
(function () {
  const timeInput = document.getElementById('maintEtaTime');
  if (!timeInput) return;

  timeInput.addEventListener('click', function () {
    if (typeof timeInput.showPicker === 'function') {
      try { timeInput.showPicker(); } catch (e) { /* ignore */ }
    }
  });

  // Also open it on keyboard focus (Tab into the field), for parity
  // with mouse clicks — harmless no-op in browsers without showPicker().
  timeInput.addEventListener('focus', function () {
    if (typeof timeInput.showPicker === 'function') {
      try { timeInput.showPicker(); } catch (e) { /* ignore */ }
    }
  });
})();

/* ================================================================
   INIT
   ================================================================ */
loadSystemInfo();
