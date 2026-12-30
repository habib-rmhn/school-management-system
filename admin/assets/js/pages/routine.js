/* EMS admin - routine page */
/* ═══════════════════════════════════════════════════════════════
   CLASS ROUTINE BUILDER — Full AJAX
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL = EMS.base + '/admin/ajax/routine';

// Bangladesh school days: Sat–Thu
const DAYS = [
  { num: 0, short: 'Sat', long: 'Saturday'  },
  { num: 1, short: 'Sun', long: 'Sunday'    },
  { num: 2, short: 'Mon', long: 'Monday'    },
  { num: 3, short: 'Tue', long: 'Tuesday'   },
  { num: 4, short: 'Wed', long: 'Wednesday' },
  { num: 5, short: 'Thu', long: 'Thursday'  },
];

// 10 subject colours (cycling by subject_id)
const COLOURS = ['sc-0','sc-1','sc-2','sc-3','sc-4','sc-5','sc-6','sc-7','sc-8','sc-9'];

// ── State ────────────────────────────────────────────────────────
let allSubjects  = [];
let allTeachers  = [];
let subjectAssignments = {}; // subject_id → {teacher_uid, teacher_name, designation}
let slots        = {};   // key: "day_period" → slot object
let periodTimes  = [];   // [{period_number, start_time, end_time}]
let subjectColours = {}; // subject_id → colour class
let colourIdx    = 0;
let ctx = { sessionId: 0, classId: 0, groupId: 0, classLabel: '' };

// Slot modal state
let modalMode   = 'add'; // 'add' | 'edit'
let modalDay    = 0;
let modalPeriod = 0;
let modalSlotId = 0;

// ── CSRF ────────────────────────────────────────────────────────
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

// ── AJAX ────────────────────────────────────────────────────────
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => {
    if (v !== null && v !== undefined) fd.append(k, v);
  });
  const res  = await fetch(AJAX_URL, { method:'POST', body:fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

function esc(s) {
  if (!s) return '';
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':');
  const hh = parseInt(h); const ampm = hh >= 12 ? 'PM' : 'AM';
  return (hh % 12 || 12) + ':' + m + ' ' + ampm;
}

// ── Selectors ────────────────────────────────────────────────────
function onClassChange() {
  const sel = document.getElementById('selClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  document.getElementById('groupWrap').style.display = num >= EMS.groupFrom ? '' : 'none';
  if (num < EMS.groupFrom) document.getElementById('selGroup').value = '';
  triggerAutoLoad();
}

let _autoLoadTimer = null;
function triggerAutoLoad() {
  clearTimeout(_autoLoadTimer);
  const sid = document.getElementById('selSession').value;
  const cid = document.getElementById('selClass').value;
  if (!sid || !cid) return;
  _autoLoadTimer = setTimeout(() => loadRoutine(), 80);
}

// ── Colour for subject ───────────────────────────────────────────
function colourFor(subjectId) {
  if (!subjectId) return 'sc-9';
  if (!subjectColours[subjectId]) {
    subjectColours[subjectId] = COLOURS[colourIdx % COLOURS.length];
    colourIdx++;
  }
  return subjectColours[subjectId];
}

// ── Load routine ─────────────────────────────────────────────────
async function loadRoutine() {
  const sessionId = document.getElementById('selSession').value;
  const classId   = document.getElementById('selClass').value;
  const groupId   = document.getElementById('selGroup')?.value || '';

  if (!sessionId || !classId) {
    showToast('warning','Required','Please select a session and class.');
    return;
  }

  ctx = {
    sessionId: parseInt(sessionId),
    classId:   parseInt(classId),
    groupId:   parseInt(groupId) || 0,
    classLabel: '',
  };
  slots = {}; periodTimes = []; subjectColours = {}; colourIdx = 0; subjectAssignments = {};

  document.getElementById('routineContent').innerHTML =
    '<div class="routine-placeholder"><i class="fas fa-spinner spin" style="font-size:40px"></i>' +
    '<h3 style="margin-top:14px;font-weight:500">Loading routine…</h3></div>';
  document.getElementById('headerActions').style.display = 'none';

  // Single request to get everything — avoids CSRF token collision from parallel requests
  const res = await ajax({
    action:     'fetch_routine_data',
    session_id: sessionId,
    class_id:   classId,
    group_id:   groupId,
  });

  if (!res.ok) { showToast('danger','Error', res.msg); return; }

  ctx.classLabel     = res.class_label    || '';
  allSubjects        = res.subjects       || [];
  allTeachers        = res.teachers       || [];
  subjectAssignments = res.assignments    || {};

  // Build slots map
  (res.slots || []).forEach(sl => {
    slots[sl.day_of_week + '_' + sl.period_number] = sl;
    if (sl.subject_id) colourFor(sl.subject_id);
  });

  periodTimes = res.period_times || [];

  renderGrid();
  document.getElementById('headerActions').style.display = '';
}

// ── Render full grid ─────────────────────────────────────────────
function renderGrid() {
  // Today in Bangladesh (0=Sat…5=Thu)
  const jsDow = new Date().getDay(); // 0=Sun…6=Sat
  const bdDay = (jsDow + 1) % 7; // Sat=0
  const isFriday = jsDow === 5; // no class Friday

  const sessSel = document.getElementById('selSession');
  const sessLabel = sessSel.options[sessSel.selectedIndex]?.text?.replace(' (Current)','') || '';
  const groupSel  = document.getElementById('selGroup');
  const groupLabel= groupSel?.value ? ' · ' + groupSel.options[groupSel.selectedIndex]?.text : '';

  // Stats
  const filled   = Object.values(slots).filter(s => s.subject_id).length;
  const possible = periodTimes.length * 6;

  let html =
    // Toolbar
    '<div class="grid-toolbar">' +
      '<div class="gt-left">' +
        '<span style="font-size:15px;font-weight:700;color:var(--text)">' +
          '<i class="fas fa-school" style="color:var(--primary);margin-right:6px"></i>' +
          esc(ctx.classLabel) + esc(groupLabel) +
        '</span>' +
        '<span class="ctx-badge" style="background:var(--primary-xlight);color:var(--primary)">' +
          '<i class="fas fa-calendar-alt"></i>' + esc(sessLabel) +
        '</span>' +
        '<span class="ctx-badge" style="background:var(--bg);border:1px solid var(--border);color:var(--text-muted)">' +
          filled + '/' + possible + ' slots filled' +
        '</span>' +
      '</div>' +
      '<div class="gt-right">' +
        '<button class="btn btn-sm btn-outline" onclick="loadRoutine()">' +
          '<i class="fas fa-rotate-right"></i> Refresh' +
        '</button>' +
      '</div>' +
    '</div>' +

    // Legend
    '<div class="legend">' +
      '<div class="legend-item"><div class="legend-dot" style="background:var(--green)"></div> Filled</div>' +
      '<div class="legend-item"><div class="legend-dot" style="background:var(--border)"></div> Empty — click to add</div>' +
      (isFriday ? '' : '<div class="legend-item"><div class="legend-dot" style="background:var(--primary-xlight);border:1px solid var(--primary-light)"></div> Today</div>') +
    '</div>' +

    // Grid
    '<div class="routine-wrap"><table class="routine-table"><thead><tr>' +
      '<th class="col-period th-period">Period</th>';

  DAYS.forEach(d => {
    const isToday = (!isFriday) && d.num === bdDay;
    html += '<th class="col-day ' + (isToday ? 'th-today' : 'th-day') + '">' +
      d.short + '</th>';
  });
  html += '</tr></thead><tbody>';

  if (periodTimes.length === 0) {
    html += '<tr><td colspan="7" style="padding:32px;text-align:center;color:var(--text-muted);font-size:13.5px">' +
      '<i class="fas fa-clock" style="font-size:24px;display:block;margin: 0 auto 10px;color:var(--text-light)"></i>' +
      'No periods defined yet. Add a period row below to start building the schedule.' +
      '</td></tr>';
  }

  periodTimes.forEach(pt => {
    const pn = pt.period_number;
    html +=
      '<tr>' +
      '<td class="period-cell">' +
        '<span class="period-label">Period ' + pn + '</span>' +
        '<span class="period-time">' + fmtTime(pt.start_time) + '<br>' + fmtTime(pt.end_time) + '</span>' +
        '<button class="period-del-btn" onclick="deletePeriodRow(' + pn + ',event)" title="Remove this period row">' +
          '<i class="fas fa-trash"></i>' +
        '</button>' +
      '</td>';

    DAYS.forEach(d => {
      const isToday = (!isFriday) && d.num === bdDay;
      const key  = d.num + '_' + pn;
      const slot = slots[key];
      html += renderSlotCell(d.num, pn, slot, isToday, pt);
    });

    html += '</tr>';
  });

  html += '</tbody></table></div>';

  // Add period bar
  html += renderAddPeriodBar();

  document.getElementById('routineContent').innerHTML = html;
}

function renderSlotCell(day, period, slot, isToday, pt) {
  const key = day + '_' + period;

  if (slot && slot.subject_id) {
    const colour   = colourFor(slot.subject_id);
    // A combined (All Groups) slot viewed from within a specific group's
    // filter is shown for context but can't be edited/cleared from here —
    // it belongs to every group, so it can only be managed from the
    // All Groups view itself.
    const isLocked = ctx.groupId !== 0 && parseInt(slot.group_id) === 0;

    if (isLocked) {
      return '<td class="slot-cell locked ' + (isToday ? 'today-col' : '') + '" ' +
        'onclick="lockedSlotClick()" title="Combined (All Groups) subject — switch to All Groups view to edit">' +
        '<div class="slot-filled slot-locked ' + colour + '">' +
          (slot.subject_code ? '<span class="slot-code">' + esc(slot.subject_code) + '</span>' : '') +
          '<span class="slot-subject">' + esc(slot.subject_name || '') + '</span>' +
          (slot.teacher_name
            ? '<span class="slot-teacher"><i class="fas fa-chalkboard-teacher" style="font-size:9px;opacity:.8"></i> ' + esc(slot.teacher_name) + '</span>'
            : '<span class="slot-teacher" style="opacity:.6;font-style:italic">No teacher</span>') +
          '<span class="slot-lock-badge" title="All Groups"><i class="fas fa-lock"></i></span>' +
        '</div>' +
      '</td>';
    }

    return '<td class="slot-cell ' + (isToday ? 'today-col' : '') + '" ' +
      'onclick="openEditSlot(' + day + ',' + period + ',' + slot.routine_id + ')">' +
      '<div class="slot-filled ' + colour + '">' +
        (slot.subject_code ? '<span class="slot-code">' + esc(slot.subject_code) + '</span>' : '') +
        '<span class="slot-subject">' + esc(slot.subject_name || '') + '</span>' +
        (slot.teacher_name
          ? '<span class="slot-teacher"><i class="fas fa-chalkboard-teacher" style="font-size:9px;opacity:.8"></i> ' + esc(slot.teacher_name) + '</span>'
          : '<span class="slot-teacher" style="opacity:.6;font-style:italic">No teacher</span>') +
        '<div class="slot-actions">' +
          '<button class="slot-act-btn" title="Edit" onclick="event.stopPropagation();openEditSlot(' + day + ',' + period + ',' + slot.routine_id + ')">' +
            '<i class="fas fa-pen"></i>' +
          '</button>' +
          '<button class="slot-act-btn del" title="Clear" onclick="event.stopPropagation();deleteSlot(' + slot.routine_id + ',' + day + ',' + period + ')">' +
            '<i class="fas fa-xmark"></i>' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</td>';
  }

  // Empty slot
  if (slot && !slot.subject_id) {
    // Slot exists in DB but no subject — show as empty but with routine_id
    return '<td class="slot-cell empty ' + (isToday ? 'today-col' : '') + '" ' +
      'onclick="openAddSlot(' + day + ',' + period + ',\'' + pt.start_time + '\',\'' + pt.end_time + '\')">' +
      '<div class="slot-add-hint"><i class="fas fa-plus-circle"></i></div>' +
    '</td>';
  }

  return '<td class="slot-cell empty ' + (isToday ? 'today-col' : '') + '" ' +
    'onclick="openAddSlot(' + day + ',' + period + ',\'' + pt.start_time + '\',\'' + pt.end_time + '\')">' +
    '<div class="slot-add-hint"><i class="fas fa-plus-circle"></i></div>' +
  '</td>';
}

function renderAddPeriodBar() {
  // Next suggested period number
  const maxPeriod = periodTimes.length > 0
    ? Math.max(...periodTimes.map(p => p.period_number))
    : 0;
  const nextPeriod = maxPeriod + 1;

  // Suggest times based on last period
  let suggestStart = '08:00', suggestEnd = '08:45';
  if (periodTimes.length > 0) {
    const last = periodTimes[periodTimes.length - 1];
    // Add 5 min break after last period end
    const [eh, em] = last.end_time.split(':').map(Number);
    const startMin = eh * 60 + em + 5;
    const sh = String(Math.floor(startMin / 60)).padStart(2,'0');
    const sm = String(startMin % 60).padStart(2,'0');
    suggestStart = sh + ':' + sm;
    const endMin = startMin + 45;
    const esh = String(Math.floor(endMin / 60)).padStart(2,'0');
    const esm = String(endMin % 60).padStart(2,'0');
    suggestEnd = esh + ':' + esm;
  }

  return '<div class="add-period-bar">' +
    '<span class="apb-label"><i class="fas fa-plus" style="color:var(--primary)"></i> Add Period Row</span>' +
    '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
      '<label style="font-size:12px;font-weight:600;color:var(--text-muted)">Period #</label>' +
      '<input type="number" class="apb-input" id="apbPeriod" value="' + nextPeriod + '" min="1" max="12">' +
    '</div>' +
    '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
      '<label style="font-size:12px;font-weight:600;color:var(--text-muted)">From</label>' +
      '<input type="time" class="apb-input" id="apbStart" value="' + suggestStart + '">' +
      '<label style="font-size:12px;font-weight:600;color:var(--text-muted)">To</label>' +
      '<input type="time" class="apb-input" id="apbEnd" value="' + suggestEnd + '">' +
    '</div>' +
    '<button class="btn btn-sm btn-primary" onclick="addPeriodRow()">' +
      '<i class="fas fa-plus"></i> Add Period ' +
      '<span id="apbPeriodPreview">' + nextPeriod + '</span>' +
    '</button>' +
    '<span style="font-size:12px;color:var(--text-muted)">' +
      'Creates empty slots across all 6 days for this period' +
    '</span>' +
  '</div>';
}

// ── Locked (combined) slot clicked from a group-specific view ─────
function lockedSlotClick() {
  showToast('warning', 'All Groups Subject',
    'This period is assigned via the All Groups view. Switch to All Groups to edit or remove it.');
}

// ── Open ADD slot modal ───────────────────────────────────────────
function openAddSlot(day, period, startTime, endTime) {
  modalMode   = 'add';
  modalDay    = day;
  modalPeriod = period;
  modalSlotId = 0;

  const body = buildSlotModalBody(day, period, startTime, endTime, null);

  window.openModal({
    icon:         'fa-plus-circle',
    iconClass:    'icon-success',
    title:        'Add Slot',
    subtitle:     DAYS[day].long + ' — Period ' + period,
    body:         body,
    confirmLabel: 'Save Slot',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm:    () => saveSlot(),
  });
  setTimeout(() => document.getElementById('mdSubject')?.focus(), 80);
}

// ── Open EDIT slot modal ──────────────────────────────────────────
function openEditSlot(day, period, routineId) {
  modalMode   = 'edit';
  modalDay    = day;
  modalPeriod = period;
  modalSlotId = routineId;

  const slot = slots[day + '_' + period];
  const body = buildSlotModalBody(
    day, period,
    slot?.start_time || '',
    slot?.end_time   || '',
    slot
  );

  window.openModal({
    icon:         'fa-pen',
    iconClass:    'icon-info',
    title:        'Edit Slot',
    subtitle:     DAYS[day].long + ' — Period ' + period,
    body:         body,
    confirmLabel: 'Update Slot',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm:    () => saveSlot(),
  });
  setTimeout(() => document.getElementById('mdSubject')?.focus(), 80);
}

function buildSlotModalBody(day, period, startTime, endTime, existing) {
  // Subject options
  let subjOpts = '<option value="">— No subject —</option>';
  allSubjects.forEach(s => {
    const sel = existing && parseInt(s.subject_id) === parseInt(existing.subject_id) ? ' selected' : '';
    const label = s.subject_name + (s.subject_code ? ' (' + s.subject_code + ')' : '')
                + (s.group_name ? ' [' + s.group_name + ']' : '');
    subjOpts += '<option value="' + esc(s.subject_id) + '"' + sel + '>' + esc(label) + '</option>';
  });

  // Teacher options — pre-select from:
  //  1. existing slot's teacher (edit mode)
  //  2. subject assignment from Assign Teacher page (add mode, if subject already has a teacher)
  //     We'll set the default selected teacher via JS after subject changes (mdSubject onchange)
  let defaultTeacherUid = '';
  if (existing && existing.teacher_uid) {
    defaultTeacherUid = existing.teacher_uid;
  }

  let teachOpts = '<option value="">— No teacher —</option>';
  allTeachers.forEach(t => {
    const sel = t.sys_uid === defaultTeacherUid ? ' selected' : '';
    const label = t.full_name + (t.designation ? ' · ' + t.designation : '');
    teachOpts += '<option value="' + esc(t.sys_uid) + '"' + sel + '>' + esc(label) + '</option>';
  });

  // Hint about assigned teacher (for add mode)
  let assignHint = '';
  if (!existing) {
    assignHint =
      '<div id="assignHint" style="font-size:11.5px;color:var(--text-muted);margin-top:4px;display:none">' +
        '<i class="fas fa-info-circle" style="color:var(--primary)"></i> ' +
        'Auto-filled from Assign Teacher page. You can change it.' +
      '</div>';
  }

  return '<div class="slot-modal-grid">' +
    '<div class="form-group mb-0 full">' +
      '<label class="form-label">Subject</label>' +
      '<select id="mdSubject" class="form-control" onchange="onModalSubjectChange()">' + subjOpts + '</select>' +
    '</div>' +
    '<div class="form-group mb-0 full">' +
      '<label class="form-label">Teacher</label>' +
      '<select id="mdTeacher" class="form-control" onchange="checkConflict()">' + teachOpts + '</select>' +
      assignHint +
      '<div class="conflict-alert hidden" id="conflictAlert">' +
        '<i class="fas fa-triangle-exclamation"></i>' +
        '<span id="conflictMsg"></span>' +
      '</div>' +
    '</div>' +
    '<div class="form-group mb-0">' +
      '<label class="form-label">Start Time <span class="req">*</span></label>' +
      '<input type="time" id="mdStart" class="form-control" value="' + esc(startTime.substring(0,5)) + '">' +
    '</div>' +
    '<div class="form-group mb-0">' +
      '<label class="form-label">End Time <span class="req">*</span></label>' +
      '<input type="time" id="mdEnd" class="form-control" value="' + esc(endTime.substring(0,5)) + '">' +
    '</div>' +
  '</div>';
}

// ── When subject changes in Add Slot modal, auto-fill assigned teacher ──
function onModalSubjectChange() {
  if (modalMode !== 'add') return; // only auto-fill in add mode
  const subjSel    = document.getElementById('mdSubject');
  const teachSel   = document.getElementById('mdTeacher');
  const hintEl     = document.getElementById('assignHint');
  if (!subjSel || !teachSel) return;

  const subjectId  = subjSel.value;
  const assignment = subjectAssignments[subjectId];

  if (assignment && assignment.teacher_uid) {
    teachSel.value = assignment.teacher_uid;
    if (hintEl) hintEl.style.display = '';
    checkConflict();
  } else {
    // No assignment — clear teacher selection
    teachSel.value = '';
    if (hintEl) hintEl.style.display = 'none';
    const alertEl = document.getElementById('conflictAlert');
    if (alertEl) alertEl.classList.add('hidden');
  }
}

// ── Check teacher conflict ────────────────────────────────────────
async function checkConflict() {
  const teacherUid = document.getElementById('mdTeacher')?.value || '';
  const alertEl    = document.getElementById('conflictAlert');
  const msgEl      = document.getElementById('conflictMsg');
  if (!alertEl) return;

  if (!teacherUid) { alertEl.classList.add('hidden'); return; }

  const res = await ajax({
    action:        'check_conflict',
    session_id:    ctx.sessionId,
    class_id:      ctx.classId,
    day_of_week:   modalDay,
    period_number: modalPeriod,
    teacher_uid:   teacherUid,
    exclude_id:    modalSlotId,
  });

  if (res.ok && res.conflict) {
    msgEl.textContent = 'Warning: This teacher is already assigned to ' +
      (res.class_label || 'another class') +
      (res.subject ? ' (' + res.subject + ')' : '') +
      ' at this period.';
    alertEl.classList.remove('hidden');
  } else {
    alertEl.classList.add('hidden');
  }
}

// ── Save slot ─────────────────────────────────────────────────────
async function saveSlot(again) {
  const { subjectId, teacherUid, startTime, endTime } = again || {
    subjectId:  document.getElementById('mdSubject')?.value || '',
    teacherUid: document.getElementById('mdTeacher')?.value || '',
    startTime:  document.getElementById('mdStart')?.value   || '',
    endTime:    document.getElementById('mdEnd')?.value     || '',
  };

  if (!startTime || !endTime) {
    showToast('warning','Required','Please set start and end times.');
    return;
  }
  if (endTime <= startTime) {
    showToast('warning','Invalid Time','End time must be after start time.');
    return;
  }

  const res = await ajax({
    action:        'save_slot',
    session_id:    ctx.sessionId,
    class_id:      ctx.classId,
    group_id:      ctx.groupId || '',
    day_of_week:   modalDay,
    period_number: modalPeriod,
    start_time:    startTime,
    end_time:      endTime,
    subject_id:    subjectId,
    teacher_uid:   teacherUid,
    routine_id:    modalSlotId,
    force:         again ? 1 : '',
  });

  if (res.needs_confirm) {
    window.openModal({
      icon: 'fa-triangle-exclamation', iconClass: 'icon-warning', title: 'Teacher Is Busy',
      body: esc(res.msg) + '<br>Do you still want to save it?',
      confirmLabel: 'Save Anyway', cancelLabel: 'No, Go Back',
      onConfirm: () => saveSlot({ subjectId, teacherUid, startTime, endTime }),
    });
    return;
  }

  if (!res.ok) { showToast('danger','Error', res.msg); return; }

  const saved = res.slot;
  const key   = saved.day_of_week + '_' + saved.period_number;
  slots[key]  = saved;

  // Keep subjectAssignments in sync so future slots in this session are pre-filled
  if (saved.subject_id && saved.teacher_uid) {
    subjectAssignments[saved.subject_id] = {
      teacher_uid:  saved.teacher_uid,
      teacher_name: saved.teacher_name || '',
      designation:  saved.designation  || '',
    };
  } else if (saved.subject_id && !saved.teacher_uid) {
    delete subjectAssignments[saved.subject_id];
  }

  // Update period times if changed
  const ptIdx = periodTimes.findIndex(p => p.period_number === parseInt(saved.period_number));
  if (ptIdx >= 0) {
    periodTimes[ptIdx].start_time = saved.start_time;
    periodTimes[ptIdx].end_time   = saved.end_time;
  }

  showToast('success','Saved', res.msg);
  renderGrid();
}

// ── Delete slot ───────────────────────────────────────────────────
function deleteSlot(routineId, day, period) {
  window.openModal({
    icon: 'fa-xmark-circle', iconClass: 'icon-danger',
    title: 'Clear Slot?',
    subtitle: DAYS[day].long + ' — Period ' + period,
    body: 'This will remove the subject and teacher assignment from this slot.',
    confirmLabel: 'Yes, Clear', confirmClass: 'btn-danger',
    onConfirm: async function() {
      const res = await ajax({ action:'delete_slot', routine_id:routineId });
      if (!res.ok) { showToast('danger','Error',res.msg); return; }
      const key = day + '_' + period;
      delete slots[key];
      showToast('success','Cleared','Slot cleared.');
      renderGrid();
    }
  });
}

// ── Add period row ────────────────────────────────────────────────
async function addPeriodRow() {
  const periodNum = parseInt(document.getElementById('apbPeriod')?.value || '0');
  const startTime = document.getElementById('apbStart')?.value || '';
  const endTime   = document.getElementById('apbEnd')?.value   || '';

  if (periodNum < 1) { showToast('warning','Required','Enter a period number.'); return; }
  if (!startTime || !endTime) { showToast('warning','Required','Set start and end times.'); return; }
  if (endTime <= startTime) { showToast('warning','Invalid','End time must be after start time.'); return; }

  const btn = document.querySelector('.add-period-bar .btn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner spin"></i> Adding…'; }

  const res = await ajax({
    action:        'add_period_row',
    session_id:    ctx.sessionId,
    class_id:      ctx.classId,
    group_id:      ctx.groupId || '',
    period_number: periodNum,
    start_time:    startTime,
    end_time:      endTime,
  });

  if (!res.ok) { showToast('danger','Error',res.msg); if(btn){btn.disabled=false;btn.innerHTML='<i class="fas fa-plus"></i> Add Period';} return; }

  showToast('success','Added', res.msg);
  // Add to local periodTimes and create empty slot entries
  periodTimes.push({ period_number: periodNum, start_time: startTime, end_time: endTime });
  periodTimes.sort((a,b) => a.period_number - b.period_number);
  renderGrid();
}

// ── Delete period row ─────────────────────────────────────────────
function deletePeriodRow(periodNum, event) {
  event.stopPropagation();
  window.openModal({
    icon: 'fa-trash', iconClass: 'icon-danger',
    title: 'Remove Period ' + periodNum + '?',
    body: 'This will delete <strong>all slots</strong> for Period ' + periodNum +
          ' across every day and every group, including any subject and teacher ' +
          'assignments. This cannot be undone.',
    confirmLabel: 'Yes, Remove', confirmClass: 'btn-danger',
    onConfirm: async function() {
      const res = await ajax({
        action:        'delete_period_row',
        session_id:    ctx.sessionId,
        class_id:      ctx.classId,
        period_number: periodNum,
      });
      if (!res.ok) { showToast('danger','Error',res.msg); return; }

      // Remove from local state
      periodTimes = periodTimes.filter(p => p.period_number !== periodNum);
      DAYS.forEach(d => { delete slots[d.num + '_' + periodNum]; });

      showToast('success','Removed', res.msg);
      renderGrid();
    }
  });
}

// ── Print ────────────────────────────────────────────────────────
function printRoutine() {
  window.print();
}

// ── Sync period preview ───────────────────────────────────────────
document.addEventListener('input', function(e) {
  if (e.target && e.target.id === 'apbPeriod') {
    const prev = document.getElementById('apbPeriodPreview');
    if (prev) prev.textContent = e.target.value || '?';
  }
});

// ── Init ─────────────────────────────────────────────────────────
(function() {
  // Auto-load if current session and a class are pre-selected
  const sid = document.getElementById('selSession').value;
  const cid = document.getElementById('selClass').value;
  if (sid && cid) loadRoutine();
})();

// Print styles
const printStyle = document.createElement('style');
printStyle.textContent = `
  @media print {
    .ems-sidebar, .ems-topbar, .selector-panel, .grid-toolbar .gt-right,
    .add-period-bar, .slot-actions, .period-del-btn,
    .page-header .page-actions { display: none !important; }
    .ems-main { margin-left: 0 !important; padding-top: 0 !important; width: 100% !important; }
    .routine-wrap { overflow: visible !important; }
    .routine-table { min-width: 0 !important; font-size: 10px !important; }
    .slot-cell { height: 60px !important; }
    .slot-subject { font-size: 10px !important; }
    .slot-teacher { font-size: 9px !important; }
  }
`;
document.head.appendChild(printStyle);
