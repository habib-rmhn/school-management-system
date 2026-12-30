/* EMS admin - admission page */
/* ═══════════════════════════════════════════════════════════════
   ADMISSION PAGE JS
   ═══════════════════════════════════════════════════════════════ */

// ── Reference data from PHP ──────────────────────────────────────
const AJAX_URL   = EMS.base + '/admin/ajax/students';
const AVT_MALE   = EMS.base + '/assets/images/student-avatar-m.jpg';
const AVT_FEMALE = EMS.base + '/assets/images/student-avatar-f.jpg';

// ── Class change: show/hide group selector ───────────────────────
function onClassChange() {
  const sel = document.getElementById('selClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  const gw  = document.getElementById('groupWrap');
  if (num >= EMS.groupFrom) { gw.style.display = ''; }
  else          { gw.style.display = 'none'; document.getElementById('selGroup').value = ''; }
  // Class changed — subject choices depend on class+group, so reset and re-check.
  onGroupChange();
  updateSummary();
}

// ── Subject choice data (own group + other groups' choice subjects) ──
let _choiceData = { ownGroup: [], otherGroups: [] };

async function onGroupChange() {
  const classSel = document.getElementById('selClass');
  const groupSel = document.getElementById('selGroup');
  const wrap     = document.getElementById('subjectChoiceWrap');
  const mainSel  = document.getElementById('selMainSubject');
  const fourthSel= document.getElementById('selFourthSubject');
  const elimWrap = document.getElementById('elimSubjectWrap');

  const classId = classSel.value;
  const groupId = groupSel.value;

  if (!classId || !groupId) {
    wrap.style.display = 'none';
    elimWrap.style.display = 'none';
    mainSel.innerHTML = '<option value="">— Select —</option>';
    fourthSel.innerHTML = '<option value="">— Select —</option>';
    document.getElementById('selElimSubject').innerHTML = '<option value="">— Select —</option>';
    _choiceData = { ownGroup: [], otherGroups: [] };
    return;
  }

  wrap.style.display = '';
  mainSel.innerHTML   = '<option value="">Loading…</option>';
  fourthSel.innerHTML = '<option value="">Loading…</option>';

  try {
    const fd = new FormData();
    fd.append('action',     'get_choice_subjects');
    fd.append('class_id',   classId);
    fd.append('group_id',   groupId);
    fd.append('csrf_token', document.getElementById('csrfToken').value);

    const resp = await fetch(AJAX_URL, { method: 'POST', body: fd });
    const json = await resp.json();
    if (json.csrf) document.getElementById('csrfToken').value = json.csrf;

    if (!json.ok) {
      mainSel.innerHTML   = '<option value="">— No choice subjects found —</option>';
      fourthSel.innerHTML = '<option value="">— No choice subjects found —</option>';
      _choiceData = { ownGroup: [], otherGroups: [] };
      return;
    }

    _choiceData = { ownGroup: json.own_group || [], otherGroups: json.other_groups || [] };

    // Restore previous selections after a validation-error redisplay (one-time use).
    const prevMain   = wrap.dataset.prevMain   || '';
    const prevFourth = wrap.dataset.prevFourth || '';
    const prevElim   = wrap.dataset.prevElim   || '';
    delete wrap.dataset.prevMain;
    delete wrap.dataset.prevFourth;
    delete wrap.dataset.prevElim;

    // This group has no choice subjects, so there is nothing to ask.
    if (!_choiceData.ownGroup.length) { wrap.style.display = 'none'; mainSel.innerHTML = fourthSel.innerHTML = ''; return; }
    // Nothing is chosen for the admin: the admin must pick the subjects.
    renderSubjectOptions(prevMain, prevFourth, prevElim);
  } catch (e) {
    mainSel.innerHTML   = '<option value="">— Failed to load —</option>';
    fourthSel.innerHTML = '<option value="">— Failed to load —</option>';
  }
}

// Rebuilds Main/4th/Eliminate <option> lists based on _choiceData and current selections,
// so a subject picked in one field can't be picked again in another.
// Optional override*Val params are used once, right after AJAX load, to restore a
// previous selection (validation-error redisplay) since .value can't be set on a
// <select> before its <option>s exist.
function renderSubjectOptions(overrideMainVal, overrideFourthVal, overrideElimVal) {
  const mainSel   = document.getElementById('selMainSubject');
  const fourthSel = document.getElementById('selFourthSubject');
  const elimSel   = document.getElementById('selElimSubject');
  const elimWrap  = document.getElementById('elimSubjectWrap');

  const mainVal   = overrideMainVal   !== undefined ? overrideMainVal   : mainSel.value;
  const fourthVal = overrideFourthVal !== undefined ? overrideFourthVal : fourthSel.value;
  const elimVal   = overrideElimVal   !== undefined ? overrideElimVal   : elimSel.value;

  mainSel.dataset.was = mainVal;

  const ownGroup    = _choiceData.ownGroup;
  const otherGroups = _choiceData.otherGroups;

  // Main Subject: own-group choice subjects only, excluding whatever is picked as 4th.
  mainSel.innerHTML = '<option value="">— Select —</option>' +
    ownGroup
      .map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(mainVal) ? ' selected' : '') + '>' +
        escAdm(s.subject_name) + '</option>').join('');

  // 4th Subject: own-group choice subjects (excluding Main) + every other group's choice subjects.
  let fourthOpts = '<option value="">— Select —</option>';
  if (ownGroup.length) {
    fourthOpts += '<optgroup label="Own Group">' +
      ownGroup
        .filter(s => String(s.subject_id) !== String(mainVal))
        .map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(fourthVal) ? ' selected' : '') + '>' +
          escAdm(s.subject_name) + '</option>').join('') +
      '</optgroup>';
  }
  if (otherGroups.length) {
    // Group the "other groups" subjects by group_name for clearer optgroups.
    const byGroup = {};
    otherGroups.forEach(s => { (byGroup[s.group_name] = byGroup[s.group_name] || []).push(s); });
    Object.keys(byGroup).forEach(gName => {
      fourthOpts += '<optgroup label="' + escAdm(gName) + '">' +
        byGroup[gName].map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(fourthVal) ? ' selected' : '') + '>' +
          escAdm(s.subject_name) + '</option>').join('') +
        '</optgroup>';
    });
  }
  fourthSel.innerHTML = fourthOpts;

  // Determine whether the currently-picked 4th subject is from the own group or not.
  const fourthIsOwnGroup = fourthVal && ownGroup.some(s => String(s.subject_id) === String(fourthVal));
  const fourthIsOutside  = fourthVal && !fourthIsOwnGroup;

  if (fourthIsOutside) {
    elimWrap.style.display = '';
    // Eliminated Subject: own-group choice subjects only, excluding whatever is picked as Main.
    elimSel.innerHTML = '<option value="">— Select —</option>' +
      ownGroup
        .filter(s => String(s.subject_id) !== String(mainVal))
        .map(s => '<option value="' + s.subject_id + '"' + (String(s.subject_id) === String(elimVal) ? ' selected' : '') + '>' +
          escAdm(s.subject_name) + '</option>').join('');
  } else {
    elimWrap.style.display = 'none';
    elimSel.value = '';
  }
}

function onSubjectChoiceChange() {
  // Main picked = the 4th subject: the two swap. Without a main subject before, the 4th becomes empty.
  const mainSel = document.getElementById('selMainSubject'), main = mainSel.value;
  let fourth = document.getElementById('selFourthSubject').value;
  if (main && main === fourth) fourth = mainSel.dataset.was || '';
  renderSubjectOptions(main, fourth);
}

function escAdm(str) {
  const d = document.createElement('div');
  d.textContent = str == null ? '' : String(str);
  return d.innerHTML;
}

// ── Student ID preview via AJAX ──────────────────────────────────
let _idTimer = null;
function updateIdPreview() {
  clearTimeout(_idTimer);
  _idTimer = setTimeout(_doIdPreview, 300);
}

async function _doIdPreview() {
  const sessionSel = document.getElementById('selSession');
  const classSel   = document.getElementById('selClass');
  const numEl      = document.getElementById('idPreviewNum');
  const bdEl       = document.getElementById('idBreakdown');
  const metaEl     = document.getElementById('idPreviewMeta');

  const sessionId   = sessionSel.value;
  const classId     = classSel.value;
  const sessionYear = sessionSel.options[sessionSel.selectedIndex]?.dataset.year;
  const classNum    = parseInt(classSel.options[classSel.selectedIndex]?.dataset.num || '0');

  if (!sessionId || !classId) {
    numEl.textContent = 'Select class & session';
    numEl.className   = 'id-preview-num placeholder';
    bdEl.style.display  = 'none';
    metaEl.innerHTML    = '';
    updateSummary();
    return;
  }

  // Calculate locally (same formula as PHP)
  const sYear    = parseInt(sessionYear || '0');
  const sscBatch = sYear + (10 - classNum) + 1;
  const sscPart  = String(sscBatch % 100).padStart(2, '0');
  const clsPart  = String(classNum > 0 ? classNum : 99 + classNum).padStart(2, '0');

  numEl.textContent = '…';
  numEl.className   = 'id-preview-num';

  // Fetch serial count from server
  try {
    const fd = new FormData();
    fd.append('action',     'count_serial');
    fd.append('class_id',   classId);
    fd.append('session_id', sessionId);
    fd.append('csrf_token', document.getElementById('csrfToken').value);

    const resp = await fetch(AJAX_URL, { method: 'POST', body: fd });
    const json = await resp.json();
    if (json.csrf) document.getElementById('csrfToken').value = json.csrf;

    const serial    = (json.serial || 0) + 1;
    const serialPart= String(serial).padStart(3, '0');
    const studentId = sscPart + clsPart + serialPart;

    // Show it big
    numEl.textContent = studentId;
    numEl.className   = 'id-preview-num';

    // Breakdown
    document.getElementById('bpSsc').textContent    = sscPart;
    document.getElementById('bpClass').textContent  = clsPart;
    document.getElementById('bpSerial').textContent = serialPart;
    bdEl.style.display = 'flex';

    metaEl.innerHTML =
      '<div style="color:var(--text-muted);font-size:12px;margin-top:4px">SSC Batch: <strong>' + sscBatch + '</strong></div>' +
      '<div style="color:var(--text-muted);font-size:11.5px">Serial #' + serial + ' in this class &amp; session</div>';

    updateSummary();
  } catch(e) {
    numEl.textContent = 'Error';
    numEl.className   = 'id-preview-num placeholder';
  }
}

// ── Gender selector ──────────────────────────────────────────────
function selectGender(val) {
  document.querySelectorAll('.gender-opt').forEach(el => {
    el.className = 'gender-opt';
  });
  const map = { male:'selected-male', female:'selected-female', other:'selected-other' };
  const selected = document.querySelector('.gender-opt input[value="' + val + '"]');
  if (selected) {
    selected.checked = true;
    selected.closest('.gender-opt').classList.add(map[val] || '');
  }
  // Update photo placeholder
  const preview = document.getElementById('photoPreview');
  if (preview && preview.dataset.custom !== '1') {
    preview.src = val === 'female' ? AVT_FEMALE : AVT_MALE;
  }
  updateSummary();
}

// ── Photo preview ────────────────────────────────────────────────
function previewPhoto(input) {
  if (!input.files || !input.files[0]) return;
  const file   = input.files[0];
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = document.getElementById('photoPreview');
    img.src = e.target.result;
    img.dataset.custom = '1';
  };
  reader.readAsDataURL(file);
}

// ── Live summary update ──────────────────────────────────────────
function updateSummary() {
  const name    = (document.querySelector('input[name="full_name"]')?.value || '').trim();
  const genderR = document.querySelector('input[name="gender"]:checked');
  const gender  = genderR ? genderR.value : '—';
  const classSel= document.getElementById('selClass');
  const sessSel = document.getElementById('selSession');
  const phone   = (document.querySelector('input[name="phone"]')?.value || '').trim();

  const classLabel = classSel.value
    ? (classSel.options[classSel.selectedIndex]?.text || '—') : '—';
  const sessLabel  = sessSel.value
    ? (sessSel.options[sessSel.selectedIndex]?.text  || '—') : '—';

  const classNum  = parseInt(classSel.options[classSel.selectedIndex]?.dataset.num || '0');
  const sessYear  = parseInt(sessSel.options[sessSel.selectedIndex]?.dataset.year  || '0');
  const sscBatch  = (classSel.value && sessYear) ? (sessYear + (10 - classNum) + 1) : null;

  document.getElementById('sumName').textContent    = name    || '—';
  document.getElementById('sumGender').textContent  = gender.charAt(0).toUpperCase() + gender.slice(1);
  document.getElementById('sumClass').textContent   = classLabel;
  document.getElementById('sumSession').textContent = sessLabel;
  document.getElementById('sumPhone').textContent   = phone   || '—';
  document.getElementById('sumSsc').textContent     = sscBatch ? sscBatch : '—';

  // Style empty values
  ['sumName','sumClass','sumSession','sumPhone','sumSsc'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.color = el.textContent === '—' ? 'var(--text-light)' : 'var(--text)';
  });
}

// ── Password strength ────────────────────────────────────────────
function checkAdmPwdStrength(val) {
  const bar  = document.getElementById('admPwdBar');
  const hint = document.getElementById('admPwdHint');
  const len  = val.length;
  let pct = 0, color = 'var(--border)', label = '';
  if      (len >= 12){ pct=100; color='var(--green)';  label='Strong'; }
  else if (len >=  8){ pct=66;  color='var(--amber)';  label='Medium'; }
  else if (len >=  6){ pct=33;  color='var(--red)';    label='Weak'; }
  else if (len >   0){ pct=10;  color='var(--red)';    label='Too short'; }
  bar.style.width      = pct + '%';
  bar.style.background = color;
  if (hint) hint.innerHTML = label
    ? '<i class="fas fa-circle-info"></i> Strength: <strong style="color:' + color + '">' + label + '</strong> — share this password with the student'
    : '<i class="fas fa-circle-info"></i> Note this password — share it with the student';
}

function genAdmPwd() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!';
  let pwd = '';
  for (let i = 0; i < 10; i++) pwd += chars[Math.floor(Math.random() * chars.length)];
  const inp = document.getElementById('pwdField');
  if (inp) { inp.value = pwd; checkAdmPwdStrength(pwd); }
}

// ── Submit loading state ─────────────────────────────────────────
document.getElementById('admForm').addEventListener('submit', function(e) {
  // Check here first: when the server refuses the form, the chosen photo is lost.
  const empty = ['selMainSubject', 'selFourthSubject', 'selElimSubject'].map(id => document.getElementById(id)).find(sel => sel && sel.offsetParent && !sel.value);
  if (empty) {
    e.preventDefault();
    showToast('warning', 'Subjects Required', empty.id === 'selElimSubject' ? 'Please choose the subject this student does not take.' : 'Please choose the main subject and the 4th subject.');
    empty.scrollIntoView({ block: 'center' });
    empty.focus();
    return;
  }
  const btn = document.getElementById('submitBtn');
  btn.innerHTML = '<i class="fas fa-spinner" style="animation:spin .7s linear infinite;display:inline-block"></i> Processing…';
  btn.disabled = true;
});

// ── Init ─────────────────────────────────────────────────────────
onClassChange();
updateIdPreview();
updateSummary();
checkAdmPwdStrength(document.getElementById('pwdField').value);
