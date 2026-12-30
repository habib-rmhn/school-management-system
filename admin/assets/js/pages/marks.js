/* EMS admin - marks page */
/* ================================================================
   EMS — Marks Entry JS
   ================================================================ */
const AJAX    = EMS.base + '/admin/ajax/marks';
const BASE    = EMS.base;
const AVATAR_M = BASE + '/assets/images/student-avatar-m.jpg';
const AVATAR_F = BASE + '/assets/images/student-avatar-f.jpg';

const $ = id => document.getElementById(id);

/* ── Ajax ── */
async function ajax(data) {
  const fd = new FormData();
  fd.append('csrf_token', $('csrfToken').value);
  Object.entries(data).forEach(([k,v]) => {
    if (v !== null && v !== undefined) fd.append(k, String(v));
  });
  const r = await fetch(AJAX, { method:'POST', body:fd });
  const j = await r.json();
  if (j.csrf) $('csrfToken').value = j.csrf;
  return j;
}

/* ── HTML escape ── */
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');

/* ── Date format ── */
const fmtDate = d => d ? new Date(d+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : '—';
const fmtTime = t => { if(!t) return ''; const [h,m]=t.split(':'); const hr=parseInt(h); return (hr%12||12)+':'+m+' '+(hr>=12?'PM':'AM'); };

/* ── Loading spinner / error with a "Try again" button ── */
const mkLoading = (msg) => `<div class="mk-loading"><i class="fas fa-spinner spin"></i><p>${esc(msg)}</p></div>`;
function showFailed(panelId, msg, again) {
  $(panelId).innerHTML = '<div class="alert alert-danger mk-note"></div>';
  EMS.failed($(panelId).firstElementChild, msg || 'Something went wrong.', again);
}

const STATUS = {
  draft:     ['Draft',     'eb-draft',     'fa-clock'],
  ongoing:   ['Ongoing',   'eb-ongoing',   'fa-hourglass-half'],
  published: ['Published', 'eb-published', 'fa-circle-check'],
};
const statusOf = s => STATUS[s] || STATUS.draft;

/* ================================================================
   STATE
   ================================================================ */
const newState = (examId) => ({
  examId,
  examData:       null,   // exam meta
  subjects:       [],     // all exam_subjects
  currentSubjIdx: 0,      // which tab is open, -1 = summary
  subject:        null,   // the open exam_subject
  students:       [],     // its students, with mcq / cq / absent / saved / was
  progress:       {},     // { subjIdx: {total, entered} }
});
let state  = newState(null);
let saving = false;
let loadId = 0;           // only the newest choice may fill the page
let opened = { session: '', cls: '', exam: '' }; // what the selectors show for the open sheet

/* ================================================================
   SELECTOR LOGIC
   ================================================================ */
function rememberSelectors() {
  opened = { session: $('selSession').value, cls: $('selClass').value, exam: $('selExam').value };
}

/** False = the user wants to keep the typed marks: the selectors go back. */
function mayLeaveSheet() {
  if (!saving && EMS.mayLeave()) { EMS.unsaved = false; return true; }
  $('selSession').value = opened.session;
  $('selClass').value   = opened.cls;
  $('selExam').value    = opened.exam;
  return false;
}

function closeSheet() {
  loadId++;
  state = newState(null);
  $('workArea').style.display   = 'none';
  $('emptyState').style.display = '';
}

function onSessionChange() {
  if (!mayLeaveSheet()) return;
  $('selClass').disabled = !$('selSession').value;
  if (!$('selSession').value) $('selClass').value = '';
  loadExamDropdown();
}
function onClassChange() { if (mayLeaveSheet()) loadExamDropdown(); }

/** Fills the exam list for the chosen session and class. Returns true when examId could be selected. */
async function loadExamDropdown(examId) {
  closeSheet();
  const id  = loadId;
  const sid = $('selSession').value, cid = $('selClass').value;
  const examSel = $('selExam');
  examSel.disabled  = true;
  examSel.innerHTML = '<option value="">' + (sid && cid ? 'Loading…' : '— Select Exam —') + '</option>';
  rememberSelectors();
  if (!sid || !cid) return false;

  const r = await ajax({ action:'fetch_exams_for_marks', session_id:sid, class_id:cid });
  if (id !== loadId) return false;
  if (!r.ok) {
    examSel.innerHTML = '<option value="">Could not load. Choose the class again.</option>';
    showToast('danger', 'Could not load the exams', r.msg);
    return false;
  }
  if (!r.exams.length) {
    examSel.innerHTML = '<option value="">No exams for this class</option>';
    return false;
  }
  // Class 9 and 10 have one exam for each group with the same name, so the group must be shown.
  examSel.innerHTML = '<option value="">— Select Exam —</option>' + r.exams.map(e =>
    `<option value="${e.exam_id}">${esc(e.exam_name)}${e.group_name ? ' — ' + esc(e.group_name) : ''} (${statusOf(e.status)[0]})</option>`).join('');
  examSel.disabled = false;
  if (examId) examSel.value = examId;
  return !!examSel.value;
}

function onExamChange() {
  if (!mayLeaveSheet()) return;
  if ($('selExam').value) loadExam(); else { closeSheet(); rememberSelectors(); }
}

/* ================================================================
   LOAD EXAM
   ================================================================ */
async function loadExam() {
  state = newState(parseInt($('selExam').value));
  rememberSelectors();
  history.replaceState(null, '', BASE + '/admin/marks?exam_id=' + state.examId); // a refresh opens the same exam

  $('emptyState').style.display = 'none';
  $('workArea').style.display   = '';
  $('examBanner').style.display = 'none';
  $('subjTabs').innerHTML = $('subjTabsSummary').innerHTML = '';

  await loadSheet(0);
}

/* ================================================================
   LOAD SHEET FOR SUBJECT INDEX
   ================================================================ */
async function loadSheet(subjIdx) {
  const id = ++loadId;
  EMS.unsaved = false;
  state.currentSubjIdx = subjIdx;
  state.students = [];
  $('sheetPanel').style.display   = '';
  $('summaryPanel').style.display = 'none';
  $('sheetPanel').innerHTML = mkLoading('Loading students…');
  if (state.subjects.length) renderSubjTabs();

  const [r, p] = await Promise.all([
    ajax({ action:'fetch_marks_sheet', exam_id:state.examId, subject_idx:subjIdx }),
    ajax({ action:'fetch_subject_progress', exam_id:state.examId }), // so marks of other people show too
  ]);
  if (id !== loadId) return;
  if (!r.ok) { showFailed('sheetPanel', r.msg, () => loadSheet(subjIdx)); return; }

  state.examData       = r.exam;
  state.subjects       = r.subjects;
  state.currentSubjIdx = r.subject_idx;
  state.subject        = r.current_subject;
  state.students       = r.students.map(st => ({ ...st, out: !!parseInt(st.is_excluded), ...fromRow(r.marks[st.enrollment_id]) }));
  if (p.ok) state.subjects.forEach((s, i) => { state.progress[i] = p.entered[s.exam_subject_id]; });

  renderExamBanner();
  renderSheet();
  updateCounts();
}

/** One saved marks row (or nothing) as the page uses it. */
function fromRow(m) {
  const num   = v => v === null || v === undefined ? null : parseFloat(v);
  const saved = !!m && m.total_marks !== null;
  const mcq   = saved ? num(m.mcq_marks_raw) : null, cq = saved ? num(m.cq_marks_raw) : null;
  const absent = saved && mcq === null && cq === null;
  return { mcq, cq, absent, saved, was: { mcq, cq, absent } };
}

/* ================================================================
   RENDER EXAM BANNER
   ================================================================ */
function renderExamBanner() {
  const e = state.examData;
  const [label, cls, icon] = statusOf(e.status);

  $('examBanner').style.display = '';
  $('examBanner').innerHTML = `
    <div class="eb-icon"><i class="fas fa-file-alt"></i></div>
    <div class="eb-info">
      <div class="eb-name">${esc(e.exam_name)}</div>
      <div class="eb-meta">
        <span><i class="fas fa-chalkboard"></i> ${esc(e.class_label)}${e.group_name ? ' · ' + esc(e.group_name) : ''}</span>
        <span><i class="fas fa-calendar-alt"></i> ${esc(e.session_label)}</span>
        <span><i class="fas fa-book"></i> ${state.subjects.length} subjects</span>
      </div>
    </div>
    <a class="eb-pdf-btn" href="${BASE}/admin/pdf/results?exam_id=${state.examId}" target="_blank" title="Download the result list (PDF)">
      <i class="fa-solid fa-file-pdf"></i> Result PDF
    </a>
    <div class="eb-status ${cls}"><i class="fas ${icon}"></i> ${label}</div>`;
}

/* ================================================================
   RENDER SUBJECT TABS
   ================================================================ */
const progressOf = i => state.progress[i] || { total: 0, entered: 0 };
const progressClass = p => p.entered === 0 ? 'none' : p.entered < p.total ? 'partial' : 'done';

function renderSubjTabs() {
  $('subjTabs').innerHTML = state.subjects.map((s, i) => {
    const p = progressOf(i), cls = progressClass(p);
    return `<button type="button" class="stab-item${i === state.currentSubjIdx ? ' active' : ''}" onclick="switchTab(${i})" id="stab-${i}">
      <span class="stab-progress ${cls}"></span>
      <span class="stab-name">${esc(s.subject_name)}</span>
      <span class="stab-count ${cls}">${p.entered} of ${p.total} done</span>
    </button>`;
  }).join('');

  // Summary tab — in its own container, so it never scrolls away with the subjects.
  $('subjTabsSummary').innerHTML =
    `<button type="button" class="stab-item is-summary${state.currentSubjIdx === -1 ? ' active' : ''}" onclick="switchTab(-1)" id="stab-summary">
      <span class="stab-name"><i class="fas fa-chart-bar" style="font-size:12px;margin-right:4px"></i>Summary</span>
    </button>`;

  initSubjScrollbar();
  const tab = $('stab-' + state.currentSubjIdx), rail = $('subjTabsScroll');
  if (tab) {
    const left = tab.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    if (left < 0 || left + tab.offsetWidth > rail.clientWidth) rail.scrollLeft += left - 20;
  }
}

/* ── Custom horizontal scrollbar for the subject tab rail ──────────
   Replaces the OS scrollbar with a slim styled track + thumb, lets
   the mouse wheel (vertical scroll gesture) pan the rail
   horizontally, and supports click-drag on the track itself.
   Listeners are attached once only — renderSubjTabs() (which calls
   this) re-renders the tab buttons on every load, but the scroll
   container/track/thumb themselves are static, persistent DOM nodes,
   so re-attaching here would otherwise stack duplicate listeners. ── */
let _subjScrollbarReady = false;
function initSubjScrollbar() {
  const scroll = document.getElementById('subjTabsScroll');
  const bar    = document.getElementById('subjScrollbar');
  const thumb  = document.getElementById('subjScrollbarThumb');
  if (!scroll || !bar || !thumb) return;

  function sync() {
    const { scrollWidth, clientWidth, scrollLeft } = scroll;
    const overflowing = scrollWidth > clientWidth + 1;
    bar.style.display = overflowing ? 'block' : 'none';
    if (!overflowing) return;
    const trackW = bar.clientWidth;
    const thumbW = Math.max(36, (clientWidth / scrollWidth) * trackW);
    const maxThumbX = trackW - thumbW;
    const maxScroll  = scrollWidth - clientWidth;
    const thumbX = maxScroll > 0 ? (scrollLeft / maxScroll) * maxThumbX : 0;
    thumb.style.width = thumbW + 'px';
    thumb.style.transform = `translateX(${thumbX}px)`;
  }

  if (!_subjScrollbarReady) {
    _subjScrollbarReady = true;

    // Vertical mouse-wheel gesture pans the rail horizontally
    scroll.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        scroll.scrollLeft += e.deltaY;
      }
    }, { passive: false });

    scroll.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);

    // Click-drag the custom thumb
    let dragging = false, dragStartX = 0, dragStartScroll = 0;
    thumb.addEventListener('mousedown', (e) => {
      dragging = true;
      dragStartX = e.clientX;
      dragStartScroll = scroll.scrollLeft;
      thumb.classList.add('dragging');
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const trackW = bar.clientWidth;
      const ratio  = (scroll.scrollWidth - scroll.clientWidth) / (trackW - thumb.clientWidth || 1);
      scroll.scrollLeft = dragStartScroll + (e.clientX - dragStartX) * ratio;
    });
    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      thumb.classList.remove('dragging');
    });

    // Click anywhere on the track jumps the thumb there
    bar.addEventListener('click', (e) => {
      if (e.target === thumb) return;
      const rect  = bar.getBoundingClientRect();
      const ratio = (e.clientX - rect.left) / rect.width;
      scroll.scrollLeft = ratio * (scroll.scrollWidth - scroll.clientWidth);
    });
  }

  sync();
}

async function switchTab(idx) {
  if (idx === state.currentSubjIdx || saving || !EMS.mayLeave()) return;
  EMS.unsaved = false;
  if (idx !== -1) { await loadSheet(idx); return; }

  loadId++;
  state.currentSubjIdx = -1;
  renderSubjTabs();
  $('sheetPanel').style.display   = 'none';
  $('summaryPanel').style.display = '';
  await loadSummary();
}

/* ================================================================
   RULES FOR ONE ROW  (the live preview mirrors includes/exam-rules.php)
   ================================================================ */
const parts   = () => ['mcq', 'cq'].filter(p => parseInt(state.subject['has_' + p]));
const fullOf  = p => parseFloat(state.subject[p + '_full_marks']) || 0;
const scaleOf = p => parseFloat(state.subject[p + '_convert_to']) || fullOf(p);
const blank   = v => v === null || v === '';
const number  = v => blank(v) ? null : +v;
const wrong   = (s, p) => !blank(s[p]) && (isNaN(s[p]) || +s[p] < 0 || +s[p] > fullOf(p));
const changed = s => s.absent !== s.was.absent || parts().some(p => number(s[p]) !== s.was[p]);
const isEmpty = s => !s.absent && parts().every(p => blank(s[p]));

/** null = not complete yet */
function preview(s) {
  if (s.absent) return { total: 0, grade: 'F', status: 'fail' };
  if (parts().some(p => blank(s[p]) || wrong(s, p))) return null;
  const passPct = parseFloat(state.subject.pass_percentage) || 33;
  let total = 0, full = 0, pass = true;
  parts().forEach(p => {
    const scale = scaleOf(p);
    const mark  = fullOf(p) ? Math.min(scale, Math.round(s[p] / fullOf(p) * scale * 100) / 100) : +s[p];
    total += mark; full += scale;
    if (scale && mark / scale * 100 < passPct - 0.001) pass = false;
  });
  const pct = full ? total / full * 100 : 0;
  if (pct < passPct - 0.001) pass = false;
  const grade = !pass?'F':pct>=80?'A+':pct>=70?'A':pct>=60?'A-':pct>=50?'B':pct>=40?'C':pct>=33?'D':'F';
  return { grade, total, status: pass ? 'pass' : 'fail' };
}

/* ================================================================
   RENDER MARKS SHEET
   ================================================================ */
function renderSheet() {
  const { students, subject: es } = state;
  if (!students.length) {
    $('sheetPanel').innerHTML =
      `<div class="mk-empty">
         <i class="fas fa-users-slash mk-empty-icon"></i>
         <h3>No Students for This Subject</h3>
         <p>Nobody in this class takes this subject.</p>
       </div>`;
    return;
  }

  // Facts about the subject
  let info = '';
  if (students.some(st => st.subject_role === 'main')) {
    info += `<span class="msc" style="background:var(--primary-light);color:var(--primary)"><i class="fas fa-star"></i> Main Subject</span>`;
  } else if (students.some(st => st.subject_role === 'fourth')) {
    info += `<span class="msc" style="background:var(--amber-bg);color:var(--amber)"><i class="fas fa-4"></i> 4th Subject — bonus only</span>`;
  }
  parts().forEach(p => {
    info += `<span class="msc msc-info">${p.toUpperCase()} ${fullOf(p)}${scaleOf(p) !== fullOf(p) ? ' → ' + scaleOf(p) : ''}</span>`;
  });
  info += `<span class="msc msc-info">Total ${parts().reduce((n, p) => n + scaleOf(p), 0)}</span>`;
  info += `<span class="msc msc-info">Pass ${parseFloat(es.pass_percentage)}%</span>`;
  if (es.exam_date) info += `<span class="msc msc-info"><i class="fas fa-calendar-day"></i> ${fmtDate(es.exam_date)}${es.start_time ? ' · ' + fmtTime(es.start_time) : ''}</span>`;

  const colGroup = `<col style="width:64px"><col style="width:200px"><col class="stu-id-col" style="width:120px">` +
    parts().map(() => `<col style="width:130px">`).join('') +
    `<col style="width:84px"><col style="width:84px"><col style="width:76px"><col style="width:100px">`;
  const heads = `<th class="th-center">Roll</th><th>Student</th><th class="th-center stu-id-col">Student ID</th>` +
    parts().map(p => `<th class="th-center">${p.toUpperCase()}<span style="display:block;font-weight:500;font-size:10px;text-transform:none;letter-spacing:0">out of ${fullOf(p)}</span></th>`).join('') +
    `<th class="th-center">Absent</th><th class="th-center">Total</th><th class="th-center">Grade</th><th class="th-center">Status</th>`;

  const rows = students.map((st, i) => {
    const eid = st.enrollment_id;
    const fallback = st.gender === 'female' ? AVATAR_F : AVATAR_M;
    const badge = st.out ? '<span class="role-badge role-badge-out">Not in this exam</span>'
      : st.subject_role === 'main'   ? '<span class="role-badge role-badge-main">Main</span>'
      : st.subject_role === 'fourth' ? '<span class="role-badge role-badge-fourth">4th</span>' : '';
    return `
    <tr id="row-${eid}" data-i="${i}">
      <td class="roll-cell">${esc(st.roll_number || '—')}</td>
      <td class="stu-td">
        <div class="stu-cell">
          <img class="stu-photo" src="${st.photo_path ? BASE + '/' + esc(st.photo_path) : fallback}" alt="" onerror="this.onerror=null;this.src='${fallback}'" loading="lazy">
          <div class="stu-name">${esc(st.full_name)}${badge}</div>
        </div>
      </td>
      <td class="stu-id-cell stu-id-col">${esc(st.student_id)}</td>
      ${parts().map(p => `<td class="mark-td" data-label="${p.toUpperCase()} (out of ${fullOf(p)})">
        <div class="mark-input-wrap">
          <input type="number" inputmode="decimal" class="mark-input" id="${p}-${eid}" data-part="${p}"
                 min="0" max="${fullOf(p)}" step="0.5" value="${st[p] ?? ''}"
                 aria-label="${p.toUpperCase()} marks of ${esc(st.full_name)}">
        </div>
      </td>`).join('')}
      <td class="absent-toggle" data-label="Absent">
        <label class="abs-switch" title="Mark absent">
          <input type="checkbox" id="abs-${eid}" ${st.absent ? 'checked' : ''} aria-label="${esc(st.full_name)} was absent">
          <span class="abs-switch-track"></span>
        </label>
      </td>
      <td class="total-cell" data-label="Total" id="total-${eid}"></td>
      <td class="grade-cell" data-label="Grade" id="grade-${eid}"></td>
      <td class="status-cell" data-label="Status" id="status-${eid}"></td>
    </tr>`;
  }).join('');

  const next = state.subjects[state.currentSubjIdx + 1];
  $('sheetPanel').innerHTML = `
  <div class="sheet-toolbar">
    <div class="sheet-toolbar-left">
      <div class="marks-stat-chips" id="countChips"></div>
      <div class="marks-stat-chips">${info}</div>
    </div>
    <div class="sheet-toolbar-right">
      <div class="st-search"><i class="fas fa-search"></i>
        <input type="text" id="markSearch" placeholder="Search name, roll or ID…" oninput="filterRows(this.value)" autocomplete="off">
      </div>
      <button type="button" class="absent-all-btn" onclick="markRestAbsent()" title="Marks every student who has no marks yet as absent">
        <i class="fas fa-user-xmark"></i> <span>Others Absent</span>
      </button>
      <button type="button" class="absent-all-btn" onclick="clearSubjectMarks()" title="Delete all marks of this subject">
        <i class="fas fa-eraser"></i> <span>Clear All</span>
      </button>
    </div>
  </div>
  ${state.examData.status === 'published' ? `<div class="alert alert-warning mk-note"><i class="fas fa-triangle-exclamation"></i>
    <span>This result is <strong>already published</strong>. When you save a change here, the student's result and the ranks change at once.</span></div>` : ''}
  <div class="marks-table-wrap">
    <table class="marks-table${parts().length === 1 ? ' one-part' : ''}" id="marksTable">
      <colgroup>${colGroup}</colgroup>
      <thead><tr>${heads}</tr></thead>
      <tbody id="marksBody">${rows}</tbody>
    </table>
  </div>

  <div class="save-bar" id="saveBar">
    <div class="save-bar-info" id="saveBarInfo"></div>
    <div class="save-bar-actions">
      <button type="button" class="btn btn-outline" id="btnDiscard" onclick="discardChanges()"><i class="fas fa-rotate-left"></i> Discard</button>
      ${next ? `<button type="button" class="btn btn-outline" id="btnNext" onclick="switchTab(${state.currentSubjIdx + 1})" title="${esc(next.subject_name)}">Next Subject <i class="fas fa-arrow-right"></i></button>` : ''}
      <button type="button" class="btn btn-primary" id="btnSave" onclick="saveMarks()"><i class="fas fa-floppy-disk"></i> Save Marks</button>
    </div>
  </div>`;

  const body = $('marksBody');
  body.addEventListener('input', onRowInput);
  body.addEventListener('keydown', onMarkKey);
  // The mouse wheel must not change a mark
  body.addEventListener('wheel', e => { if (e.target === document.activeElement) e.target.blur(); }, { passive: true });
  students.forEach(refreshRow);
}

/* ── Grade HTML ── */
function gradeHTML(g) {
  const cls = {'A+':'gb-ap','A':'gb-a','A-':'gb-am','B':'gb-b','C':'gb-c','D':'gb-d','F':'gb-f'}[g] || 'gb-blank';
  return `<span class="grade-badge ${cls}">${esc(g)}</span>`;
}
function gpaClass(gp) {
  const g = parseFloat(gp);
  return g >= 5 ? 'gpa-5' : g >= 4 ? 'gpa-4' : g >= 3.5 ? 'gpa-35' : g >= 3 ? 'gpa-3' : g >= 2 ? 'gpa-2' : g >= 1 ? 'gpa-1' : 'gpa-0';
}
function statusHTML(s) {
  if (s==='pass') return '<span class="st-pass"><i class="fas fa-circle-check"></i> Pass</span>';
  if (s==='fail') return '<span class="st-fail"><i class="fas fa-circle-xmark"></i> Fail</span>';
  return '<span style="color:var(--text-light)">—</span>';
}

/** Shows one student's grade, total and warnings again. */
function refreshRow(st) {
  const eid = st.enrollment_id, row = $('row-' + eid), r = preview(st);
  row.classList.toggle('is-absent',  st.absent);
  row.classList.toggle('is-changed', changed(st));
  row.querySelectorAll('.mark-input').forEach(inp => {
    const bad = !st.absent && wrong(st, inp.dataset.part);
    inp.disabled = st.absent;
    inp.classList.toggle('inp-over', bad);
    inp.classList.toggle('inp-ok', !bad && !st.absent && !blank(st[inp.dataset.part]));
  });
  $('grade-'  + eid).innerHTML   = gradeHTML(r ? r.grade : '—');
  $('total-'  + eid).textContent = r ? +r.total.toFixed(2) : '—';
  $('status-' + eid).innerHTML   = st.absent ? '<span class="st-fail">Absent</span>' : statusHTML(r && r.status);
}

/** Counts, the open tab and the save bar. */
function updateCounts() {
  const sit    = state.students.filter(s => !s.out);
  const saved  = sit.filter(s => s.saved).length;
  const failed = sit.filter(s => preview(s)?.status === 'fail').length;
  const todo   = state.students.filter(changed).length;
  EMS.unsaved = todo > 0;
  state.progress[state.currentSubjIdx] = { total: sit.length, entered: saved };
  renderSubjTabs();
  if (!$('saveBarInfo')) return;

  $('countChips').innerHTML =
    `<span class="msc msc-done"><i class="fas fa-check"></i> ${saved} saved</span>` +
    (sit.length > saved ? `<span class="msc msc-rem"><i class="fas fa-clock"></i> ${sit.length - saved} left</span>` : '') +
    (failed ? `<span class="msc msc-fail"><i class="fas fa-xmark"></i> ${failed} failed</span>` : '');
  $('saveBarInfo').innerHTML = todo
    ? `<span class="unsaved-dot"></span> <strong>${todo}</strong> ${todo === 1 ? 'student' : 'students'} not saved yet`
    : `<strong>${saved}</strong> of <strong>${sit.length}</strong> students saved`;
  $('btnDiscard').style.display = todo ? '' : 'none';
}

/* ── Typing marks, or switching Absent ── */
function onRowInput(e) {
  const st = state.students[e.target.closest('tr').dataset.i];
  if (e.target.type === 'checkbox') setAbsent(st, e.target.checked);
  // Letters in a number box read as empty: mark them as wrong, not as "no mark".
  else st[e.target.dataset.part] = e.target.validity.badInput ? '?' : e.target.value;
  refreshRow(st);
  updateCounts();
}

function setAbsent(st, on) {
  st.absent = on;
  // A wrong tap must not cost the typed marks: they come back when Absent is switched off.
  if (on) { st.typed = { mcq: st.mcq, cq: st.cq }; st.mcq = st.cq = null; }
  else if (st.typed) { st.mcq = st.typed.mcq; st.cq = st.typed.cq; }
  $('abs-' + st.enrollment_id).checked = on;
  parts().forEach(p => { $(p + '-' + st.enrollment_id).value = st[p] ?? ''; });
}

/* ── Everyone without marks was absent ── */
function markRestAbsent() {
  const rest = state.students.filter(s => !s.out && isEmpty(s));
  if (!rest.length) { showToast('info', 'Nobody left', 'Every student already has marks or is absent.'); return; }
  rest.forEach(st => { setAbsent(st, true); refreshRow(st); });
  updateCounts();
  showToast('info', rest.length + (rest.length === 1 ? ' student' : ' students') + ' set as absent', 'Press Save Marks to keep it, or Discard to undo.');
}

/* ── Search filter ── */
function filterRows(q) {
  q = q.toLowerCase().trim();
  state.students.forEach(st => {
    // A short number is a roll number. Otherwise roll 4 would also find every ID with a 4 in it.
    const hit = !q || (/^\d{1,3}$/.test(q) ? String(st.roll_number) === q : (st.full_name + ' ' + st.student_id).toLowerCase().includes(q));
    $('row-' + st.enrollment_id).classList.toggle('row-hidden', !hit);
  });
}

/* ── Enter: next box. Up / Down: the student above or below. ── */
function onMarkKey(e) {
  if (!e.target.matches('.mark-input') || !['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  const part  = e.key === 'Enter' ? '' : `[data-part="${e.target.dataset.part}"]`;
  const boxes = [...$('marksBody').querySelectorAll(`tr:not(.row-hidden) .mark-input${part}:not(:disabled)`)];
  const next  = boxes[boxes.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1)];
  if (next) { next.focus(); next.select(); }
  else if (e.key === 'Enter') $('btnSave').focus();
}

function discardChanges() {
  const n = state.students.filter(changed).length;
  if (!n || !confirm(`Undo the changes of ${n} ${n === 1 ? 'student' : 'students'}?`)) return;
  state.students.forEach(st => Object.assign(st, st.was, { typed: null }));
  renderSheet();
  updateCounts();
}

/* ================================================================
   SAVE MARKS  (only the changed students are sent)
   ================================================================ */
async function saveMarks() {
  if (saving) return;
  const todo = state.students.filter(changed);
  if (!todo.length) { showToast('info', 'Nothing to Save', 'You have not changed any marks.'); return; }

  const bad = todo.find(s => !s.absent && parts().some(p => wrong(s, p)));
  if (bad) {
    $('markSearch').value = ''; filterRows('');
    const box = $('row-' + bad.enrollment_id).querySelector('.inp-over');
    box.scrollIntoView({ block: 'center' });
    box.focus();
    showToast('warning', 'Wrong Marks', `Check the marks of ${bad.full_name}. Marks must be a number from 0 to the full marks.`);
    return;
  }

  saving = true;
  const btn = $('btnSave'), boxes = $('marksBody').querySelectorAll('input');
  boxes.forEach(b => { b.disabled = true; }); // nothing may change while saving
  btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…';

  const r = await ajax({
    action:          'save_marks',
    exam_subject_id: state.subject.exam_subject_id,
    marks_data:      JSON.stringify(todo.map(s => ({
      enrollment_id: s.enrollment_id, absent: s.absent ? 1 : 0, clear: isEmpty(s) ? 1 : 0, mcq_raw: number(s.mcq), cq_raw: number(s.cq),
    }))),
  });

  saving = false;
  boxes.forEach(b => { b.disabled = false; });
  btn.disabled = false; btn.innerHTML = '<i class="fas fa-floppy-disk"></i> Save Marks';

  if (r.ok) {
    const cleared = new Set((r.cleared || []).map(Number));
    todo.forEach(st => {
      const m = r.marks[st.enrollment_id];
      if (m || cleared.has(+st.enrollment_id)) Object.assign(st, fromRow(m));
    });
  }
  state.students.forEach(refreshRow);
  updateCounts();

  if (!r.ok) { showToast('danger', 'Not Saved', r.msg); return; }
  const left = (r.incomplete || []).length;
  const more = left ? ` ${left} ${left === 1 ? 'student has' : 'students have'} only one part filled, so it is not saved yet. Write 0 if a part has no marks.` : '';
  if (r.saved) showToast(left ? 'warning' : 'success', 'Marks Saved', r.msg + more);
  else showToast('warning', 'Not Saved', more.trim() || r.msg);
}

/* ── Clear all marks for this subject ── */
function clearSubjectMarks() {
  const es    = state.subject;
  const count = state.students.filter(s => s.saved).length;
  if (!count) { showToast('info','Nothing to Clear','No marks are saved for this subject.'); return; }

  window.openModal({
    icon:'fa-eraser', iconClass:'icon-danger',
    title:'Clear All Marks?', subtitle: es.subject_name,
    body:`<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      This deletes the saved marks of <strong>${count} ${count === 1 ? 'student' : 'students'}</strong> in <strong>${esc(es.subject_name)}</strong>
      and calculates their results again. This cannot be undone.
    </p>`,
    confirmLabel:'Yes, Clear Marks', confirmClass:'btn-danger',
    onConfirm: async () => {
      const r = await ajax({ action:'clear_subject_marks', exam_subject_id: es.exam_subject_id });
      if (!r.ok) { showToast('danger','Error', r.msg); return; }
      showToast('success','Cleared', r.msg);
      if (state.subject === es) loadSheet(state.currentSubjIdx);
    }
  });
}

/* ================================================================
   SUMMARY TAB
   ================================================================ */
async function loadSummary() {
  document.getElementById('summaryPanel').innerHTML =
    '<div class="mk-loading"><i class="fas fa-spinner spin"></i><p>Loading summary…</p></div>';

  const id = loadId;
  const r = await ajax({ action:'get_exam_summary', exam_id: state.examId });
  if (id !== loadId) return;
  if (!r.ok) {
    showFailed('summaryPanel', r.msg, loadSummary);
    return;
  }

  const { exam, subjects, summaries, total_students } = r;
  const withMarks  = summaries.length;
  const passCount  = summaries.filter(s => s.overall_status === 'pass').length;
  const failCount  = summaries.filter(s => s.overall_status === 'fail').length;
  const avgGPA     = withMarks > 0
    ? (summaries.reduce((a,s) => a + parseFloat(s.gpa||0), 0) / withMarks).toFixed(2)
    : '—';

  // Stats
  let statsHtml = `
    <div class="sum-stat"><div class="sum-stat-val">${total_students}</div><div class="sum-stat-lbl">Total Students</div></div>
    <div class="sum-stat"><div class="sum-stat-val">${withMarks}</div><div class="sum-stat-lbl">Marks Entered</div></div>
    <div class="sum-stat" style="border-color:var(--green-border)"><div class="sum-stat-val" style="color:var(--green)">${passCount}</div><div class="sum-stat-lbl">Passed</div></div>
    <div class="sum-stat" style="border-color:var(--red-border)"><div class="sum-stat-val" style="color:var(--red)">${failCount}</div><div class="sum-stat-lbl">Failed</div></div>
    <div class="sum-stat" style="border-color:var(--purple-border)"><div class="sum-stat-val" style="color:var(--purple)">${avgGPA}</div><div class="sum-stat-lbl">Average GPA</div></div>`;

  // Table header — one col per subject
  let thSubjs = subjects.map(s => `<th class="tc">${esc(s.subject_name)}${s.subject_code ? `<br><span style="font-weight:400;font-size:9.5px">${esc(s.subject_code)}</span>` : ''}</th>`).join('');

  // Explicit column widths — locked via colgroup since the table uses
  // table-layout:fixed. Subject columns share a sensible fixed width
  // each so badges always land centered under their header regardless
  // of how many subjects the exam has.
  let colGroup = `<col style="width:52px"><col style="width:170px">` +
                 subjects.map(() => `<col style="width:92px">`).join('') +
                 `<col style="width:64px"><col style="width:72px"><col style="width:90px">`;

  // Build subject id map
  const subjectIds = subjects.map(s => parseInt(s.exam_subject_id));

  // Rows
  let trows = '';
  summaries.forEach((s) => {
    // Parse subject marks from raw string
    const subjectMarks = {};
    if (s.subject_marks_raw) {
      s.subject_marks_raw.split('|').forEach(chunk => {
        const [esid, grade, total, status] = chunk.split(':');
        subjectMarks[parseInt(esid)] = { grade, total, status };
      });
    }

    const rank   = s.position;
    const rankCls= rank===1?'rank-1':rank===2?'rank-2':rank===3?'rank-3':'rank-n';
    const gpCls  = gpaClass(s.gpa);
    const passRow= s.overall_status==='pass';

    const subjectTds = subjects.map(sub => {
      const sm = subjectMarks[parseInt(sub.exam_subject_id)];
      if (!sm || sm.grade === '—') {
          return `
          <td class="tc">
              <div class="subj-mark-cell">
                  <span style="color:var(--text-light)">—</span>
              </div>
          </td>`;
      }
      const gc = {'A+':'gb-ap','A':'gb-a','A-':'gb-am','B':'gb-b','C':'gb-c','D':'gb-d','F':'gb-f'}[sm.grade]||'gb-blank';
      return `<td class="tc">
        <div class="subj-mark-cell">
          <span class="grade-badge ${gc}">${esc(sm.grade)}</span>
          <div class="subj-mark-total">${parseFloat(sm.total||0).toFixed(1)}</div>
        </div>
      </td>`;
    }).join('');

    trows += `<tr>
      <td class="tc"><span class="rank-badge ${rankCls}">${rank}</span></td>
      <td>
        <div style="font-weight:700;font-size:13.5px">${esc(s.full_name)}</div>
        <div style="font-size:11.5px;color:var(--text-muted)">${esc(s.student_id)} · Roll ${s.roll_number||'—'}</div>
      </td>
      ${subjectTds}
      <td class="tc"><span class="gpa-badge ${gpCls}">${parseFloat(s.gpa).toFixed(2)}</span></td>
      <td class="tc"><strong>${parseFloat(s.total_marks).toFixed(1)}</strong></td>
      <td class="tc">${passRow
        ? '<span class="st-pass"><i class="fas fa-circle-check"></i> Pass</span>'
        : '<span class="st-fail"><i class="fas fa-circle-xmark"></i> Fail</span>'}</td>
    </tr>`;
  });

  if (!trows) {
    trows = `<tr><td colspan="${5 + subjects.length}" style="text-align:center;padding:32px;color:var(--text-muted)">
      No marks entered yet for this exam.</td></tr>`;
  }

  const open = state.subjects.map((s, i) => ({ name: s.subject_name, ...progressOf(i) })).filter(p => p.entered < p.total);
  const openNote = open.length
    ? `<div class="alert alert-warning mk-note"><i class="fas fa-clock"></i><span>Some marks are not entered yet, so this result can still change: ${
        open.map(p => `<strong>${esc(p.name)}</strong> (${p.entered}/${p.total})`).join(', ')}</span></div>` : '';

  document.getElementById('summaryPanel').innerHTML = openNote + `
    <div class="summary-stats">${statsHtml}</div>
    <div class="marks-table-wrap">
      <table class="summary-table">
        <colgroup>${colGroup}</colgroup>
        <thead>
          <tr>
            <th class="tc">Rank</th>
            <th>Student</th>
            ${thSubjs}
            <th class="tc">GPA</th>
            <th class="tc">Total</th>
            <th class="tc">Result</th>
          </tr>
        </thead>
        <tbody>${trows}</tbody>
      </table>
    </div>`;
}

/* ================================================================
   INIT — opened from the Exams or Results page with ?exam_id=
   ================================================================ */
(async function init() {
  $('selClass').disabled = !$('selSession').value;
  const examId = parseInt($('preExamId').value);
  if (!examId) { rememberSelectors(); return; }

  const r    = await ajax({ action:'fetch_exams_for_marks' });
  const exam = (r.exams || []).find(e => parseInt(e.exam_id) === examId);
  if (!exam) { rememberSelectors(); showToast('warning', 'Exam not opened', r.ok ? 'That exam does not exist any more.' : r.msg); return; }

  $('selSession').value  = exam.session_id;
  $('selClass').value    = exam.class_id;
  $('selClass').disabled = false;
  if (await loadExamDropdown(examId)) loadExam();
})();
