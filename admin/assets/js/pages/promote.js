/* EMS admin - promote page */
/* ═══════════════════════════════════════════════════════════════
   CLASS PROMOTION WIZARD
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL  = EMS.base + '/admin/ajax/promote';
const BASE_JS   = EMS.base;
const AVT_M     = EMS.base + '/assets/images/student-avatar-m.jpg';
const AVT_F     = EMS.base + '/assets/images/student-avatar-f.jpg';
const GROUPS    = EMS.page.groups;

let previewData = null; // full server response
let needsGroup  = false; // true when promoting class 8→9

// ── CSRF ────────────────────────────────────────────────────────
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k,v); });
  const res  = await fetch(AJAX_URL, { method:'POST', body:fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── Wizard step indicator ────────────────────────────────────────
function setStep(n) {
  [1,2,3].forEach(i => {
    const el = document.getElementById('ws' + i);
    el.className = 'wz-step' + (i < n ? ' done' : (i === n ? ' active' : ''));
  });
}

// ── Selector change → enable/disable load button ─────────────────
function onSelectorChange() {
  const fs = document.getElementById('fromSession').value;
  const fc = document.getElementById('fromClass').value;
  const ts = document.getElementById('toSession').value;
  document.getElementById('loadPreviewBtn').disabled = !(fs && fc && ts);
}

let touched = false; // something was changed by hand on this page

function onFromSession() {
  // The new session is the first one after the old session
  const year = parseInt(document.getElementById('fromSession').selectedOptions[0]?.dataset.year || '0');
  const to   = document.getElementById('toSession');
  const next = [...to.options].filter(o => parseInt(o.dataset.year || '0') > year).sort((a, b) => a.dataset.year - b.dataset.year)[0];
  to.value = year && next ? next.value : '';
  onSelectorChange();
}

function pickClass(id) {
  document.getElementById('fromClass').value = id;
  document.getElementById('fromSession').value = [...document.getElementById('fromSession').options].find(o => o.defaultSelected)?.value || '';
  onFromSession();
  loadPreview();
}

// ── LOAD PREVIEW ─────────────────────────────────────────────────
async function loadPreview() {
  if (document.getElementById('loadPreviewBtn').disabled) return;
  const fromSessionId = document.getElementById('fromSession').value;
  const classId       = document.getElementById('fromClass').value;
  const toSessionId   = document.getElementById('toSession').value;

  const btn = document.getElementById('loadPreviewBtn');
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Loading…';
  btn.disabled  = true;

  const res = await ajax({
    action:          'fetch_preview',
    from_session_id: fromSessionId,
    class_id:        classId,
    to_session_id:   toSessionId,
  });

  btn.innerHTML = '<i class="fas fa-eye"></i> Show Students';
  btn.disabled  = false;

  if (!res.ok) { showToast('danger', 'Error', res.msg); return; }
  if (res.total === 0) {
    showToast('warning', 'No Students', 'This class has no students left to upgrade in this session.');
    return;
  }

  previewData = res;
  touched = false;
  document.getElementById('prmSearch').value = '';
  document.getElementById('prmShow').value = '';
  needsGroup  = !res.finishing && parseInt(res.next_class.class_num) >= EMS.groupFrom;

  // Switch to step 2
  document.getElementById('step1Panel').style.display  = 'none';
  document.getElementById('step2Panel').style.display  = '';
  setStep(2);

  // Title
  const fromSessLabel = document.getElementById('fromSession').options[document.getElementById('fromSession').selectedIndex].text.replace(' (Current)','');
  const classLabel    = document.getElementById('fromClass').options[document.getElementById('fromClass').selectedIndex].text;
  const toSessLabel   = document.getElementById('toSession').options[document.getElementById('toSession').selectedIndex].text.replace(' (Current)','');
  document.getElementById('step2Title').textContent =
    classLabel + '  ·  ' + fromSessLabel + '  →  ' + (res.finishing ? 'Finished school' : res.next_class.label + '  ·  ' + toSessLabel);

  const stay = res.students.filter(s => s.suggested === 'stayed' || s.suggested === 'locked'), locked = stay.filter(s => s.suggested === 'locked').length;
  document.getElementById('stayNote').style.display = stay.length ? '' : 'none';
  document.getElementById('stayNoteText').innerHTML = !stay.length ? '' :
    '<strong>' + stay.length + (stay.length === 1 ? ' student' : ' students') + '</strong> stayed in ' + esc(res.from_class.label) + ' for ' + esc(res.to_session.label) + '. ' +
    (locked < stay.length ? 'To upgrade one now, press <strong>' + (res.finishing ? 'Finished' : 'Next class') + '</strong> on the student and save. ' : '') +
    (locked ? '<strong>' + locked + '</strong> can not go up any more, because the new session already has attendance, marks or fees for them.' : '');

  renderStats(res);
  renderCards(res.students);
  fillKnownSubjects(res.students);
  updateConfirmSummary();
  filterCards();
  window.scrollTo({ top: 0 });
}

// ── Stats strip ──────────────────────────────────────────────────
function renderStats(res) {
  const s = document.getElementById('prmStats');
  s.innerHTML =
    statCard(res.total,           'Total Students',    'var(--primary)', 'fa-users') +
    statCard(res.suggest_passed,  'Passed Last Exam','var(--green)',   'fa-circle-check') +
    statCard(res.suggest_failed,  'Failed Last Exam','var(--red)',     'fa-circle-xmark') +
    statCard(res.suggest_promote, 'No Result',      'var(--amber)',   'fa-circle-question') +
    statCard(res.already_done,    'Already Done',  'var(--text-muted)','fa-check-double');
}

function statCard(val, lbl, color, icon) {
  return '<div class="prm-stat">' +
    '<div style="font-size:18px;color:' + color + ';margin-bottom:4px"><i class="fas ' + icon + '"></i></div>' +
    '<div class="prm-stat-val" style="color:' + color + '">' + val + '</div>' +
    '<div class="prm-stat-lbl">' + lbl + '</div>' +
    '</div>';
}

// ── Group and subject boxes of one student ───────────────────────
function choiceRows(eid, groupId, visible) {
  const subject = (id, icon, label, change) =>
    '<label><i class="fas ' + icon + '"></i> ' + label + ' <span style="color:var(--red)">*</span></label>' +
    '<select class="prm-subject-sel" id="' + id + '-' + eid + '" aria-label="' + label + '" onchange="' + change + '"><option value="">— Select —</option></select>';
  const arg = "'" + eid + "'", changed = 'onCardSubjectChange(' + arg + ')';
  return '<div class="prm-group-row' + (visible ? ' visible' : '') + '" id="pg-' + eid + '">' +
      '<label><i class="fas fa-object-group"></i> Select Group for Next Year <span style="color:var(--red)">*</span></label>' +
      '<select class="prm-group-sel" id="gs-' + eid + '" aria-label="Group" onchange="onCardGroupChange(' + arg + ')">' +
        '<option value="">— Select Group —</option>' +
        GROUPS.map(g => '<option value="' + g.group_id + '"' + (groupId == g.group_id ? ' selected' : '') + '>' + esc(g.group_name) + '</option>').join('') +
      '</select>' +
    '</div>' +
    '<div class="prm-subject-row" id="ps-' + eid + '">' +
      '<div class="prm-subject-field">' + subject('ms', 'fa-book', 'Main Subject', changed) + '</div>' +
      '<div class="prm-subject-field">' + subject('fs', 'fa-book-open', '4th Subject', changed) + '</div>' +
      '<div class="prm-subject-field" id="es-wrap-' + eid + '" style="display:none">' + subject('es', 'fa-ban', 'Subject Not Taken', "this.classList.remove('missing')") + '</div>' +
    '</div>';
}

// ── Render cards ─────────────────────────────────────────────────
function renderCards(students) {
  const grid = document.getElementById('prmGrid');
  let html   = '';

  students.forEach(s => {
    const eid      = s.enrollment_id;
    const dec      = s.suggested; // initial decision
    const isDone   = dec === 'already_done' || dec === 'locked';
    const stays    = dec === 'stayed' || dec === 'locked'; // saved as "Stays" before
    const photo    = s.photo_path ? BASE_JS + '/' + s.photo_path : (s.gender === 'female' ? AVT_F : AVT_M);
    const gpa      = s.gpa !== null ? parseFloat(s.gpa).toFixed(2) : null;
    const attPct   = s.att_pct   ? parseFloat(s.att_pct).toFixed(1) + '%' : null;
    const examCnt  = s.last_exam ? 1 : 0;
    const allPassed= s.passed;

    // Decision: passed/promoted both mean "promote" — we use 'passed' for exam-passed,
    // 'promoted' for admin-forced (no exam data / override)
    const initDec = isDone ? 'already_done'
                  : dec === 'passed'   ? 'passed'
                  : dec === 'promote'  ? 'promoted'
                  : 'failed';

    html +=
      '<div class="prm-card dec-' + initDec + '" id="pc-' + eid + '" ' +
           'data-eid="' + eid + '" data-decision="' + initDec + '" ' +
           'data-find="' + esc(s.full_name + ' ' + s.student_id + ' roll ' + (s.roll_number || '')).toLowerCase() + '" data-noresult="' + (examCnt ? '' : '1') + '"' + (dec === 'locked' ? ' data-locked="1"' : '') + '>' +

        (stays ? '<div class="already-badge">Stayed</div>' : isDone ? '<div class="already-badge">Already Done</div>' : '') +

        '<div class="prm-card-top">' +
          '<img class="prm-photo" src="' + photo + '" alt="" ' +
               'onerror="this.src=\'' + (s.gender==='female'?AVT_F:AVT_M) + '\'">' +
          '<div style="flex:1;min-width:0">' +
            '<div class="prm-stu-name">' + esc(s.full_name) + '</div>' +
            '<div class="prm-stu-id">' + (s.roll_number ? 'Roll ' + s.roll_number + ' · ' : '') + esc(s.student_id) + '</div>' +
            (s.group_name ? '<div class="prm-stu-meta"><i class="fas fa-tag" style="font-size:10px"></i> ' + esc(s.group_name) + '</div>' : '') +
          '</div>' +
        '</div>' +

        // Exam & attendance chips
        '<div class="prm-info-strip">' +
          (examCnt > 0
            ? '<span class="prm-chip ' + (allPassed ? 'chip-pass' : 'chip-fail') + '">' +
                '<i class="fas ' + (allPassed?'fa-circle-check':'fa-circle-xmark') + '"></i>' +
                (allPassed ? 'Passed ' : 'Failed ') + esc(s.last_exam) +
                (gpa ? ' · GPA ' + gpa : '') +
              '</span>'
            : '<span class="prm-chip chip-noexam"><i class="fas fa-circle-question"></i>No result yet</span>'
          ) +
          (attPct ? '<span class="prm-chip chip-att"><i class="fas fa-calendar-check"></i>' + attPct + ' att.</span>' : '') +
        '</div>' +

        // Group and subjects for the new class, when it has groups
        (!isDone && needsGroup ? choiceRows(eid, s.group_id, initDec !== 'failed' && initDec !== 'left') : '') +

        // Decision buttons
        (!isDone
          ? '<div class="prm-dec-bar' + (stays ? ' two' : '') + '">' +
              '<button class="prm-dec-btn' + (initDec==='passed'||initDec==='promoted'?' active-promote':'') + '" ' +
                'onclick="touched=true;setDecision(' + eid + ',\'passed\')">' +
                '<i class="fas fa-circle-check"></i> ' + (previewData.finishing ? 'Finished' : 'Next class') +
              '</button>' +
              '<button class="prm-dec-btn' + (initDec==='failed'?' active-failed':'') + '" ' +
                'onclick="touched=true;setDecision(' + eid + ',\'failed\')">' +
                '<i class="fas fa-circle-xmark"></i> Stays' +
              '</button>' +
              (stays ? '' : '<button class="prm-dec-btn' + (initDec==='left'?' active-left':'') + '" ' +
                'onclick="touched=true;setDecision(' + eid + ',\'left\')">' +
                '<i class="fas fa-door-open"></i> Left' +
              '</button>') +
            '</div>'
          : dec === 'locked'
          ? '<div class="prm-locked"><i class="fas fa-lock"></i> Can not go up: already has <strong>' + esc(s.activity) + '</strong> in ' + esc(s.already_in) + ', ' + esc(previewData.to_session.label) + '</div>'
          : '<div style="padding:10px 14px;font-size:12.5px;color:var(--text-muted);text-align:center">' +
              '<i class="fas fa-check-circle" style="color:var(--green)"></i> Already in ' + esc(s.already_in) + ' for ' + esc(previewData.to_session.label) +
            '</div>'
        ) +

      '</div>'; // /prm-card
  });

  grid.innerHTML = html;
  updateConfirmSummary();
}

// ── Set individual decision ───────────────────────────────────────
function setDecision(eid, decision) {
  const card = document.getElementById('pc-' + eid);
  if (!card) return;

  // Update card classes
  card.className = 'prm-card dec-' + (decision === 'passed' || decision === 'promoted' ? decision : decision);
  card.dataset.decision = decision;

  // Update button highlights
  card.querySelectorAll('.prm-dec-btn').forEach(btn => {
    btn.className = 'prm-dec-btn';
  });
  const [index, cls] = { passed:[0,'active-promote'], promoted:[0,'active-promote'], failed:[1,'active-failed'], left:[2,'active-left'] }[decision];
  card.querySelectorAll('.prm-dec-btn')[index]?.classList.add(cls);

  // Show/hide group selector
  const groupRow = document.getElementById('pg-' + eid);
  if (groupRow) {
    if (decision === 'passed' || decision === 'promoted') {
      groupRow.classList.add('visible');
    } else {
      groupRow.classList.remove('visible');
    }
  }

  // Show/hide subject row (only ever visible if a group is ALSO already picked for this card)
  const subjectRow = document.getElementById('ps-' + eid);
  if (subjectRow) {
    if (decision === 'passed' || decision === 'promoted') {
      const groupSel = document.getElementById('gs-' + eid);
      if (groupSel && groupSel.value && !subjectRow.dataset.none) subjectRow.classList.add('visible');
    } else {
      subjectRow.classList.remove('visible');
    }
  }

  updateConfirmSummary();
}

// ── Set all decisions ────────────────────────────────────────────
// Only the students shown now: with a search or a filter, the others stay as they are.
function setAll(decision) {
  if (!previewData) return;
  touched = true;
  previewData.students.forEach(s => {
    const card = document.getElementById('pc-' + s.enrollment_id);
    if (s.suggested === 'already_done' || s.suggested === 'locked' || (s.suggested === 'stayed' && decision === 'left')) return;
    if (card && card.style.display !== 'none') setDecision(s.enrollment_id, decision);
  });
}

// ── Subject choices per card (Main/4th/Eliminate) ─────────────────
// Cache of own-group + other-groups choice subjects, keyed by class and group, so switching
// the group dropdown on the same card doesn't always require a fresh AJAX round-trip.
const _cardChoiceCache = {}; // 'class_id-group_id' => { ownGroup: [...], otherGroups: [...] }

/* Between two classes with groups (Class 9 to 10): group and subjects stay the same, so they are filled in already. */
async function fillKnownSubjects(students) {
  if (!needsGroup) return;
  for (const s of students) if (!['already_done', 'locked'].includes(s.suggested) && s.group_id) await onCardGroupChange(s.enrollment_id, s.choices);
}

async function onCardGroupChange(eid, known) {
  const groupSel  = document.getElementById('gs-' + eid);
  const subjRow   = document.getElementById('ps-' + eid);
  const mainSel   = document.getElementById('ms-' + eid);
  const fourthSel = document.getElementById('fs-' + eid);
  const esWrap    = document.getElementById('es-wrap-' + eid);
  if (!groupSel || !subjRow) return;

  groupSel.classList.remove('missing');
  const groupId = groupSel.value;
  const classId = previewData?.next_class?.class_id;

  [mainSel, fourthSel, document.getElementById('es-' + eid)].forEach(sel => sel.classList.remove('missing'));
  if (!groupId) {
    subjRow.classList.remove('visible');
    mainSel.innerHTML = fourthSel.innerHTML = '<option value="">— Select —</option>';
    updateConfirmSummary();
    return;
  }

  subjRow.classList.add('visible');
  mainSel.innerHTML   = '<option value="">Loading…</option>';
  fourthSel.innerHTML = '<option value="">Loading…</option>';
  esWrap.style.display = 'none';

  try {
    let data = _cardChoiceCache[classId + '-' + groupId];
    if (!data) {
      const res = await ajax({ action: 'get_choice_subjects', class_id: classId, group_id: groupId });
      if (groupSel.value !== groupId) return; // another group was chosen meanwhile
      if (!res.ok) {
        mainSel.innerHTML   = '<option value="">— No choice subjects found —</option>';
        fourthSel.innerHTML = '<option value="">— No choice subjects found —</option>';
        return;
      }
      data = { ownGroup: res.own_group || [], otherGroups: res.other_groups || [] };
      _cardChoiceCache[classId + '-' + groupId] = data;
    }
    // This group has no choice subjects, so there is nothing to ask.
    subjRow.dataset.none = data.ownGroup.length ? '' : '1';
    // Nothing is chosen for the admin. Only Class 9 to 10 is filled in, with the student's own subjects.
    renderCardSubjectOptions(eid, data, known?.main || '', known?.fourth || '', known?.elim || '');
    if (!['passed', 'promoted'].includes(document.getElementById('pc-' + eid).dataset.decision) || subjRow.dataset.none) subjRow.classList.remove('visible');
  } catch (e) {
    mainSel.innerHTML   = '<option value="">— Failed to load —</option>';
    fourthSel.innerHTML = '<option value="">— Failed to load —</option>';
  }
  updateConfirmSummary();
}

function onCardSubjectChange(eid) {
  const groupId = document.getElementById('gs-' + eid)?.value || '';
  const data    = _cardChoiceCache[previewData?.next_class?.class_id + '-' + groupId];
  if (data) {
    // Main picked = the 4th subject: the two swap. Without a main subject before, the 4th becomes empty.
    const mainSel = document.getElementById('ms-' + eid), main = mainSel.value;
    let fourth = document.getElementById('fs-' + eid).value;
    if (main && main === fourth) fourth = mainSel.dataset.was || '';
    ['ms-', 'fs-', 'es-'].forEach(id => { const sel = document.getElementById(id + eid); if (sel.value) sel.classList.remove('missing'); });
    renderCardSubjectOptions(eid, data, main, fourth);
  }
  updateConfirmSummary();
}

// Rebuilds a single card's Main/4th/Eliminate <option> lists, enforcing mutual
// exclusion exactly like the admission page's renderSubjectOptions().
function renderCardSubjectOptions(eid, data, overrideMainVal, overrideFourthVal, overrideElimVal) {
  const mainSel   = document.getElementById('ms-' + eid);
  const fourthSel = document.getElementById('fs-' + eid);
  const elimSel   = document.getElementById('es-' + eid);
  const esWrap    = document.getElementById('es-wrap-' + eid);
  if (!mainSel || !fourthSel || !elimSel) return;

  const mainVal   = overrideMainVal   !== undefined ? overrideMainVal   : mainSel.value;
  const fourthVal = overrideFourthVal !== undefined ? overrideFourthVal : fourthSel.value;
  const elimVal   = overrideElimVal   !== undefined ? overrideElimVal   : elimSel.value;

  mainSel.dataset.was = mainVal;

  const ownGroup    = data.ownGroup    || [];
  const otherGroups = data.otherGroups || [];

  mainSel.innerHTML = '<option value="">— Select —</option>' +
    ownGroup
      .map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(mainVal) ? ' selected' : '') + '>' +
        esc(s.subject_name) + '</option>').join('');

  let fourthOpts = '<option value="">— Select —</option>';
  if (ownGroup.length) {
    fourthOpts += '<optgroup label="Own Group">' +
      ownGroup
        .filter(s => String(s.subject_id) !== String(mainVal))
        .map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(fourthVal) ? ' selected' : '') + '>' +
          esc(s.subject_name) + '</option>').join('') +
      '</optgroup>';
  }
  if (otherGroups.length) {
    const byGroup = {};
    otherGroups.forEach(s => { (byGroup[s.group_name] = byGroup[s.group_name] || []).push(s); });
    Object.keys(byGroup).forEach(gName => {
      fourthOpts += '<optgroup label="' + esc(gName) + '">' +
        byGroup[gName].map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(fourthVal) ? ' selected' : '') + '>' +
          esc(s.subject_name) + '</option>').join('') +
        '</optgroup>';
    });
  }
  fourthSel.innerHTML = fourthOpts;

  const fourthIsOwnGroup = fourthVal && ownGroup.some(s => String(s.subject_id) === String(fourthVal));
  const fourthIsOutside  = fourthVal && !fourthIsOwnGroup;

  if (fourthIsOutside) {
    esWrap.style.display = '';
    elimSel.innerHTML = '<option value="">— Select —</option>' +
      ownGroup
        .filter(s => String(s.subject_id) !== String(mainVal))
        .map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(elimVal) ? ' selected' : '') + '>' +
          esc(s.subject_name) + '</option>').join('');
  } else {
    esWrap.style.display = 'none';
    elimSel.value = '';
  }
}

// ── Update confirm summary bar ────────────────────────────────────
function updateConfirmSummary() {
  if (!previewData) return;
  let promote = 0, failed = 0, left = 0, done = 0;

  previewData.students.forEach(s => {
    const card = document.getElementById('pc-' + s.enrollment_id);
    if (!card) return;
    const dec = card.dataset.decision;
    if (s.suggested === 'locked')            failed++;
    else if (dec === 'already_done')         done++;
    else if (dec === 'passed' || dec === 'promoted') promote++;
    else if (dec === 'failed')              failed++;
    else if (dec === 'left')                left++;
  });

  document.getElementById('confirmSummary').innerHTML =
    '<div class="pcs-item" style="color:var(--green)"><i class="fas fa-circle-check"></i>' + promote + (previewData.finishing ? ' finish school' : ' go to ' + esc(previewData.next_class.label)) + '</div>' +
    '<div class="pcs-item" style="color:var(--red)"><i class="fas fa-circle-xmark"></i>' + failed + ' stay in ' + esc(previewData.from_class.label) + '</div>' +
    '<div class="pcs-item" style="color:var(--text-muted)"><i class="fas fa-door-open"></i>' + left + ' left the school</div>' +
    (done > 0 ? '<div class="pcs-item" style="color:var(--text-light)"><i class="fas fa-check-double"></i>' + done + ' already done</div>' : '');
}

// ── Filter cards ─────────────────────────────────────────────────
function isMissing(card) {
  const up = ['passed', 'promoted'].includes(card.dataset.decision);
  if (!up || !needsGroup) return false;
  const eid = card.dataset.eid, val = (id) => document.getElementById(id + '-' + eid)?.value;
  if (!val('gs')) return true;
  if (document.getElementById('ps-' + eid)?.dataset.none) return false;
  return !val('ms') || !val('fs') || (document.getElementById('es-wrap-' + eid).style.display !== 'none' && !val('es'));
}

function filterCards() {
  const q = document.getElementById('prmSearch').value.toLowerCase().trim();
  const show = document.getElementById('prmShow').value;
  let shown = 0;
  document.querySelectorAll('#prmGrid .prm-card').forEach(card => {
    const d = card.dataset.decision;
    const fits = !show || (show === 'up' ? d === 'passed' || d === 'promoted' : show === 'noresult' ? !!card.dataset.noresult : show === 'todo' ? isMissing(card) : show === 'failed' ? d === 'failed' || !!card.dataset.locked : d === show);
    const see = fits && (!q || card.dataset.find.includes(q));
    card.style.display = see ? '' : 'none';
    if (see) shown++;
  });
  document.getElementById('prmNone').style.display = shown ? 'none' : '';
  document.getElementById('bulkLabel').textContent = q || show ? `Set the ${shown} shown to:` : 'Set all to:';
}

/* Shows the first student who still needs something */
function showMissing() {
  document.getElementById('prmSearch').value = '';
  document.getElementById('prmShow').value = '';
  filterCards();
  document.querySelector('#prmGrid .missing')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ── CONFIRM PROMOTION ─────────────────────────────────────────────
function confirmPromotion() {
  if (!previewData) return;

  // Validate: promoted students need group if class 8→9
  if (needsGroup) {
    let missingGroup = false;
    previewData.students.forEach(s => {
      const card = document.getElementById('pc-' + s.enrollment_id);
      if (!card) return;
      const dec = card.dataset.decision;
      if (dec !== 'passed' && dec !== 'promoted') return;
      const gsel = document.getElementById('gs-' + s.enrollment_id);
      if (gsel && !gsel.value) {
        gsel.classList.add('missing');
        missingGroup = true;
      }
    });
    if (missingGroup) {
      showToast('warning', 'Group Required',
        'Please select a group for every student who goes up.');
      showMissing();
      return;
    }

    // Validate: Main + 4th Subject required for every promoted card (and Eliminated, when applicable)
    let missingSubject = false;
    previewData.students.forEach(s => {
      const eid  = s.enrollment_id;
      const card = document.getElementById('pc-' + eid);
      if (!card) return;
      const dec = card.dataset.decision;
      if (dec !== 'passed' && dec !== 'promoted') return;

      if (document.getElementById('ps-' + eid)?.dataset.none) return;

      const mainSel   = document.getElementById('ms-' + eid);
      const fourthSel = document.getElementById('fs-' + eid);
      const esWrap     = document.getElementById('es-wrap-' + eid);
      const elimSel    = document.getElementById('es-' + eid);

      if (mainSel && !mainSel.value)   { mainSel.classList.add('missing');   missingSubject = true; }
      if (fourthSel && !fourthSel.value) { fourthSel.classList.add('missing'); missingSubject = true; }
      if (esWrap && esWrap.style.display !== 'none' && elimSel && !elimSel.value) {
        elimSel.classList.add('missing'); missingSubject = true;
      }
    });
    if (missingSubject) {
      showToast('warning', 'Subjects Required',
        'Please choose the main subject and 4th subject for every student who goes up.');
      showMissing();
      return;
    }
  }

  // Count
  let promoteCount = 0, failedCount = 0, leftCount = 0, changes = 0;
  previewData.students.forEach(s => {
    const card = document.getElementById('pc-' + s.enrollment_id);
    if (!card) return;
    const dec = card.dataset.decision;
    if (dec !== 'already_done' && !(s.suggested === 'stayed' && dec === 'failed')) changes++;
    if (dec === 'passed' || dec === 'promoted') promoteCount++;
    else if (dec === 'failed' || s.suggested === 'locked') failedCount++;
    else if (dec === 'left')   leftCount++;
  });

  if (!changes) { showToast('info', 'Nothing to save', 'Nothing was changed. Press "' + (previewData.finishing ? 'Finished' : 'Next class') + '" on a student to upgrade the student.'); return; }

  const bodyMsg =
    '<div style="text-align:left;line-height:1.9;font-size:13.5px">' +
    '<div><i class="fas fa-circle-check" style="color:var(--green);width:18px"></i> <strong>' + promoteCount + '</strong> ' + (previewData.finishing ? 'finish school' : 'go to ' + esc(previewData.next_class.label)) + '</div>' +
    (failedCount ? '<div><i class="fas fa-circle-xmark" style="color:var(--red);width:18px"></i> <strong>' + failedCount + '</strong> stay in ' + esc(previewData.from_class.label) + ' next year</div>' : '') +
    (leftCount   ? '<div><i class="fas fa-door-open" style="color:var(--text-muted);width:18px"></i> <strong>' + leftCount + '</strong> left the school</div>' : '') +
    '<br><strong style="color:var(--amber)">Please check it well. It can not be undone with one click.</strong>' +
    '</div>';

  window.openModal({
    icon:         'fa-arrow-trend-up',
    iconClass:    'icon-info',
    title:        'Save Class Upgrade?',
    body:         bodyMsg,
    confirmLabel: 'Yes, Save',
    confirmClass: 'btn-primary',
    cancelLabel:  'Cancel',
    onConfirm:    executePromotion,
  });
}

async function executePromotion() {
  if (!previewData) return;

  // Build decisions array
  const decisions = [];
  previewData.students.forEach(s => {
    const card = document.getElementById('pc-' + s.enrollment_id);
    if (!card) return;
    const dec     = card.dataset.decision;
    if (dec === 'already_done' || (s.suggested === 'stayed' && dec === 'failed')) return; // nothing changed
    const eid     = s.enrollment_id;
    const groupEl = document.getElementById('gs-' + eid);
    const groupId = groupEl ? (groupEl.value || '0') : '0';
    const mainEl  = document.getElementById('ms-' + eid);
    const fourthEl= document.getElementById('fs-' + eid);
    const elimEl  = document.getElementById('es-' + eid);
    decisions.push({
      enrollment_id:          eid,
      decision:               dec,
      group_id:               groupId,
      main_subject_id:        mainEl   ? (mainEl.value   || '0') : '0',
      fourth_subject_id:      fourthEl ? (fourthEl.value || '0') : '0',
      eliminated_subject_id:  elimEl   ? (elimEl.value   || '0') : '0',
    });
  });

  const btn = document.getElementById('confirmBtn');
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Processing…';
  btn.disabled  = true;

  const res = await ajax({
    action:          'save_promotion',
    from_session_id: document.getElementById('fromSession').value,
    class_id:        document.getElementById('fromClass').value,
    to_session_id:   document.getElementById('toSession').value,
    decisions:       JSON.stringify(decisions),
  });

  btn.innerHTML = '<i class="fas fa-check"></i> Save Class Upgrade';
  btn.disabled  = false;

  if (!res.ok) { showToast('danger', 'Not Saved', res.msg, 12000); return; }

  touched = false;
  // Step 3 — Success screen
  document.getElementById('step3Panel').style.display = '';
  document.getElementById('step2Panel').style.display = 'none';
  setStep(3);

  const fromClass  = previewData.from_class.label;
  const nextClass  = previewData.finishing ? 'Finished school' : previewData.next_class.label;
  const toSessLbl  = previewData.to_session.label;

  document.getElementById('step3Panel').innerHTML =
    '<div class="card">' +
      '<div class="prm-result">' +
        '<div class="prm-result-icon"><i class="fas fa-circle-check"></i></div>' +
        '<h2>Saved</h2>' +
        '<p>' + esc(fromClass) + ' → ' + esc(nextClass) + ' for <strong>' + esc(toSessLbl) + '</strong></p>' +
        '<div class="prm-result-stats">' +
          (res.promoted > 0 ? '<div class="prs-item"><div class="prs-val" style="color:var(--green)">' + res.promoted + '</div><div class="prs-lbl">Next Class</div></div>' : '') +
          (res.failed   > 0 ? '<div class="prs-item"><div class="prs-val" style="color:var(--red)">'   + res.failed   + '</div><div class="prs-lbl">Stay</div></div>' : '') +
          (res.left     > 0 ? '<div class="prs-item"><div class="prs-val" style="color:var(--text-muted)">' + res.left + '</div><div class="prs-lbl">Left School</div></div>' : '') +
          (res.skipped  > 0 ? '<div class="prs-item"><div class="prs-val" style="color:var(--text-light)">' + res.skipped + '</div><div class="prs-lbl">Skipped</div></div>' : '') +
        '</div>' +
        '<div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">' +
          '<a href="' + BASE_JS + '/admin/students" class="btn btn-primary btn-lg">' +
            '<i class="fas fa-users"></i> View Students' +
          '</a>' +
          '<button class="btn btn-outline btn-lg" onclick="resetWizard()">' +
            '<i class="fas fa-rotate-left"></i> Next Class to Upgrade' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  showToast('success', 'Done!', res.msg);
}

// ── Back / Reset ─────────────────────────────────────────────────
function goBack(sure) {
  if (touched && sure !== true) {
    window.openModal({
      icon: 'fa-triangle-exclamation', iconClass: 'icon-warning', title: 'Go back without saving?',
      body: '<p>Your choices for this class are not saved yet and will be lost.</p>',
      confirmLabel: 'Yes, go back', confirmClass: 'btn-danger', cancelLabel: 'Keep working', onConfirm: () => goBack(true),
    });
    return;
  }
  touched = false;
  document.getElementById('step1Panel').style.display = '';
  document.getElementById('step2Panel').style.display = 'none';
  setStep(1);
  previewData = null;
}

/* A fresh page, so the list of classes shows what is done now */
function resetWizard() { location.reload(); }

window.addEventListener('beforeunload', e => { if (touched) e.preventDefault(); });

// ── Init ─────────────────────────────────────────────────────────
onSelectorChange();
