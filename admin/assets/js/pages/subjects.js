/* EMS admin - subjects page */
const EMS_AJAX    = EMS.base + '/admin/ajax/subjects';
const EMS_CLASSES = EMS.page.classes;
const EMS_GROUPS  = EMS.page.groups;

// ─── State ───────────────────────────────────────────────────────
let subjects     = EMS.page.subjects;
let filterClass  = 0;   // 0 = all
let editingId    = null; // null = create, number = edit

// ─── CSRF helper ─────────────────────────────────────────────────
function getToken()        { return document.getElementById('csrfToken').value; }
function setToken(t)       { document.getElementById('csrfToken').value = t; }

// ─── AJAX helper ─────────────────────────────────────────────────
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k, v]) => { if (v !== null && v !== undefined) fd.append(k, v); });
  const res = await fetch(EMS_AJAX, { method: 'POST', body: fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);  // rotate CSRF
  return json;
}

// ─── Render ──────────────────────────────────────────────────────
function setClassFilter(cid) {
  filterClass = cid;
  document.querySelectorAll('.ctab').forEach(t => {
    t.classList.toggle('active', parseInt(t.dataset.class) === cid);
  });
  renderSubjects();
}

function renderSubjects() {
  // Filter — always show all subjects (active + inactive)
  let visible = subjects.filter(s => {
    if (filterClass && parseInt(s.class_id) !== filterClass) return false;
    return true;
  });

  // Update tab counts (all subjects)
  document.getElementById('cnt-0').textContent = subjects.length;
  EMS_CLASSES.forEach(c => {
    const el = document.getElementById('cnt-' + c.class_id);
    if (el) {
      el.textContent = subjects.filter(s =>
        parseInt(s.class_id) === parseInt(c.class_id)
      ).length;
    }
  });

  // Update header stats
  const activeCount = subjects.filter(s => parseInt(s.is_active)).length;
  document.getElementById('hdrStats').innerHTML =
    '<span style="color:var(--green);font-weight:600">' + activeCount + ' active</span>' +
    (subjects.length - activeCount > 0 ? ' <span style="font-size:4px">●</span> <span>' + (subjects.length - activeCount) + ' inactive</span>' : '');

  // Count label
  document.getElementById('subjCountLabel').textContent =
    visible.length + ' subject' + (visible.length !== 1 ? 's' : '');

  if (visible.length === 0) {
    document.getElementById('subjList').innerHTML =
      '<div class="no-results">' +
      '<i class="fas fa-' + (subjects.length === 0 ? 'book-open-reader' : 'magnifying-glass') + '"></i>' +
      '<h3>' + (subjects.length === 0 ? 'No subjects yet' : 'No subjects found') + '</h3>' +
      '<p>' + (subjects.length === 0
        ? 'Click <strong>Add Subject</strong> to create your first subject.'
        : 'Try a different filter.') + '</p></div>';
    return;
  }

  // Group by class, then by group
  const classOrder = EMS_CLASSES.map(c => c.class_id);
  const byClass = {};
  visible.forEach(s => {
    if (!byClass[s.class_id]) byClass[s.class_id] = [];
    byClass[s.class_id].push(s);
  });

  let html = '';
  classOrder.forEach(cid => {
    if (!byClass[cid]) return;
    const subs     = byClass[cid];
    const classNum = parseInt(subs[0].class_num);
    const label    = subs[0].class_label;
    const hasGroups = classNum >= EMS.groupFrom;
    const activeInClass = subs.filter(s => parseInt(s.is_active)).length;

    html += '<div class="class-group" id="cg-' + cid + '">';
    html += '<div class="class-group-hd">';
    html +=   '<div class="class-group-title">';
    html +=     '<div class="class-badge">' + EMS.classMark(classNum, label) + '</div>';
    html +=     label;
    if (hasGroups) html += ' <span class="badge badge-purple" style="font-size:10.5px"><i class="fas fa-object-group"></i> Groups</span>';
    html +=   '</div>';
    html +=   '<div class="class-group-meta">';
    html +=     '<span><strong>' + subs.length + '</strong> subject' + (subs.length!==1?'s':'') + '</span>';
    html +=     '<span style="color:var(--green)"><i class="fas fa-circle-check" style="font-size:10px"></i> ' + activeInClass + ' active</span>';
    html +=     '<button class="btn btn-sm btn-ghost" style="height:26px;padding:0 8px;font-size:12px" onclick="openSubjectModal(' + cid + ')">' +
                '<i class="fas fa-plus"></i> Add</button>';
    html +=   '</div>';
    html += '</div>';

    if (!hasGroups) {
      html += '<div class="subject-list" id="sl-' + cid + '-0">';
      subs.forEach(s => { html += subjectRowHTML(s); });
      html += '</div>';
    } else {
      // All groups (common)
      const common = subs.filter(s => !s.group_id);
      if (common.length > 0) {
        html += '<div class="group-sub-label gsl-all"><i class="fas fa-users"></i> All Groups — Common</div>';
        html += '<div class="subject-list" id="sl-' + cid + '-0">';
        common.forEach(s => { html += subjectRowHTML(s); });
        html += '</div>';
      }
      // Per group
      EMS_GROUPS.forEach(g => {
        const gsubs = subs.filter(s => parseInt(s.group_id) === parseInt(g.group_id));
        if (gsubs.length === 0) return;
        const gClass = 'gsl-' + g.group_name;
        html += '<div class="group-sub-label ' + gClass + '"><i class="fas fa-tag"></i> ' + escHtml(g.group_name) + '</div>';
        html += '<div class="subject-list" id="sl-' + cid + '-' + g.group_id + '">';
        gsubs.forEach(s => { html += subjectRowHTML(s); });
        html += '</div>';
      });
    }

    html += '</div>';
  });

  document.getElementById('subjList').innerHTML = html;
}

function subjectRowHTML(s) {
  const active   = parseInt(s.is_active);
  const examCnt  = parseInt(s.exam_count    || 0);
  const routCnt  = parseInt(s.routine_count || 0);
  const hasUse   = examCnt + routCnt > 0;
  const canDel   = !hasUse;
  const sid      = s.subject_id;

  let usageParts = [];
  if (examCnt  > 0) usageParts.push(examCnt  + ' exam' + (examCnt  !== 1 ? 's' : ''));
  if (routCnt  > 0) usageParts.push(routCnt  + ' routine' + (routCnt !== 1 ? 's' : ''));
  const usageStr = usageParts.join(', ');

  const delTip = hasUse
    ? 'Used in ' + usageStr + '. Deactivate instead.'
    : 'Delete subject';

  return '<div class="subj-row' + (active ? '' : ' subj-inactive') + '" id="sr-' + sid + '">' +
    '<div class="sdot ' + (active ? 'sdot-active' : 'sdot-inactive') + '"></div>' +
    '<div class="sname' + (active ? '' : ' sname-inactive') + '">' + escHtml(s.subject_name) + '</div>' +
    (s.subject_code ? '<div class="scode">' + escHtml(s.subject_code) + '</div>' : '') +
    (usageParts.length > 0 ? '<div class="susage"><i class="fas fa-link" style="font-size:10px"></i>' + usageStr + '</div>' : '') +
    '<div class="srow-actions">' +
      '<button class="sa-btn" title="' + (active ? 'Deactivate' : 'Activate') + '" onclick="toggleSubject(' + sid + ')">' +
        '<i class="fas ' + (active ? 'fa-eye' : 'fa-eye-slash') + '"></i>' +
      '</button>' +
      '<button class="sa-btn" title="Edit subject" onclick="openSubjectModal(0,' + sid + ')">' +
        '<i class="fas fa-pen"></i>' +
      '</button>' +
      (canDel
        ? '<button class="sa-btn sa-danger" title="Delete subject" onclick=\'confirmDeleteSubject(' + sid + ',' + EMS.arg(s.subject_name) + ')\'>' +
            '<i class="fas fa-trash"></i></button>'
        : '<div class="sa-btn-disabled" tabindex="0" title="' + escHtml(delTip) + '">' +
            '<i class="fas fa-trash"></i>' +
            '<span class="sa-tip">' + escHtml(delTip) + '</span>' +
          '</div>'
      ) +
    '</div>' +
  '</div>';
}

function escHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ─── Add / Edit Modal ─────────────────────────────────────────────
function openSubjectModal(preClassId, editId) {
  preClassId = preClassId || 0;
  editId     = editId     || null;
  editingId  = editId;

  let sub = null;
  if (editId) sub = subjects.find(s => parseInt(s.subject_id) === parseInt(editId));

  const isEdit   = !!sub;
  const selClass = isEdit ? parseInt(sub.class_id) : preClassId;
  const classNum = selClass
    ? (EMS_CLASSES.find(c => parseInt(c.class_id) === selClass)?.class_num || 0)
    : 0;
  const hasGroups  = classNum >= EMS.groupFrom;
  const hasGroupSelected = hasGroups && !!(sub && sub.group_id);
  const classLabel = isEdit
    ? (sub?.class_label || '')
    : (selClass ? (EMS_CLASSES.find(c => parseInt(c.class_id) === selClass)?.label || '') : '');

  // Build modal content
  let classOpts = '<option value="">— Select class —</option>';
  EMS_CLASSES.forEach(c => {
    classOpts += '<option value="' + c.class_id + '" data-num="' + c.class_num + '"' +
      (parseInt(c.class_id) === selClass ? ' selected' : '') + '>' + escHtml(c.label) + '</option>';
  });

  let groupOpts = '<option value="">All Groups (Common)</option>';
  EMS_GROUPS.forEach(g => {
    groupOpts += '<option value="' + g.group_id + '"' +
      (sub && parseInt(sub.group_id) === parseInt(g.group_id) ? ' selected' : '') + '>' +
      escHtml(g.group_name) + '</option>';
  });

  const body =
    '<div class="group-hint-modal' + (hasGroups ? '' : ' hidden') + '" id="mdGroupHint">' +
      '<i class="fas fa-circle-info"></i>' +
      '<span><strong>This class has groups.</strong> Choose <em>All Groups</em> for common subjects (Bangla, English), or pick a specific group.</span>' +
    '</div>' +
    '<div class="modal-form-grid">' +
      '<div class="form-group mb-0 span-full">' +
        '<label class="form-label">Subject Name<span class="req">*</span></label>' +
        '<input type="text" id="mdName" class="form-control" placeholder="e.g. Mathematics, Physics, Bangla" maxlength="80" value="' + escHtml(sub?.subject_name || '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Class<span class="req">*</span></label>' +
        '<select id="mdClass" class="form-control" onchange="onMdClassChange()"' + (isEdit ? ' disabled' : '') + '>' + classOpts + '</select>' +
        (isEdit ? '<div class="form-hint"><i class="fas fa-lock"></i> Class cannot be changed</div>' : '') +
      '</div>' +
      '<div class="form-group mb-0' + (hasGroups ? '' : ' hidden') + '" id="mdGroupWrap">' +
        '<label class="form-label">Group</label>' +
        '<select id="mdGroup" class="form-control" onchange="onMdGroupChange()">' + groupOpts + '</select>' +
        '<div class="form-hint"><i class="fas fa-circle-info"></i> Leave blank = All groups</div>' +
      '</div>' +
      '<div class="form-group mb-0 span-full">' +
        '<label class="form-label">Subject Code <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(optional)</span></label>' +
        '<input type="text" id="mdCode" class="form-control" placeholder="e.g. 101, ICT, ENG" maxlength="10" value="' + escHtml(sub?.subject_code || '') + '" autocomplete="off" style="text-transform:uppercase">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">Written Marks <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(optional)</span></label>' +
        '<input type="number" id="mdWritten" class="form-control" placeholder="e.g. 70" min="0" max="500" value="' + (sub?.written_marks ?? '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="form-group mb-0">' +
        '<label class="form-label">MCQ Marks <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(optional)</span></label>' +
        '<input type="number" id="mdMcq" class="form-control" placeholder="e.g. 30" min="0" max="500" value="' + (sub?.mcq_marks ?? '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="form-group mb-0 span-full">' +
        '<label class="form-label">Exam Duration <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(optional)</span></label>' +
        '<div style="display:flex;gap:8px;align-items:center;width:100%">' +
          '<input type="number" id="mdDurationHours" class="form-control" placeholder="Hours" min="0" max="23" style="flex:1;min-width:0" value="' + (sub?.exam_duration != null ? Math.floor(sub.exam_duration / 60) : '') + '" autocomplete="off">' +
          '<span style="font-size:12.5px;color:var(--text-muted);flex-shrink:0">hr(s)</span>' +
          '<input type="number" id="mdDurationMinutes" class="form-control" placeholder="Minutes" min="0" max="59" style="flex:1;min-width:0" value="' + (sub?.exam_duration != null ? (sub.exam_duration % 60) : '') + '" autocomplete="off">' +
          '<span style="font-size:12.5px;color:var(--text-muted);flex-shrink:0">min(s)</span>' +
        '</div>' +
      '</div>' +
      '<div class="type-toggle-row span-full' + (hasGroupSelected ? '' : ' hidden') + (sub?.is_choice == 1 ? ' checked' : '') + '" id="mdTypeWrap" onclick="mdToggleChoice()">' +
        '<div class="type-toggle-switch"></div>' +
        '<input type="checkbox" id="mdIsChoice"' + (sub?.is_choice == 1 ? ' checked' : '') + ' style="display:none">' +
        '<div class="type-toggle-text">' +
          '<div class="ttl-title">Choice Subject</div>' +
          '<div class="ttl-sub">Turn on if this is a optional or main subject for the group</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  window.openModal({
    icon:         isEdit ? 'fa-pen' : 'fa-plus',
    iconClass:    isEdit ? 'icon-info' : 'icon-success',
    title: '<span class="md-title-row' + (classLabel ? '' : ' no-chip') + '">' +
              '<span class="md-title-text">' + (isEdit ? 'Edit Subject' : 'Add New Subject') + '</span>' +
              (classLabel ? '<span class="md-class-chip">' + escHtml(classLabel) + '</span>' : '') +
           '</span>',
    subtitle:     '',
    body:         body,
    confirmLabel: isEdit ? 'Save Changes' : 'Add Subject',
    confirmClass: isEdit ? 'btn-primary'  : 'btn-success',
    cancelLabel:  'Cancel',
    onConfirm:    saveSubject,
  });

  // Focus name field after modal renders
  //setTimeout(() => { document.getElementById('mdName')?.focus(); }, 80);
}

function onMdClassChange() {
  const sel = document.getElementById('mdClass');
  if (!sel) return;
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  const gw  = document.getElementById('mdGroupWrap');
  const gh  = document.getElementById('mdGroupHint');
  if (num >= EMS.groupFrom) {
    gw?.classList.remove('hidden');
    gh?.classList.remove('hidden');
  } else {
    gw?.classList.add('hidden');
    gh?.classList.add('hidden');
    if (document.getElementById('mdGroup')) document.getElementById('mdGroup').value = '';
  }
  onMdGroupChange();
}

function mdToggleChoice() {
  const wrap = document.getElementById('mdTypeWrap');
  const chk  = document.getElementById('mdIsChoice');
  if (!wrap || !chk) return;
  chk.checked = !chk.checked;
  wrap.classList.toggle('checked', chk.checked);
}

function onMdGroupChange() {
  const groupSel = document.getElementById('mdGroup');
  const tw        = document.getElementById('mdTypeWrap');
  const isChoiceEl = document.getElementById('mdIsChoice');
  // Toggle only meaningful once a SPECIFIC group is picked (not "All Groups (Common)" which has value "").
  if (groupSel && groupSel.value !== '') {
    tw?.classList.remove('hidden');
    // Sync checked state
    if (isChoiceEl) tw?.classList.toggle('checked', isChoiceEl.checked);
  } else {
    tw?.classList.add('hidden');
    tw?.classList.remove('checked');
    if (isChoiceEl) isChoiceEl.checked = false;
  }
}

// ─── Save (create or edit) ────────────────────────────────────────
async function saveSubject() {
  const name      = (document.getElementById('mdName')?.value      || '').trim();
  const code      = (document.getElementById('mdCode')?.value      || '').trim().toUpperCase();
  const classEl   = document.getElementById('mdClass');
  const groupEl   = document.getElementById('mdGroup');
  const classId   = classEl ? classEl.value : '';
  const groupId   = groupEl ? groupEl.value : '';
  const written   = (document.getElementById('mdWritten')?.value   || '').trim();
  const mcq       = (document.getElementById('mdMcq')?.value       || '').trim();
  const durHours  = (document.getElementById('mdDurationHours')?.value   || '').trim();
  const durMins   = (document.getElementById('mdDurationMinutes')?.value || '').trim();
  const typeWrap  = document.getElementById('mdTypeWrap');
  const isChoice  = document.getElementById('mdIsChoice')?.checked || false;

  if (!name)    { showToast('warning', 'Required', 'Please enter a subject name.'); openSubjectModal(parseInt(classId)||0, editingId); return; }
  if (!classId && !editingId) { showToast('warning', 'Required', 'Please select a class.'); openSubjectModal(0, null); return; }
  if (written !== '' && (isNaN(written) || Number(written) < 0)) { showToast('warning', 'Invalid', 'Written marks must be a positive number.'); return; }
  if (mcq !== '' && (isNaN(mcq) || Number(mcq) < 0)) { showToast('warning', 'Invalid', 'MCQ marks must be a positive number.'); return; }
  if (durHours !== '' && (isNaN(durHours) || Number(durHours) < 0)) { showToast('warning', 'Invalid', 'Duration hours must be a positive number.'); return; }
  if (durMins  !== '' && (isNaN(durMins)  || Number(durMins)  < 0 || Number(durMins) > 59)) { showToast('warning', 'Invalid', 'Duration minutes must be between 0 and 59.'); return; }

  // Combine hours+minutes into total minutes. Empty/zero in both fields => no duration set.
  let totalMinutes = '';
  if (durHours !== '' || durMins !== '') {
    totalMinutes = (Number(durHours || 0) * 60) + Number(durMins || 0);
    if (totalMinutes <= 0) totalMinutes = '';
  }

  const data = {
    action:        editingId ? 'edit' : 'create',
    subject_name:  name,
    subject_code:  code,
    group_id:      groupId,
    written_marks: written,
    mcq_marks:     mcq,
    exam_duration: totalMinutes,
    // Only meaningful once a specific group is picked; backend re-validates this too.
    is_choice:     (typeWrap && !typeWrap.classList.contains('hidden')) ? (isChoice ? '1' : '0') : '',
  };
  if (editingId) data.subject_id = editingId;
  else           data.class_id   = classId;

  showToast('info', 'Saving…', '', 3000);

  const res = await ajax(data);

  if (!res.ok) {
    showToast('danger', 'Error', res.msg);
    // Re-open modal with filled data to let them fix the error
    if (editingId) openSubjectModal(0, editingId);
    else { const cid = parseInt(classId)||0; openSubjectModal(cid, null); }
    return;
  }

  if (editingId) {
    // Update in state
    subjects = subjects.map(s =>
      parseInt(s.subject_id) === editingId
        ? { ...s, subject_name: res.subject_name, subject_code: res.subject_code || null, group_id: res.group_id, group_name: res.group_name,
            written_marks: res.written_marks, mcq_marks: res.mcq_marks, exam_duration: res.exam_duration, is_choice: res.is_choice }
        : s
    );
  } else {
    subjects.push(res.subject);
  }

  showToast('success', 'Done', res.msg);
  renderSubjects();
}

// ─── Toggle active ────────────────────────────────────────────────
function toggleSubject(sid) {
  const sub = subjects.find(s => parseInt(s.subject_id) === sid);
  if (!sub) return;

  const activating = !sub.is_active;
  const name = sub.subject_name;

  window.openModal({
    icon: activating ? 'fa-toggle-on' : 'fa-toggle-off',
    iconClass: activating ? 'icon-success' : 'icon-warning',
    title: activating ? 'Activate Subject?' : 'Deactivate Subject?',
    subtitle: name,
    body: activating
      ? '<strong>' + escHtml(name) + '</strong> will become available again for exams and routines.'
      : '<strong>' + escHtml(name) + '</strong> will be hidden from new exams and routines. Existing records are kept.',
    confirmLabel: activating ? 'Yes, Activate' : 'Yes, Deactivate',
    confirmClass: activating ? 'btn-success' : 'btn-danger',
    onConfirm: async function() {
      const row = document.getElementById('sr-' + sid);
      if (row) row.style.opacity = '0.4';

      const res = await ajax({ action: 'toggle', subject_id: sid });
      if (!res.ok) { showToast('danger', 'Error', res.msg); if (row) row.style.opacity = ''; return; }

      subjects = subjects.map(s => parseInt(s.subject_id) === sid ? { ...s, is_active: res.is_active } : s);
      showToast(res.is_active ? 'success' : 'info', res.is_active ? 'Activated' : 'Deactivated', res.msg);
      renderSubjects();
    }
  });
}

// ─── Delete ───────────────────────────────────────────────────────
function confirmDeleteSubject(sid, name) {
  window.openModal({
    icon: 'fa-trash', iconClass: 'icon-danger',
    title: 'Delete Subject?', subtitle: name,
    body: '<strong>' + escHtml(name) + '</strong> has no exams or routines linked.<br>This <strong>cannot be undone</strong>.',
    confirmLabel: 'Yes, Delete', confirmClass: 'btn-danger',
    onConfirm: async function() {
      const res = await ajax({ action: 'delete', subject_id: sid });
      if (!res.ok) { showToast('danger', 'Cannot Delete', res.msg); return; }

      // Animate row out
      const row = document.getElementById('sr-' + sid);
      if (row) {
        row.classList.add('subj-removing');
        setTimeout(() => {
          subjects = subjects.filter(s => parseInt(s.subject_id) !== sid);
          renderSubjects();
        }, 260);
      } else {
        subjects = subjects.filter(s => parseInt(s.subject_id) !== sid);
        renderSubjects();
      }
      showToast('success', 'Deleted', res.msg);
    }
  });
}

// ─── Init ─────────────────────────────────────────────────────────
renderSubjects();
