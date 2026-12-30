/* EMS admin - students page */
/* ═══════════════════════════════════════════════════════════════
   STUDENTS PAGE — AJAX
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL    = EMS.base + '/admin/ajax/students';
const BASE_URL_JS = EMS.base;
const AVT_MALE    = EMS.base + '/assets/images/student-avatar-m.jpg';
const AVT_FEMALE  = EMS.base + '/assets/images/student-avatar-f.jpg';
const PHOTO_BASE  = EMS.base + '/uploads/student/photos/';

let students  = [];
let viewMode  = localStorage.getItem('ems_students_view') || 'list';
let searching = false;
let _searchTimer = null;

// ── CSRF ────────────────────────────────────────────────────────
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

// ── AJAX ────────────────────────────────────────────────────────
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => {
    if (v !== null && v !== undefined && v !== '') fd.append(k, v);
  });
  const res  = await fetch(AJAX_URL, { method: 'POST', body: fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

// ── Photo URL ────────────────────────────────────────────────────
function photoUrl(s) {
  if (s.photo_path) return BASE_URL_JS + '/' + s.photo_path;
  return s.gender === 'female' ? AVT_FEMALE : AVT_MALE;
}

// ── Escape HTML ──────────────────────────────────────────────────
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function escEmpty(s, fb='—') {
  if (!s || String(s).trim() === '') return fb;
  return esc(s);
}

// ── Format date ──────────────────────────────────────────────────
function fmtDate(d) {
  if (!d) return '—';
  const p = d.split('-');
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return p[2] + ' ' + m[+p[1]-1] + ' ' + p[0];
}

// ── Class filter change ──────────────────────────────────────────
function onClassChange() {
  const sel = document.getElementById('fClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  const gw  = document.getElementById('fGroupWrap');
  if (num >= EMS.groupFrom) { gw.style.display = ''; }
  else          { gw.style.display = 'none'; document.getElementById('fGroup').value = ''; }
}

// ── Debounced search ─────────────────────────────────────────────
function debounceSearch() {
  clearTimeout(_searchTimer);
  _searchTimer = setTimeout(applyFilters, 380);
}

// ── Clear filters ────────────────────────────────────────────────
function clearFilters() {
  document.getElementById('fSession').value = '';
  document.getElementById('fClass').value   = '';
  document.getElementById('fGroup').value   = '';
  document.getElementById('fStatus').value  = '1';
  document.getElementById('fSearch').value  = '';
  document.getElementById('fGroupWrap').style.display = 'none';
  applyFilters();
}

// ── Apply filters → fetch ────────────────────────────────────────
const pager = EMS.pager({ after: 'studentsList', key: 'students', draw: () => render() });
let lastFilter = '', request = 0;

async function applyFilters() {
  const mine = ++request;
  const filter = {
    action:     'fetch',
    session_id: document.getElementById('fSession').value,
    class_id:   document.getElementById('fClass').value,
    group_id:   document.getElementById('fGroup').value,
    status:     document.getElementById('fStatus').value,
    search: document.getElementById('fSearch').value.trim(),
  };
  // Another filter starts at page 1 again. After an edit the same page stays open.
  const same = JSON.stringify(filter) === lastFilter;
  if (!same) { lastFilter = JSON.stringify(filter); pager.first(); pager.clear(); showLoading(); }
  const res = await ajax(filter);
  if (mine !== request) return;

  if (!res.ok) { showLoadError(res.msg); return; }

  students = res.students || [];
  render();
}

// ── Loading state ────────────────────────────────────────────────
function showLoadError(msg) {
  lastFilter = '';
  document.getElementById('studentsList').innerHTML =
    '<div class="card"><div class="no-students"><i class="fas fa-triangle-exclamation"></i><h3>Could not load the list</h3>' +
    '<p>' + esc(msg) + '</p><button class="btn btn-primary" onclick="applyFilters()"><i class="fas fa-rotate-right"></i> Try again</button></div></div>';
}
function showLoading() {
  document.getElementById('studentsList').innerHTML =
    '<div class="no-students"><i class="fas fa-spinner spin" style="font-size:36px"></i><h3 style="margin-top:12px;font-weight:500">Loading…</h3></div>';
}

// ── View mode ────────────────────────────────────────────────────
function setView(mode) {
  viewMode = mode;
  localStorage.setItem('ems_students_view', mode);
  document.getElementById('btnGrid').classList.toggle('active',  mode === 'grid');
  document.getElementById('btnTable').classList.toggle('active', mode === 'list');
  render();
}

// ── Main render ──────────────────────────────────────────────────
function render() {
  // Header stats
  const total    = students.length;
  const active   = students.filter(s => parseInt(s.is_active)).length;
  document.getElementById('hdrStats').innerHTML =
    '<strong>' + total + '</strong> student' + (total !== 1 ? 's' : '') + ' found' +
    ' &nbsp;·&nbsp; <span style="color:var(--green);font-weight:600">' + active + ' active</span>' +
    (total - active > 0 ? ' <span style="color:var(--text-muted)">' + (total-active) + ' inactive</span>' : '');

  document.getElementById('resultInfo').textContent = total + ' student' + (total !== 1 ? 's' : '');

  const rows = pager.slice(students);
  if (total === 0) {
    document.getElementById('studentsList').innerHTML =
      '<div class="card"><div class="no-students">' +
        '<i class="fas fa-user-slash"></i>' +
        '<h3>No students found</h3>' +
        '<p>Try adjusting the filters, or <a href="' + BASE_URL_JS + '/admin/admission" style="color:var(--primary);font-weight:600">admit a new student</a>.</p>' +
      '</div></div>';
    return;
  }

  viewMode === 'grid' ? renderGrid(rows) : renderList(rows);
}

// ── Card (grid) render ───────────────────────────────────────────
function renderGrid(rows) {
  let html = '<div class="students-grid">';
  rows.forEach(s => {
    const active    = parseInt(s.is_active);
    const photo     = photoUrl(s);
    const cls       = s.class_label   ? s.class_label   : '—';
    const grp       = s.group_name    ? ' · ' + s.group_name : '';
    const uid       = s.sys_uid;

    html +=
      '<div class="stu-card' + (active ? '' : ' inactive') + '" onclick=\'viewProfile("' + uid + '")\'>' +
        '<div class="card-status-dot ' + (active ? 'active' : 'inactive') + '"></div>' +
        '<img class="stu-photo" src="' + photo + '" alt="' + esc(s.full_name) + '" ' +
             'onerror="this.src=\'' + (s.gender === 'female' ? AVT_FEMALE : AVT_MALE) + '\'">' +
        '<div class="stu-name">' + esc(s.full_name) + '</div>' +
        '<div class="stu-id">' + esc(s.student_id) + '</div>' +
        '<div class="stu-class">' + esc(cls + grp) + '</div>' +
        '<div class="stu-card-actions" onclick="event.stopPropagation()">' +
          '<button class="tbl-btn" title="Edit student" onclick=\'editStudent("' + uid + '")\'><i class="fas fa-pen"></i></button>' +
          '<a class="tbl-btn" title="Download PDF" href="' + BASE_URL_JS + '/admin/pdf/student-profile?uid=' + encodeURIComponent(uid) + '" target="_blank" style="text-decoration:none;color:var(--red)"><i class="fa-solid fa-file-pdf"></i></a>' +
          '<button class="tbl-btn" title="Reset password" onclick=\'openResetPwd("' + uid + '",' + EMS.arg(s.full_name) + ')\'><i class="fas fa-key"></i></button>' +
          '<button class="tbl-btn ' + (active ? 'danger' : 'success') + '" ' +
            'title="' + (active ? 'Deactivate' : 'Activate') + '" ' +
            'onclick=\'toggleStudent("' + uid + '",' + EMS.arg(s.full_name) + ')\'>' +
            '<i class="fas ' + (active ? 'fa-user-slash' : 'fa-user-check') + '"></i></button>' +
        '</div>' +
      '</div>';
  });
  html += '</div>';
  document.getElementById('studentsList').innerHTML = html;
}

// ── List (table) render ──────────────────────────────────────────
function renderList(rows) {
  let html =
    '<div class="card p-0 mb-0"><div class="students-table-wrap"><table class="students-table">' +
    '<thead><tr>' +
      '<th style="width:56px"></th>' +
      '<th>Name</th>' +
      '<th>Roll</th>' +
      '<th>Student ID</th>' +
      '<th>Class</th>' +
      '<th style="width:96px">Actions</th>' +
    '</tr></thead><tbody>';

  rows.forEach(s => {
    const active = parseInt(s.is_active);
    const photo  = photoUrl(s);
    const uid    = s.sys_uid;
    const grp    = s.group_name ? ' · ' + s.group_name : '';

    html +=
      '<tr class="' + (active ? '' : 'inactive') + '" onclick=\'viewProfile("' + uid + '")\'>' +
        '<td><img class="tbl-photo" src="' + photo + '" alt="" onerror="this.src=\'' + (s.gender === 'female' ? AVT_FEMALE : AVT_MALE) + '\'"></td>' +
        '<td>' +
          '<div class="tbl-name">' + esc(s.full_name) + '</div>' +
          (!active ? '<span style="font-size:11px;color:var(--text-muted)"><span class="status-dot inactive" style="margin-right:3px"></span>Inactive</span>' : '') +
        '</td>' +
        '<td>' + escEmpty(s.roll_number) + '</td>' +
        '<td><span class="tbl-sid">' + esc(s.student_id) + '</span></td>' +
        '<td class="tbl-class">' + esc((s.class_label || '—') + grp) + '</td>' +
        '<td onclick="event.stopPropagation()">' +
          '<div class="tbl-actions">' +
            '<button class="tbl-btn" title="Edit student" onclick=\'editStudent("' + uid + '")\'><i class="fas fa-pen"></i></button>' +
            '<a class="tbl-btn" title="Download PDF" href="' + BASE_URL_JS + '/admin/pdf/student-profile?uid=' + encodeURIComponent(uid) + '" target="_blank" style="text-decoration:none;color:var(--red)"><i class="fa-solid fa-file-pdf"></i></a>' +
            '<button class="tbl-btn" title="Reset password" onclick=\'openResetPwd("' + uid + '",' + EMS.arg(s.full_name) + ')\'><i class="fas fa-key"></i></button>' +
            '<button class="tbl-btn ' + (active ? 'danger' : 'success') + '" ' +
              'title="' + (active ? 'Deactivate' : 'Activate') + '" ' +
              'onclick=\'toggleStudent("' + uid + '",' + EMS.arg(s.full_name) + ')\'>' +
              '<i class="fas ' + (active ? 'fa-user-slash' : 'fa-user-check') + '"></i></button>' +
          '</div>' +
        '</td>' +
      '</tr>';
  });

  html += '</tbody></table></div></div>';
  document.getElementById('studentsList').innerHTML = html;
}

// ── VIEW PROFILE modal ───────────────────────────────────────────
async function viewProfile(uid) {
  const res = await ajax({ action: 'get_student', sys_uid: uid });
  if (!res.ok) { showToast('danger', 'Error', res.msg); return; }

  const s  = res.student;
  const en = res.enrollments || [];
  const photo   = s.photo_path ? BASE_URL_JS + '/' + s.photo_path : (s.gender === 'female' ? AVT_FEMALE : AVT_MALE);
  _profile = { student: s, enrollments: en };
  const active  = parseInt(s.is_active);
  const dob     = fmtDate(s.date_of_birth);

  const body =
    '<div class="profile-header">' +
      '<img class="profile-photo" src="' + photo + '" alt="" onerror="this.src=\'' + (s.gender==='female'?AVT_FEMALE:AVT_MALE) + '\'">' +
      '<div class="profile-basic-data">' +
        '<div class="profile-title">' + esc(s.full_name) + '</div>' +
        '<div class="profile-id">ID: ' + esc(s.student_id) + '</div>' +
        '<div class="profile-meta">' +
          '<span class="badge ' + (active ? 'badge-green' : 'badge-gray') + '">' + (active ? 'Active' : 'Inactive') + '</span>' +
          (s.ssc_batch ? '<span class="badge badge-purple">SSC ' + esc(s.ssc_batch) + '</span>' : '') +
          '<a href="' + BASE_URL_JS + '/admin/pdf/student-profile?uid=' + encodeURIComponent(uid) + '" ' + 'target="_blank" class="badge badge-red" ' + 'style="text-decoration:none;display:inline-flex;align-items:center;gap:5px">' + '<i class="fa-solid fa-file-pdf"></i> PDF' + '</a>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="info-grid">' +
      '<div class="info-item"><label>Date of Birth</label><div class="info-val">' + dob + '</div></div>' +
      '<div class="info-item"><label>Phone</label><div class="info-val">' + escEmpty(s.phone) + '</div></div>' +
      '<div class="info-item"><label>Phone 2</label><div class="info-val">' + escEmpty(s.phone2) + '</div></div>' +
      '<div class="info-item"><label>Email</label><div class="info-val">' + escEmpty(s.email) + '</div></div>' +
      '<div class="info-item"><label>Father\'s Name</label><div class="info-val">' + escEmpty(s.father_name) + '</div></div>' +
      '<div class="info-item"><label>Mother\'s Name</label><div class="info-val">' + escEmpty(s.mother_name) + '</div></div>' +
      '<div class="info-item full"><label>Address</label><div class="info-val">' + escEmpty(s.address) + '</div></div>' +
    '</div>' +
    '<div class="enroll-section">' +
      '<h4>Enrollment History</h4>' +
      (en.length === 0
        ? '<p style="font-size:13px;color:var(--text-muted)">No enrollment records.</p>'
        : en.map((e, i) => {
            const isSsc = !!e.group_name;
            const subjParts = [];
            if (isSsc && e.main_subject_name)   subjParts.push('Main: ' + esc(e.main_subject_name));
            if (isSsc && e.fourth_subject_name) subjParts.push('4th: ' + esc(e.fourth_subject_name));
            const subjLine = subjParts.length
              ? '<div class="enroll-row-sub"><i class="fas fa-book"></i>' + subjParts.join('&nbsp;&nbsp;·&nbsp;&nbsp;') + '</div>'
              : '';
            return '<div class="enroll-row' + (e.is_current ? ' current' : '') + '">' +
              '<div class="enroll-row-main">' +
                '<span class="badge ' + (e.is_current ? 'badge-blue' : 'badge-gray') + '">' + esc(e.session_label || e.session_year) + '</span>' +
                '<span class="enroll-class">' + esc(e.class_label) + (e.group_name ? ' · ' + esc(e.group_name) : '') + (e.roll_number ? ' · Roll: ' + esc(e.roll_number) : '') + '</span>' +
                '<span class="badge badge-' + statusBadge(e.status) + '">' + esc(e.status) + '</span>' +
                (e.status === 'active' || (e.is_current && e.status === 'left')
                  ? '<button type="button" class="btn btn-sm btn-outline" onclick="editClass(' + i + ')"><i class="fas fa-pen"></i> Change</button>' : '') +
              '</div>' +
              subjLine +
            '</div>';
          }).join('')
      ) +
    '</div>';

  window.openModal({
    icon:         'fa-user',
    iconClass:    'icon-info',
    title:        'Student Profile',
    body:         body,
    confirmLabel: 'Edit Student',
    confirmClass: 'btn-primary',
    cancelLabel:  'Close',
    onConfirm:    function() { editStudent(uid); },
  });
}

// ── Change roll, group, subjects, or mark as left ─────────────────
let _profile = null;
const _choices = {}; // "class-group" → { own_group, other_groups }

async function editClass(i) {
  const e = _profile.enrollments[i], hasGroup = parseInt(e.class_num) >= EMS.groupFrom;
  const groups = [...document.querySelectorAll('#fGroup option')].filter(o => o.value);
  window.openModal({
    icon: 'fa-pen', iconClass: 'icon-info', title: 'Change Class Details',
    subtitle: _profile.student.full_name + ' - ' + e.class_label + ', ' + (e.session_label || e.session_year),
    body:
      '<div class="edit-contact-grid">' +
        '<div class="form-group mb-0"><label class="form-label">Roll Number</label><input type="number" min="1" id="ecRoll" class="form-control" value="' + esc(e.roll_number) + '"></div>' +
        '<div class="form-group mb-0"><label class="form-label">Status</label><select id="ecStatus" class="form-control">' +
          '<option value="active">Studying here</option><option value="left"' + (e.status === 'left' ? ' selected' : '') + '>Left the school</option></select></div>' +
        (hasGroup
          ? '<div class="form-group mb-0"><label class="form-label">Group</label><select id="ecGroup" class="form-control" onchange="loadClassChoices(' + e.class_id + ')">' +
              groups.map(o => '<option value="' + o.value + '"' + (String(e.group_id) === o.value ? ' selected' : '') + '>' + esc(o.text) + '</option>').join('') + '</select></div>' +
            '<div class="form-group mb-0"><label class="form-label">Main Subject</label><select id="ecMain" class="form-control"></select></div>' +
            '<div class="form-group mb-0"><label class="form-label">4th Subject</label><select id="ecFourth" class="form-control" onchange="showNotTaken()"></select></div>' +
            '<div class="form-group mb-0" id="ecElimWrap"><label class="form-label">Subject Not Taken</label><select id="ecElim" class="form-control"></select></div>'
          : '') +
      '</div>',
    confirmLabel: 'Save', cancelLabel: 'Cancel',
    onConfirm: async function() {
      const val = id => document.getElementById(id)?.value || '';
      const res = await ajax({ action: 'save_enrollment', enrollment_id: e.enrollment_id, roll_number: val('ecRoll'), status: val('ecStatus'),
        group_id: val('ecGroup'), main_subject_id: val('ecMain'), fourth_subject_id: val('ecFourth'), eliminated_subject_id: val('ecElim') });
      if (!res.ok) { showToast('danger', 'Not Saved', res.msg); return; }
      showToast('success', 'Saved', res.msg);
      applyFilters();
    },
  });
  if (hasGroup) loadClassChoices(e.class_id, e);
}

async function loadClassChoices(classId, e) {
  const group = document.getElementById('ecGroup').value, key = classId + '-' + group;
  if (!_choices[key]) {
    const res = await ajax({ action: 'get_choice_subjects', class_id: classId, group_id: group });
    if (!res.ok) { showToast('danger', 'Error', res.msg); return; }
    _choices[key] = res;
  }
  const c = _choices[key];
  const opt = (s, chosen) => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(chosen) ? ' selected' : '') + '>' + esc(s.subject_name) + (s.group_name ? ' (' + esc(s.group_name) + ')' : '') + '</option>';
  const own = c.own_group, fill = (id, list, chosen) => { const el = document.getElementById(id); if (el) el.innerHTML = '<option value="">Choose</option>' + list.map(s => opt(s, chosen)).join(''); };
  fill('ecMain', own, e ? e.main_subject_id : '');
  fill('ecFourth', own.concat(c.other_groups), e ? e.fourth_subject_id : '');
  fill('ecElim', own, e ? e.eliminated_subject_id : '');
  // This group has no choice subjects, so there is nothing to ask.
  for (const id of ['ecMain', 'ecFourth']) document.getElementById(id).closest('.form-group').style.display = own.length ? '' : 'none';
  showNotTaken();
}

/* Only needed when the 4th subject comes from another group. */
function showNotTaken() {
  const own = [...document.getElementById('ecMain').options].map(o => o.value), fourth = document.getElementById('ecFourth').value;
  document.getElementById('ecElimWrap').style.display = own.length > 1 && fourth && !own.includes(fourth) ? '' : 'none';
}

function statusBadge(status) {
  const m = { active:'green', passed:'sky', failed:'red', promoted:'amber', left:'gray' };
  return m[status] || 'gray';
}

// ── EDIT STUDENT (full info, diff-aware) ─────────────────────────
function editContact(uid) { editStudent(uid); } // backward compat

// Store original values for diff detection
let _editOriginal = null;

async function editStudent(uid) {
  // Fetch fresh data
  const res = await ajax({ action: 'get_student', sys_uid: uid });
  if (!res.ok) { showToast('danger', 'Error', res.msg); return; }
  const s = res.student;

  // Store original values for diff
  _editOriginal = {
    full_name:     (s.full_name    || '').trim(),
    student_id:    (s.student_id   || '').trim(),
    gender:        (s.gender       || ''),
    date_of_birth: (s.date_of_birth|| ''),
    ssc_batch:     (s.ssc_batch    || '').toString().trim(),
    phone:         (s.phone        || '').trim(),
    phone2:        (s.phone2       || '').trim(),
    email:         (s.email        || '').trim(),
    father_name:   (s.father_name  || '').trim(),
    mother_name:   (s.mother_name  || '').trim(),
    address:       (s.address      || '').trim(),
  };

  const currentPhoto = s.photo_path
    ? BASE_URL_JS + '/' + s.photo_path
    : (s.gender === 'female' ? AVT_FEMALE : AVT_MALE);

  const body =
    '<div class="edit-contact-grid">' +

      // Photo
      '<div class="form-group mb-0 full">' +
        '<label class="form-label">Profile Photo</label>' +
        '<div class="edit-photo-wrap">' +
          '<div class="edit-photo-ring" onclick="document.getElementById(\'esPhoto\').click()">' +
            '<img class="edit-photo-preview" id="esPhotoPreview" src="' + currentPhoto + '" alt="">' +
            '<div class="edit-photo-overlay"><i class="fas fa-camera"></i><span>Change</span></div>' +
          '</div>' +
          '<div class="edit-photo-info">' +
            '<input type="file" id="esPhoto" accept="image/jpeg,image/png,image/gif,image/webp" onchange="previewPhoto(this)" style="display:none">' +
            '<button type="button" class="btn btn-sm btn-ghost" onclick="document.getElementById(\'esPhoto\').click()"><i class="fas fa-upload"></i> Choose Photo</button>' +
            '<p>JPG, PNG, GIF or WebP · Max 3 MB. Old photo deleted when new one is chosen.</p>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Name
      '<div class="form-group mb-0 full">' +
        '<label class="form-label">Full Name <span class="req">*</span></label>' +
        '<input type="text" id="esName" class="form-control" value="' + esc(s.full_name || '') + '" placeholder="Full name">' +
      '</div>' +

      // Student ID + Gender
      '<div class="form-group mb-0">' +
        '<label class="form-label">Student ID <span class="req">*</span></label>' +
        '<input type="text" id="esSid" class="form-control" value="' + esc(s.student_id || '') + '" placeholder="e.g. 2024001">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Gender</label>' +
        '<select id="esGender" class="form-control">' +
          '<option value="">— Select —</option>' +
          '<option value="male"'   + (s.gender === 'male'   ? ' selected' : '') + '>Male</option>' +
          '<option value="female"' + (s.gender === 'female' ? ' selected' : '') + '>Female</option>' +
          '<option value="other"'  + (s.gender === 'other'  ? ' selected' : '') + '>Other</option>' +
        '</select>' +
      '</div>' +

      // DOB + SSC Batch
      '<div class="form-group mb-0">' +
        '<label class="form-label">Date of Birth</label>' +
        '<input type="date" id="esDob" class="form-control" value="' + esc(s.date_of_birth || '') + '">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">SSC Batch</label>' +
        '<input type="text" id="esSscBatch" class="form-control" value="' + esc(s.ssc_batch || '') + '" placeholder="e.g. 2026">' +
      '</div>' +

      // Phone + Phone2
      '<div class="form-group mb-0">' +
        '<label class="form-label">Phone</label>' +
        '<input type="text" id="esPhone" class="form-control" value="' + esc(s.phone || '') + '" placeholder="01XXXXXXXXX">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Phone 2 <span style="font-weight:400;font-size:11px;color:var(--text-muted)">(optional)</span></label>' +
        '<input type="text" id="esPhone2" class="form-control" value="' + esc(s.phone2 || '') + '" placeholder="01XXXXXXXXX">' +
      '</div>' +

      // Email
      '<div class="form-group mb-0 full">' +
        '<label class="form-label">Email <span style="font-weight:400;font-size:11px;color:var(--text-muted)">(optional)</span></label>' +
        '<input type="email" id="esEmail" class="form-control" value="' + esc(s.email || '') + '" placeholder="student@email.com">' +
      '</div>' +

      // Father + Mother
      '<div class="form-group mb-0">' +
        '<label class="form-label">Father\'s Name</label>' +
        '<input type="text" id="esFather" class="form-control" value="' + esc(s.father_name || '') + '" placeholder="Father\'s full name">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Mother\'s Name</label>' +
        '<input type="text" id="esMother" class="form-control" value="' + esc(s.mother_name || '') + '" placeholder="Mother\'s full name">' +
      '</div>' +

      // Address
      '<div class="form-group mb-0 full">' +
        '<label class="form-label">Address</label>' +
        '<input type="text" id="esAddr" class="form-control" value="' + esc(s.address || '') + '" placeholder="Village, Upazila, District">' +
      '</div>' +

    '</div>';

  window.openModal({
    icon:         'fa-user-pen',
    iconClass:    'icon-info',
    title:        'Edit Student Info',
    body:         body,
    confirmLabel: 'Save Changes',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm: () => _submitEditStudent(uid),
  });
 // setTimeout(() => document.getElementById('esName')?.focus(), 80);
}

async function _submitEditStudent(uid) {
  const orig = _editOriginal;
  if (!orig) return;

  const cur = {
    full_name:     (document.getElementById('esName')?.value     || '').trim(),
    student_id:    (document.getElementById('esSid')?.value      || '').trim(),
    gender:        (document.getElementById('esGender')?.value   || ''),
    date_of_birth: (document.getElementById('esDob')?.value      || ''),
    ssc_batch:     (document.getElementById('esSscBatch')?.value || '').trim(),
    phone:         (document.getElementById('esPhone')?.value    || '').trim(),
    phone2:        (document.getElementById('esPhone2')?.value   || '').trim(),
    email:         (document.getElementById('esEmail')?.value    || '').trim(),
    father_name:   (document.getElementById('esFather')?.value   || '').trim(),
    mother_name:   (document.getElementById('esMother')?.value   || '').trim(),
    address:       (document.getElementById('esAddr')?.value     || '').trim(),
  };

  if (!cur.full_name) { showToast('warning', 'Required', 'Full name is required.'); return; }
  if (!cur.student_id) { showToast('warning', 'Required', 'Student ID is required.'); return; }

  const photoFile = document.getElementById('esPhoto')?.files?.[0] || null;

  // Detect changed fields
  const changed = {};
  Object.keys(cur).forEach(k => {
    if (cur[k] !== orig[k]) changed[k] = cur[k];
  });
  const hasPhoto = !!photoFile;

  if (Object.keys(changed).length === 0 && !hasPhoto) {
    showToast('warning', 'No Changes', 'You haven\'t made any changes.');
    return;
  }

  // Build FormData — send only changed fields + always uid/action/csrf
  const fd = new FormData();
  fd.append('csrf_token', getToken());
  fd.append('action',     'full_edit');
  fd.append('sys_uid',    uid);

  // Always send changed fields
  Object.entries(changed).forEach(([k, v]) => fd.append(k, v));

  // Send changed_fields list so backend knows what to update
  fd.append('changed_fields', JSON.stringify(Object.keys(changed)));

  // Always send photo if selected
  if (hasPhoto) fd.append('photo', photoFile);

  // If name or student_id changed we need them for validation even if only one changed
  if (!changed.full_name  ) fd.append('full_name',  cur.full_name);
  if (!changed.student_id ) fd.append('student_id', cur.student_id);

  try {
    const raw  = await fetch(AJAX_URL, { method: 'POST', body: fd });
    const json = await raw.json();
    if (json.csrf) setToken(json.csrf);
    if (!json.ok) { showToast('danger', 'Error', json.msg); return; }

    showToast('success', 'Saved', json.msg);
    applyFilters();
  } catch (err) {
    showToast('danger', 'Error', 'Network error. Please try again.');
  }
}

function previewPhoto(input) {
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById('esPhotoPreview');
    if (img) img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// ── TOGGLE active/inactive ────────────────────────────────────────
async function toggleStudent(uid, name) {
  const s = students.find(x => x.sys_uid === uid);
  const isActive = parseInt(s?.is_active || 0);

  window.openModal({
    icon:         isActive ? 'fa-user-slash' : 'fa-user-check',
    iconClass:    isActive ? 'icon-danger'   : 'icon-success',
    title:        isActive ? 'Deactivate Student?' : 'Activate Student?',
    subtitle:     name,
    body:         isActive
      ? 'This student will <strong>not be able to log in</strong> until reactivated.'
      : 'This student will be able to log in again.',
    confirmLabel: isActive ? 'Yes, Deactivate' : 'Yes, Activate',
    confirmClass: isActive ? 'btn-danger'      : 'btn-success',
    onConfirm: async function() {
      const res = await ajax({ action: 'toggle', sys_uid: uid });
      if (!res.ok) { showToast('danger', 'Error', res.msg); return; }
      showToast(res.is_active ? 'success' : 'info',
        res.is_active ? 'Activated' : 'Deactivated', res.msg);
      applyFilters();
    },
  });
}

// ── RESET PASSWORD modal ──────────────────────────────────────────
function openResetPwd(uid, name) {
  const body =
    '<div class="form-group">' +
      '<label class="form-label">New Password <span class="req">*</span></label>' +
      '<input type="text" id="newPwd" class="form-control" placeholder="Min 6 characters" oninput="checkPwdStrength(this.value)">' +
      '<div class="pwd-strength"><div class="pwd-strength-bar" id="pwdBar" style="width:0%;background:var(--border)"></div></div>' +
      '<div class="form-hint" id="pwdHint"><i class="fas fa-circle-info"></i> Student will use this to log in with their Student ID</div>' +
    '</div>' +
    '<button type="button" class="btn btn-sm btn-ghost" onclick="generatePwd()">' +
      '<i class="fas fa-dice"></i> Generate random password' +
    '</button>';

  window.openModal({
    icon:         'fa-key',
    iconClass:    'icon-warning',
    title:        'Reset Password',
    subtitle:     name,
    body:         body,
    confirmLabel: 'Reset Password',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm: async function() {
      const pwd = (document.getElementById('newPwd')?.value || '').trim();
      if (pwd.length < 6) { showToast('warning', 'Too Short', 'Password must be at least 6 characters.'); return; }
      const res = await ajax({ action: 'reset_password', sys_uid: uid, new_password: pwd });
      if (!res.ok) { showToast('danger', 'Error', res.msg); return; }
      showToast('success', 'Done', res.msg);
    },
  });
 // setTimeout(() => document.getElementById('newPwd')?.focus(), 80);
}

function checkPwdStrength(val) {
  const bar  = document.getElementById('pwdBar');
  const hint = document.getElementById('pwdHint');
  if (!bar) return;
  const len = val.length;
  let pct = 0, color = 'var(--border)', label = '';
  if (len >= 12) { pct = 100; color = 'var(--green)';  label = 'Strong'; }
  else if (len >= 8) { pct = 66;  color = 'var(--amber)'; label = 'Medium'; }
  else if (len >= 6) { pct = 33;  color = 'var(--red)';   label = 'Weak'; }
  else { pct = 10; color = 'var(--red)'; label = len > 0 ? 'Too short' : ''; }
  bar.style.width      = pct + '%';
  bar.style.background = color;
  if (hint) hint.innerHTML = label
    ? '<i class="fas fa-circle-info"></i> Strength: <strong style="color:' + color + '">' + label + '</strong>'
    : '<i class="fas fa-circle-info"></i> Student will log in with their Student ID';
}

function generatePwd() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
  let pwd = '';
  for (let i = 0; i < 10; i++) pwd += chars[Math.floor(Math.random() * chars.length)];
  const inp = document.getElementById('newPwd');
  if (inp) { inp.value = pwd; checkPwdStrength(pwd); }
}

// ── Download (current filter) ──────────────────────────────────────
function downloadFiltered() {
  const params = new URLSearchParams({
    session_id: document.getElementById('fSession').value || '',
    class_id:   document.getElementById('fClass').value   || '',
    group_id:   document.getElementById('fGroup').value   || '',
    status:     document.getElementById('fStatus').value  || '',
    search:     document.getElementById('fSearch').value  || '',
  });
  window.open(BASE_URL_JS + '/admin/pdf/students?' + params.toString(), '_blank');
}

// ── Init ─────────────────────────────────────────────────────────
// Apply saved view mode button state
document.getElementById('btnGrid').classList.toggle('active',  viewMode === 'grid');
document.getElementById('btnTable').classList.toggle('active', viewMode === 'list');
applyFilters();
