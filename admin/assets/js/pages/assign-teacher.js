/* EMS admin - assign-teacher page */
/* ═══════════════════════════════════════════════════════════════
   ASSIGN TEACHER — Full AJAX
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL = EMS.base + '/admin/ajax/assign-teacher';
const BASE_JS  = EMS.base;
const AVT_TEACH_M = EMS.base + '/assets/images/teacher-avatar-m.jpg';
const AVT_TEACH_F = EMS.base + '/assets/images/teacher-avatar-f.jpg';
const PHOTO_BASE  = EMS.base + '/uploads/teacher/photos/';

function avatarFor(gender) {
  return gender === 'female' ? AVT_TEACH_F : AVT_TEACH_M;
}
function teacherPhotoUrl(t) {
  return t && t.photo_path ? BASE_JS + '/' + t.photo_path : avatarFor(t ? t.gender : '');
}

// ── State ────────────────────────────────────────────────────────
let allTeachers   = [];   // fetched once
let currentSubjects   = [];
let currentAssignments = {};  // subject_id → {teacher_uid, teacher_name, designation}
let pendingChanges    = {};   // subject_id → teacher_uid (unsaved)
let hasUnsaved        = false;
let currentContext    = { sessionId: 0, classId: 0, groupId: 0 };

// ── CSRF ────────────────────────────────────────────────────────
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

// ── AJAX ────────────────────────────────────────────────────────
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k, v); });
  const res  = await fetch(AJAX_URL, { method: 'POST', body: fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── Tab switching ────────────────────────────────────────────────
function switchTab(tab) {
  document.getElementById('tabPanelAssign').style.display   = tab === 'assign'  ? '' : 'none';
  document.getElementById('tabPanelSummary').style.display  = tab === 'summary' ? '' : 'none';
  document.getElementById('tabAssign').classList.toggle('active',  tab === 'assign');
  document.getElementById('tabSummary').classList.toggle('active', tab === 'summary');
  if (tab === 'summary') loadSummary();
}

// ── Class change → show/hide group selector, then auto-load ─────────
function onClassChange() {
  const sel = document.getElementById('selClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  const gw  = document.getElementById('groupSelWrap');
  if (num >= EMS.groupFrom) { gw.style.display = ''; }
  else          { gw.style.display = 'none'; document.getElementById('selGroup').value = ''; }
  triggerAutoLoad();
}

let _autoLoadTimer = null;
function triggerAutoLoad() {
  clearTimeout(_autoLoadTimer);
  const sid = document.getElementById('selSession').value;
  const cid = document.getElementById('selClass').value;
  if (!sid || !cid) return;
  // Small debounce so group change doesn't double-fire
  _autoLoadTimer = setTimeout(() => loadAssignments(), 80);
}

// ── Load teachers once ───────────────────────────────────────────
async function ensureTeachers() {
  if (allTeachers.length > 0) return;
  const res = await ajax({ action: 'fetch_teachers' });
  if (res.ok) allTeachers = res.teachers || [];
}

// ── Load assignments ─────────────────────────────────────────────
async function loadAssignments() {
  const sessionId = document.getElementById('selSession').value;
  const classId   = document.getElementById('selClass').value;
  const groupId   = document.getElementById('selGroup')?.value || '';

  if (!sessionId || !classId) return; // silently ignore if incomplete

  // Check unsaved changes only when user explicitly changes selectors
  if (hasUnsaved) {
    const confirmed = await confirmLeave();
    if (!confirmed) return;
  }

  currentContext = {
    sessionId: parseInt(sessionId),
    classId:   parseInt(classId),
    groupId:   parseInt(groupId) || 0
  };
  pendingChanges = {};
  hasUnsaved     = false;

  document.getElementById('assignContent').innerHTML =
    '<div class="assign-placeholder"><i class="fas fa-spinner spin"></i><h3 style="margin-top:12px;font-weight:500">Loading subjects…</h3></div>';
  document.getElementById('headerActions').style.display = 'none';

  await ensureTeachers();

  const res = await ajax({
    action:     'fetch_assignments',
    session_id: sessionId,
    class_id:   classId,
    group_id:   groupId,
  });

  if (!res.ok) { showToast('danger', 'Error', res.msg); return; }

  currentSubjects    = res.subjects    || [];
  currentAssignments = res.assignments || {};

  if (res.warning) {
    document.getElementById('assignContent').innerHTML =
      '<div class="alert alert-warning" style="margin-bottom:0">' +
        '<i class="fas fa-triangle-exclamation"></i>' +
        '<div>' + esc(res.warning) + ' <a href="' + BASE_JS + '/admin/subjects" style="font-weight:600;color:var(--amber)">Add subjects →</a></div>' +
      '</div>';
    return;
  }

  renderAssignCards(res);
  document.getElementById('headerActions').style.display = '';
}

// ── Render subject cards ─────────────────────────────────────────
function renderAssignCards(res) {
  const subs     = res.subjects    || [];
  const assigns  = res.assignments || {};
  const clsLabel = res.class_label || '';
  const stuCount = res.student_count || 0;

  const assigned   = Object.keys(assigns).length;
  const total      = subs.length;
  const pct        = total > 0 ? Math.round(assigned / total * 100) : 0;

  const sessLabel = document.getElementById('selSession').options[document.getElementById('selSession').selectedIndex]?.text || '';

  let html =
    // Context bar
    '<div class="context-bar">' +
      '<div class="context-info">' +
        '<div class="context-label">' +
          '<i class="fas fa-school" style="color:var(--primary)"></i>' +
          esc(clsLabel) +
        '</div>' +
        '<span class="ctx-badge" style="background:var(--primary-xlight);color:var(--primary)">' +
          '<i class="fas fa-calendar-alt"></i>' + esc(sessLabel.replace(' (Current)','')) +
        '</span>' +
        '<span class="ctx-badge" style="background:var(--bg);color:var(--text-muted);border:1px solid var(--border)">' +
          '<i class="fas fa-users"></i>' + stuCount + ' students' +
        '</span>' +
      '</div>' +
    '</div>' +

    // Progress bar
    '<div class="assign-progress">' +
      '<div class="prog-item">' +
        '<div class="prog-val" id="progAssigned">' + assigned + '</div>' +
        '<div class="prog-lbl">Assigned</div>' +
      '</div>' +
      '<div class="prog-divider"></div>' +
      '<div class="prog-item">' +
        '<div class="prog-val">' + total + '</div>' +
        '<div class="prog-lbl">Total Subjects</div>' +
      '</div>' +
      '<div class="prog-divider"></div>' +
      '<div class="prog-item">' +
        '<div class="prog-val" style="color:var(--red)" id="progUnassigned">' + (total - assigned) + '</div>' +
        '<div class="prog-lbl">Unassigned</div>' +
      '</div>' +
      '<div class="prog-divider"></div>' +
      '<div class="prog-bar-wrap">' +
        '<div class="prog-bar-track">' +
          '<div class="prog-bar-fill" id="progBar" style="width:' + pct + '%"></div>' +
        '</div>' +
        '<div class="prog-pct" id="progPct">' + pct + '% complete</div>' +
      '</div>' +
    '</div>';

  // Subject cards
  const classNum = parseInt(res.class_num || 0);
  html += '<div class="subjects-assign-grid" id="subjectGrid">';
  subs.forEach(s => {
    const sid      = s.subject_id;
    const assigned = assigns[sid];
    const gname    = s.group_name;
    const gClass   = gname ? ('sgt-' + gname) : 'sgt-all';
    const gLabel   = gname || 'All Groups';
    const showGroupTag = classNum >= EMS.groupFrom;

    html +=
      '<div class="subj-assign-card ' + (assigned ? 'assigned' : 'unassigned') + '" id="sac-' + sid + '">' +
        '<div class="sac-head">' +
          '<div class="sac-icon ' + (assigned ? 'si-green' : 'si-gray') + '">' +
            '<i class="fas fa-book"></i>' +
          '</div>' +
          '<div class="sac-info">' +
            '<div class="sac-name">' + esc(s.subject_name) + '</div>' +
            (s.subject_code ? '<div class="sac-code">' + esc(s.subject_code) + '</div>' : '') +
            (showGroupTag
              ? '<div class="sac-group-tag ' + gClass + '">' +
                  '<i class="fas ' + (gname ? 'fa-tag' : 'fa-users') + '"></i>' +
                  esc(gLabel) +
                '</div>'
              : '') +
          '</div>' +
        '</div>' +
        '<div class="sac-body">' +
          '<div class="sac-label">' +
            'Assigned Teacher' +
            (assigned
              ? ' <span class="badge badge-green" style="font-size:9.5px"><i class="fas fa-check"></i> Set</span>'
              : ' <span class="badge badge-gray" style="font-size:9.5px">None</span>') +
          '</div>' +
          // Current assignment pill (if any)
          (assigned
            ? '<div class="current-assign-pill" id="capill-' + sid + '">' +
                '<img class="cap-avatar" src="' + teacherPhotoUrl(assigned) + '" alt="" ' +
                     'onerror="this.src=avatarFor(\'' + (assigned.gender||'') + '\')">' +
                '<div style="flex:1;min-width:0">' +
                  '<div class="cap-name">' + esc(assigned.teacher_name) + '</div>' +
                  (assigned.designation ? '<div class="cap-desig">' + esc(assigned.designation) + '</div>' : '') +
                '</div>' +
                '<button class="cap-remove" title="Remove assignment" ' +
                  'onclick=\'removeAssignment(' + sid + ')\'><i class="fas fa-xmark"></i></button>' +
              '</div>'
            : ''
          ) +
          // Teacher dropdown
          '<select class="teacher-select ' + (assigned ? 'has-teacher' : '') + '" ' +
                  'id="ts-' + sid + '" ' +
                  'data-sid="' + sid + '" ' +
                  'onchange="onTeacherChange(' + sid + ',this)">' +
            '<option value="">— Select Teacher —</option>' +
            allTeachers.map(t =>
              '<option value="' + esc(t.sys_uid) + '"' +
              (assigned && t.sys_uid === assigned.teacher_uid ? ' selected' : '') + '>' +
              esc(t.full_name) + (t.designation ? ' (' + esc(t.designation) + ')' : '') +
              '</option>'
            ).join('') +
          '</select>' +
        '</div>' +
      '</div>';
  });
  html += '</div>'; // /subjects-assign-grid

  // Save bar
  html +=
    '<div class="save-bar" id="saveBar">' +
      '<div class="save-bar-inner">' +
        '<span class="save-note">' +
          '<i class="fas fa-circle-info"></i> Changes are saved only when you click Save' +
        '</span>' +
        '<div style="display:flex;align-items:center;gap:14px;margin-left:auto;flex-wrap:wrap">' +
          '<div id="unsavedNote" class="save-note" style="display:none">' +
            '<span class="unsaved-dot"></span>' +
            'You have unsaved changes' +
          '</div>' +
          '<button class="btn btn-outline" onclick="loadAssignments()">' +
            '<i class="fas fa-rotate-right"></i> Reset' +
          '</button>' +
          '<button class="btn btn-primary btn-lg" onclick="saveAll()" id="saveAllBtn">' +
            '<i class="fas fa-check"></i> Save All Assignments' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  document.getElementById('assignContent').innerHTML = html;
}

// ── Teacher dropdown changed ─────────────────────────────────────
function onTeacherChange(sid, sel) {
  const val     = sel.value;
  const card    = document.getElementById('sac-' + sid);
  const capill  = document.getElementById('capill-' + sid);

  // Track pending change
  pendingChanges[sid] = val;
  hasUnsaved = true;
  document.getElementById('unsavedNote').style.display = '';

  // Update card visual
  if (val) {
    sel.classList.add('has-teacher');
    card.classList.replace('unassigned', 'assigned');
    // Update the "Set" badge
    updateCardBadge(sid, true);
  } else {
    sel.classList.remove('has-teacher');
    card.classList.replace('assigned', 'unassigned');
    updateCardBadge(sid, false);
  }

  // Update progress
  updateProgress();
}

function updateCardBadge(sid, isAssigned) {
  const card = document.getElementById('sac-' + sid);
  if (!card) return;
  const labelEl = card.querySelector('.sac-label');
  if (!labelEl) return;
  const txt = labelEl.childNodes[0];
  if (txt) txt.textContent = 'Assigned Teacher ';
  const badge = labelEl.querySelector('.badge');
  if (badge) {
    badge.className = 'badge ' + (isAssigned ? 'badge-green' : 'badge-gray');
    badge.style.fontSize = '9.5px';
    badge.innerHTML = isAssigned
      ? '<i class="fas fa-check"></i> Set'
      : 'None';
  }
}

function updateProgress() {
  // Count current assignments including pending
  const merged = { ...currentAssignments };
  Object.entries(pendingChanges).forEach(([sid, uid]) => {
    if (uid) merged[sid] = { teacher_uid: uid };
    else delete merged[sid];
  });

  const assigned   = Object.values(merged).filter(v => v.teacher_uid).length;
  const total      = currentSubjects.length;
  const unassigned = total - assigned;
  const pct        = total > 0 ? Math.round(assigned / total * 100) : 0;

  const pa = document.getElementById('progAssigned');
  const pu = document.getElementById('progUnassigned');
  const pb = document.getElementById('progBar');
  const pp = document.getElementById('progPct');
  if (pa) pa.textContent = assigned;
  if (pu) pu.textContent = unassigned;
  if (pb) pb.style.width = pct + '%';
  if (pp) pp.textContent = pct + '% complete';
}

// ── Remove single assignment ─────────────────────────────────────
async function removeAssignment(sid) {
  window.openModal({
    icon: 'fa-user-xmark', iconClass: 'icon-warning',
    title: 'Remove Assignment?',
    body: 'The teacher will be unassigned from this subject.<br>You can reassign anytime.',
    confirmLabel: 'Yes, Remove', confirmClass: 'btn-danger',
    onConfirm: async function() {
      const res = await ajax({
        action:     'remove_assignment',
        session_id: currentContext.sessionId,
        class_id:   currentContext.classId,
        subject_id: sid,
      });
      if (!res.ok) { showToast('danger','Error', res.msg); return; }

      // Update state
      delete currentAssignments[sid];
      delete pendingChanges[sid];

      // Update UI
      const card   = document.getElementById('sac-' + sid);
      const sel    = document.getElementById('ts-' + sid);
      const capill = document.getElementById('capill-' + sid);
      if (card)   { card.classList.replace('assigned','unassigned'); }
      if (sel)    { sel.value = ''; sel.classList.remove('has-teacher'); }
      if (capill) { capill.remove(); }
      updateCardBadge(sid, false);
      updateProgress();

      showToast('success','Removed', res.msg);
    }
  });
}

// ── Save all ─────────────────────────────────────────────────────
async function saveAll() {
  if (!currentContext.sessionId || !currentContext.classId) {
    showToast('warning','Required','Please load a class first.');
    return;
  }

  // Collect ALL current values from dropdowns
  const allValues = {};
  currentSubjects.forEach(s => {
    const sel = document.getElementById('ts-' + s.subject_id);
    if (sel) allValues[s.subject_id] = sel.value || '';
  });

  const btn = document.getElementById('saveAllBtn');
  const hBtn = document.getElementById('headerSaveBtn');
  if (btn) { btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…'; btn.disabled = true; }
  if (hBtn) { hBtn.disabled = true; }

  const res = await ajax({
    action:      'save_assignments',
    session_id:  currentContext.sessionId,
    class_id:    currentContext.classId,
    group_id:    currentContext.groupId || '',
    assignments: JSON.stringify(allValues),
  });

  if (btn)  { btn.innerHTML = '<i class="fas fa-check"></i> Save All Assignments'; btn.disabled = false; }
  if (hBtn) { hBtn.disabled = false; }

  if (!res.ok) { showToast('danger','Error', res.msg); return; }

  // Update state — reload assignments from server
  hasUnsaved     = false;
  pendingChanges = {};
  const unsavedNote = document.getElementById('unsavedNote');
  if (unsavedNote) unsavedNote.style.display = 'none';

  showToast('success','Saved!', res.msg);

  // Reload to reflect saved state
  await loadAssignments();
}

// ── Confirm leave with unsaved changes ───────────────────────────
function confirmLeave() {
  return new Promise(resolve => {
    window.openModal({
      icon: 'fa-triangle-exclamation', iconClass: 'icon-warning',
      title: 'Unsaved Changes',
      body: 'You have unsaved assignment changes. Loading a new class will discard them.',
      confirmLabel: 'Discard & Continue', confirmClass: 'btn-danger',
      cancelLabel: 'Stay & Save',
      onConfirm: () => resolve(true),
      onCancel:  () => resolve(false),
    });
  });
}

// ── Summary tab ──────────────────────────────────────────────────
async function loadSummary() {
  const sessionId = document.getElementById('sumSession').value;
  if (!sessionId) return;

  document.getElementById('summaryContent').innerHTML =
    '<div class="assign-placeholder" style="padding:40px"><i class="fas fa-spinner spin"></i>' +
    '<h3 style="margin-top:12px;font-weight:500">Loading…</h3></div>';

  const res = await ajax({ action: 'fetch_summary', session_id: sessionId });
  if (!res.ok) { showToast('danger','Error',res.msg); return; }

  const rows = res.summary || [];
  const badge = document.getElementById('summaryBadge');
  if (badge) badge.textContent = rows.length;

  if (rows.length === 0) {
    document.getElementById('summaryContent').innerHTML =
      '<div class="assign-placeholder">' +
        '<i class="fas fa-circle-info"></i>' +
        '<h3>No assignments yet</h3>' +
        '<p>Switch to the <strong>Assign</strong> tab to start assigning teachers to subjects.</p>' +
      '</div>';
    return;
  }

  // Group by class
  const byClass = {};
  rows.forEach(r => {
    const key = r.class_num;
    if (!byClass[key]) byClass[key] = { label: r.class_label, num: r.class_num, rows: [] };
    byClass[key].rows.push(r);
  });

  let html = '';
  Object.values(byClass).sort((a,b) => a.num-b.num).forEach(cls => {
    html +=
      '<div class="summary-class-block">' +
        '<div class="summary-class-hd">' +
          '<div class="summary-class-badge">' + EMS.classMark(cls.num, cls.label) + '</div>' +
          esc(cls.label) +
          '<span class="badge badge-blue" style="margin-left:auto">' + cls.rows.length + ' subject' + (cls.rows.length!==1?'s':'') + '</span>' +
        '</div>';

    cls.rows.forEach(r => {
      html +=
        '<div class="summary-row">' +
          '<div class="sr-subject">' +
            esc(r.subject_name) +
            (r.subject_code ? ' <span class="sr-code">' + esc(r.subject_code) + '</span>' : '') +
          '</div>' +
          (r.group_name
            ? '<span class="badge badge-gray" style="font-size:10.5px">' + esc(r.group_name) + '</span>'
            : '') +
          '<div class="sr-teacher">' +
            '<i class="fas fa-chalkboard-teacher" style="font-size:11px;color:var(--text-light)"></i>' +
            '<div>' +
              '<strong>' + esc(r.teacher_name) + '</strong>' +
              (r.designation ? ' <span style="font-size:11.5px;color:var(--text-muted)">· ' + esc(r.designation) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</div>';
    });

    html += '</div>';
  });

  document.getElementById('summaryContent').innerHTML = html;
}

// ── Init ─────────────────────────────────────────────────────────
// Auto-load if current session is pre-selected and a class is already chosen
(function init() {
  // Load summary badge on init
  const sumSess = document.getElementById('sumSession').value;
  if (sumSess) {
    ajax({ action:'fetch_summary', session_id:sumSess }).then(res => {
      if (res.ok) {
        const badge = document.getElementById('summaryBadge');
        if (badge) badge.textContent = (res.summary||[]).length;
      }
    });
  }
})();

// Warn on page leave with unsaved changes
window.addEventListener('beforeunload', function(e) {
  if (hasUnsaved) {
    e.preventDefault();
    e.returnValue = '';
  }
});
