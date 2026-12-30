/* EMS admin - attendance page */
/* ═══════════════════════════════════════════════════════════════
   ATTENDANCE — Full AJAX
   ═══════════════════════════════════════════════════════════════ */
const AJAX_URL  = EMS.base + '/admin/ajax/attendance';
const BASE_JS   = EMS.base;
const AVT_M     = EMS.base + '/assets/images/student-avatar-m.jpg';
const AVT_F     = EMS.base + '/assets/images/student-avatar-f.jpg';

let currentStudents = [];
let markedDates     = {}; // date → {total, present_count, absent_count}
let calYear         = new Date().getFullYear();
let calMonth        = new Date().getMonth(); // 0-indexed
let calContext      = { sessionId: 0, classId: 0 };
let hasUnsaved      = false;
let activeTab       = 'mark';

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
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function ph(s) { return (!s || String(s).trim() === '') ? '—' : esc(s); }

// ── Tab switching ────────────────────────────────────────────────
function switchTab(tab) {
  activeTab = tab;
  document.getElementById('panelMark').style.display   = tab === 'mark'   ? '' : 'none';
  document.getElementById('panelReport').style.display = tab === 'report' ? '' : 'none';
  document.getElementById('tabMark').classList.toggle('active',   tab === 'mark');
  document.getElementById('tabReport').classList.toggle('active', tab === 'report');
  document.getElementById('headerSaveWrap').style.display = (tab === 'mark' && currentStudents.length > 0) ? '' : 'none';
}

function onMarkClassChange() {
  const sel = document.getElementById('mClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  document.getElementById('mGroupWrap').style.display = num >= EMS.groupFrom ? '' : 'none';
  if (num < EMS.groupFrom) document.getElementById('mGroup').value = '';
}

let markLoadTimer = null;
function onMarkSelectorChange() {
  const s = document.getElementById('mSession').value;
  const c = document.getElementById('mClass').value;
  const d = document.getElementById('mDate').value;
  if (s && c && d) {
    clearTimeout(markLoadTimer);
    markLoadTimer = setTimeout(loadAttendance, 100);
  }
}

// ── Report tab — class change ────────────────────────────────────
function onReportClassChange() {
  const sel = document.getElementById('rClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset.num || '0');
  document.getElementById('rGroupWrap').style.display = num >= EMS.groupFrom ? '' : 'none';
  if (num < EMS.groupFrom) document.getElementById('rGroup').value = '';
}

let reportLoadTimer = null;
function onReportChange() {
  const s = document.getElementById('rSession').value;
  const c = document.getElementById('rClass').value;
  if (s && c) {
    clearTimeout(reportLoadTimer);
    reportLoadTimer = setTimeout(loadReport, 100);
  }
}

// ── LOAD ATTENDANCE ──────────────────────────────────────────────
async function loadAttendance() {
  const sessionId = document.getElementById('mSession').value;
  const classId   = document.getElementById('mClass').value;
  const groupId   = document.getElementById('mGroup')?.value || '';
  const date      = document.getElementById('mDate').value;

  if (!sessionId || !classId || !date) {
    showToast('warning','Required','Please select session, class and date.');
    return;
  }

  document.getElementById('markContent').innerHTML =
    '<div class="att-placeholder"><i class="fas fa-spinner spin" style="font-size:36px"></i>' +
    '<h3 style="margin-top:12px;font-weight:500">Loading students…</h3></div>';
  document.getElementById('headerSaveWrap').style.display = 'none';
  hasUnsaved = false;

  const res = await ajax({
    action:     'fetch_students',
    session_id: sessionId,
    class_id:   classId,
    group_id:   groupId,
    att_date:   date,
  });

  if (!res.ok) { showToast('danger','Error',res.msg); return; }
  if (res.students.length === 0) {
    document.getElementById('markContent').innerHTML =
      '<div class="att-placeholder"><i class="fas fa-user-slash"></i>' +
      '<h3>No students found</h3>' +
      '<p>No active students enrolled in this class for the selected session.' +
      ' Check <a href="' + BASE_JS + '/admin/students" style="color:var(--primary);font-weight:600">Students</a> page.</p></div>';
    return;
  }

  currentStudents = res.students;

  // Update calendar context
  calContext = { sessionId: parseInt(sessionId), classId: parseInt(classId) };
  document.getElementById('calendarWrap').style.display = '';
  loadCalendarMonth(calYear, calMonth);

  renderMarkGrid(res, date);
  document.getElementById('headerSaveWrap').style.display = '';
}

// ── Render mark grid ─────────────────────────────────────────────
function renderMarkGrid(res, date) {
  const students      = res.students;
  const alreadyMarked = res.already_marked;
  const isFriday      = res.is_holiday;
  const dayName       = res.day_name;

  // Format display date
  const dObj = new Date(date + 'T00:00:00');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const dateDisp = dObj.getDate() + ' ' + months[dObj.getMonth()] + ' ' + dObj.getFullYear();

  let html = '';

  // Friday warning
  if (isFriday) {
    html += '<div class="alert alert-warning" style="margin-bottom:14px">' +
      '<i class="fas fa-triangle-exclamation" style="margin-top:4px"></i>' +
      '<div><strong>Friday is a weekly holiday.</strong> You can still mark attendance if school was open on this day.</div>' +
    '</div>';
  }

  // Already marked / not yet banner
  html += '<div class="marked-banner ' + (alreadyMarked ? 'marked' : 'unmarked') + '" style="margin-bottom:14px">' +
    '<i class="fas ' + (alreadyMarked ? 'fa-circle-check' : 'fa-clock') + ' mb-icon"></i>' +
    '<div class="mb-text">' +
      '<strong>' + dayName + ', ' + esc(dateDisp) + ' — ' + esc(res.class_label) + '</strong>' +
      (alreadyMarked
        ? ' · Attendance already marked. You can update it below.'
        : ' · Attendance not marked yet for this date.') +
    '</div>' +
    (alreadyMarked
      ? '<div class="mb-stats">' +
          '<span class="mb-stat" style="color:var(--green)"><i class="fas fa-circle-check"></i>' + res.present_count + ' Present</span>' +
          '<span class="mb-stat" style="color:var(--red)"><i class="fas fa-circle-xmark"></i>' + res.absent_count + ' Absent</span>' +
          '<span class="mb-stat" style="color:var(--amber)"><i class="fas fa-clock"></i>' + res.late_count + ' Late</span>' +
        '</div>'
      : '') +
  '</div>';

  // Quick actions bar — search & counter on the LEFT, All P/A/L on the RIGHT
  html +=
    '<div class="att-quickbar">' +
      '<div class="att-quickbar-left">' +
        '<div class="att-search-wrap">' +
          '<i class="fas fa-magnifying-glass"></i>' +
          '<input type="text" id="attSearch" placeholder="Search student…" oninput="filterCards()" autocomplete="off">' +
        '</div>' +
        '<span id="attCounter" style="font-size:13px;font-weight:600;color:var(--text-muted);white-space:nowrap">' +
          students.length + ' students' +
        '</span>' +
      '</div>' +
      '<div class="att-quickbar-right">' +
        '<button class="btn btn-sm btn-success" onclick="markAll(\'present\')">' +
          '<i class="fas fa-circle-check"></i> All Present' +
        '</button>' +
        '<button class="btn btn-sm btn-danger"  onclick="markAll(\'absent\')">' +
          '<i class="fas fa-circle-xmark"></i> All Absent' +
        '</button>' +
        '<button class="btn btn-sm btn-ghost"   onclick="markAll(\'late\')" style="color:var(--amber);border-color:var(--amber-border)">' +
          '<i class="fas fa-clock"></i> All Late' +
        '</button>' +
      '</div>' +
    '</div>';

  // Student list — proper <table> matching students.php structure
  html += '<div class="card p-0 mb-0"><div class="att-table-wrap"><table class="att-table" id="attGrid">';
  html +=
    '<thead><tr>' +
      '<th style="width:90px"></th>' +
      '<th>Name</th>' +
      '<th>Roll</th>' +
      '<th>Student ID</th>' +
      '<th style="width:140px">Action</th>' +
    '</tr></thead><tbody>';

  students.forEach(s => {
    const eid       = s.enrollment_id;
    const rawStatus = s.attendance_id ? (s.att_status || 'present') : 'none';
    const photo     = s.photo_path ? BASE_JS + '/' + s.photo_path : (s.gender === 'female' ? AVT_F : AVT_M);
    const roll      = s.roll_number ? esc(s.roll_number) : '—';

    html +=
      '<tr class="att-card status-' + rawStatus + '" id="ac-' + eid + '" data-name="' + esc(s.full_name).toLowerCase() + '">' +
        '<td><img class="att-photo" src="' + photo + '" alt="" onerror="this.src=\'' + (s.gender==='female'?AVT_F:AVT_M) + '\'"></td>' +
        '<td>' +
          '<span class="att-student-name">' + esc(s.full_name) + '</span>' +
          '<span class="att-roll-num" style="display:none"></span>' + // hidden — roll has its own column
        '</td>' +
        '<td><span style="font-size:13px;color:var(--text-muted)">' + roll + '</span></td>' +
        '<td><span class="att-student-id">' + esc(s.student_id) + '</span></td>' +
        '<td>' +
          '<div class="att-btn-group">' +
            '<button class="att-btn btn-p' + (rawStatus==='present'?' sel':'') + '" ' +
              'onclick="setStatus(' + eid + ',\'present\')" title="Present">' +
              '<span class="btn-letter">P</span>' +
              '<span class="btn-word">Present</span>' +
            '</button>' +
            '<button class="att-btn btn-a' + (rawStatus==='absent'?' sel':'') + '" ' +
              'onclick="setStatus(' + eid + ',\'absent\')" title="Absent">' +
              '<span class="btn-letter">A</span>' +
              '<span class="btn-word">Absent</span>' +
            '</button>' +
            '<button class="att-btn btn-l' + (rawStatus==='late'?' sel':'') + '" ' +
              'onclick="setStatus(' + eid + ',\'late\')" title="Late">' +
              '<span class="btn-letter">L</span>' +
              '<span class="btn-word">Late</span>' +
            '</button>' +
          '</div>' +
        '</td>' +
      '</tr>';
  });

  html += '</tbody></table></div></div>';

  // Save bar
  html +=
    '<div class="att-save-bar">' +
      '<span class="att-save-note">' +
        '<i class="fas fa-shield-halved"></i> Saves securely for ' + esc(dateDisp) +
      '</span>' +
      '<div id="saveCounter" class="att-save-note" style="margin-left:auto">' +
        '<i class="fas fa-circle-info"></i> ' +
        '<span id="saveCountTxt">All set as Present by default</span>' +
      '</div>' +
      '<button class="btn btn-primary btn-lg" onclick="saveAttendance()" id="saveBtn">' +
        '<i class="fas fa-check"></i> ' + (alreadyMarked ? 'Update Attendance' : 'Save Attendance') +
      '</button>' +
    '</div>';

  document.getElementById('markContent').innerHTML = html;
  updateSaveCounter();
}

// ── Set single student status ────────────────────────────────────
function setStatus(eid, status) {
  const card = document.getElementById('ac-' + eid);
  if (!card) return;

  card.className = 'att-card status-' + status;
  card.querySelectorAll('.att-btn').forEach(btn => btn.classList.remove('sel'));
  const map = { present: 'btn-p', absent: 'btn-a', late: 'btn-l' };
  card.querySelector('.' + map[status])?.classList.add('sel');

  hasUnsaved = true;
  updateSaveCounter();
}

// ── Mark all ─────────────────────────────────────────────────────
function markAll(status) {
  currentStudents.forEach(s => setStatus(s.enrollment_id, status));
}

// ── Update save counter ──────────────────────────────────────────
function updateSaveCounter() {
  let p=0, a=0, l=0, n=0;
  currentStudents.forEach(s => {
    const card = document.getElementById('ac-' + s.enrollment_id);
    if (!card) return;
    if (card.classList.contains('status-present'))     p++;
    else if (card.classList.contains('status-absent')) a++;
    else if (card.classList.contains('status-late'))   l++;
    else n++;
  });
  const el = document.getElementById('saveCountTxt');
  if (el) {
    let txt = 'Present: ' + p + '  ·  Absent: ' + a + '  ·  Late: ' + l;
    if (n > 0) txt += '  ·  <span style="color:var(--amber);font-weight:700">' + n + ' not marked</span>';
    el.innerHTML = txt;
  }
}

// ── Filter cards by search ───────────────────────────────────────
function filterCards() {
  const q = (document.getElementById('attSearch')?.value || '').toLowerCase().trim();
  let shown = 0;
  document.querySelectorAll('#attGrid .att-card').forEach(row => {
    const name = row.dataset.name || '';
    const vis  = !q || name.includes(q);
    row.style.display = vis ? '' : 'none';
    if (vis) shown++;
  });
  const c = document.getElementById('attCounter');
  if (c) c.textContent = shown + ' student' + (shown!==1?'s':'');
}

// ── SAVE ATTENDANCE ──────────────────────────────────────────────
async function saveAttendance() {
  const sessionId = document.getElementById('mSession').value;
  const classId   = document.getElementById('mClass').value;
  const date      = document.getElementById('mDate').value;

  if (!sessionId || !classId || !date || currentStudents.length === 0) {
    showToast('warning','Not Ready','Please load students first.');
    return;
  }

  // Collect all statuses from DOM
  // Collect statuses — skip status-none (unmarked)
  const records = [];
  let unmarked = 0;
  currentStudents.forEach(s => {
    const card = document.getElementById('ac-' + s.enrollment_id);
    if (!card) return;
    if (card.classList.contains('status-none')) { unmarked++; return; }
    let status = 'present';
    if (card.classList.contains('status-absent'))    status = 'absent';
    else if (card.classList.contains('status-late')) status = 'late';
    records.push({ enrollment_id: s.enrollment_id, status });
  });

  if (records.length === 0) {
    showToast('warning','Nothing to save','Please mark at least one student before saving.');
    return;
  }
  if (unmarked > 0) {
    const go = confirm(unmarked + ' student(s) have no status selected and will be skipped. Continue saving the rest?');
    if (!go) return;
  }

  const saveBtn    = document.getElementById('saveBtn');
  const headerBtn  = document.getElementById('headerSaveBtn');
  if (saveBtn)   { saveBtn.innerHTML   = '<i class="fas fa-spinner spin"></i> Saving…'; saveBtn.disabled = true; }
  if (headerBtn) { headerBtn.disabled = true; }

  const res = await ajax({
    action:     'save_attendance',
    session_id: sessionId,
    class_id:   classId,
    att_date:   date,
    records:    JSON.stringify(records),
  });

  if (saveBtn)   { saveBtn.innerHTML = '<i class="fas fa-check"></i> Update Attendance'; saveBtn.disabled = false; }
  if (headerBtn) { headerBtn.disabled = false; }

  if (!res.ok) { showToast('danger','Error',res.msg); return; }

  hasUnsaved = false;
  showToast('success','Saved!',res.msg);

  // Refresh calendar for this month
  loadCalendarMonth(calYear, calMonth);

  // Reload to show updated banner
  await loadAttendance();
}

// ── CALENDAR ─────────────────────────────────────────────────────
const DAY_NAMES = ['Sat','Sun','Mon','Tue','Wed','Thu','Fri'];
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

async function loadCalendarMonth(year, month) {
  if (!calContext.sessionId || !calContext.classId) return;

  const monthStr = year + '-' + String(month+1).padStart(2,'0');
  const res = await ajax({
    action:     'fetch_date_status',
    session_id: calContext.sessionId,
    class_id:   calContext.classId,
    month:      monthStr,
  });

  if (!res.ok) return;

  // Index by date
  markedDates = {};
  (res.dates || []).forEach(d => { markedDates[d.att_date] = d; });

  renderCalendar(year, month);
}

function renderCalendar(year, month) {
  calYear  = year;
  calMonth = month;
  document.getElementById('calTitle').textContent = MONTH_NAMES[month] + ' ' + year;

  // First day of month — Bangladesh week starts Saturday (day 6 in JS)
  const firstDay = new Date(year, month, 1);
  // JS day: 0=Sun,1=Mon,...,6=Sat. We want 0=Sat, so shift
  let startOffset = (firstDay.getDay() + 1) % 7; // 0=Sat
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const today = new Date().toISOString().slice(0,10);
  const selDate = document.getElementById('mDate')?.value || '';

  let html = '';
  // Day headers
  DAY_NAMES.forEach(d => {
    html += '<div class="cal-day-name' + (d==='Fri'?' friday':'') + '">' + d + '</div>';
  });

  // Empty cells before first day
  for (let i=0; i<startOffset; i++) html += '<div class="cal-day empty"></div>';

  // Days
  for (let d=1; d<=daysInMonth; d++) {
    const dateStr = year + '-' + String(month+1).padStart(2,'0') + '-' + String(d).padStart(2,'0');
    const dayOfWeek = (new Date(year, month, d).getDay() + 1) % 7;
    const isFri     = dayOfWeek === 6;
    const isToday   = dateStr === today;
    const isSel     = dateStr === selDate;
    const isMarked  = !!markedDates[dateStr];
    const isFuture  = dateStr > today;

    let cls = 'cal-day';
    if (isFri)    cls += ' friday';
    if (isToday)  cls += ' today';
    if (isSel)    cls += ' selected';
    else if (isMarked) cls += ' marked-day';
    if (isFuture) cls += ' future';

    const md = markedDates[dateStr];
    const tip = md ? 'Present: ' + md.present_count + ' / Total: ' + md.total : (isFuture ? 'Future date' : 'Not marked');

    html += '<div class="' + cls + '" ' +
      (!isFuture ? 'onclick="pickCalDate(\'' + dateStr + '\')" ' : '') +
      'title="' + tip + '">' +
      d +
      (isMarked ? '<span class="cal-dot"></span>' : '') +
      '</div>';
  }

  document.getElementById('calGrid').innerHTML = html;
}

function calNav(dir) {
  calMonth += dir;
  if (calMonth > 11) { calMonth = 0;  calYear++; }
  if (calMonth <  0) { calMonth = 11; calYear--; }
  loadCalendarMonth(calYear, calMonth);
}

function pickCalDate(date) {
  document.getElementById('mDate').value = date;
  loadAttendance();
}

// ── REPORT TAB ────────────────────────────────────────────────────
async function loadReport() {
  const sessionId = document.getElementById('rSession').value;
  const classId   = document.getElementById('rClass').value;
  const groupId   = document.getElementById('rGroup')?.value || '';

  if (!sessionId || !classId) { showToast('warning','Required','Please select session and class.'); return; }

  document.getElementById('reportContent').innerHTML =
    '<div class="att-placeholder"><i class="fas fa-spinner spin" style="font-size:36px"></i>' +
    '<h3 style="margin-top:12px;font-weight:500">Loading report…</h3></div>';

  const res = await ajax({
    action:     'fetch_report',
    session_id: sessionId,
    class_id:   classId,
    group_id:   groupId,
  });

  if (!res.ok) { showToast('danger','Error',res.msg); return; }
  renderReport(res);
}

function renderReport(res) {
  const students  = res.students || [];
  const totalDays = res.total_days || 0;
  const lastDate  = res.last_date;
  const avgPct    = res.class_avg_pct || 0;

  if (students.length === 0 || totalDays === 0) {
    document.getElementById('reportContent').innerHTML =
      '<div class="att-placeholder"><i class="fas fa-calendar-xmark"></i>' +
      '<h3>No attendance data</h3>' +
      '<p>No attendance has been marked for this class yet. Start by marking attendance in the <strong>Mark / Update</strong> tab.</p></div>';
    return;
  }

  const lastDateFmt = lastDate ? (function() {
    const p = lastDate.split('-');
    const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return p[2] + ' ' + m[+p[1]-1] + ' ' + p[0];
  })() : '—';

  const totalPresent = students.reduce((s,r) => s + parseInt(r.present_days||0) + parseInt(r.late_days||0), 0);
  const totalAbsent  = students.reduce((s,r) => s + parseInt(r.absent_days||0), 0);
  const totalLate    = students.reduce((s,r) => s + parseInt(r.late_days||0), 0);

  // Stat cards
  let html =
    '<div class="rpt-stats">' +
      '<div class="rpt-stat">' +
        '<div class="rpt-stat-icon si-blue"><i class="fas fa-calendar-days"></i></div>' +
        '<div><div class="rpt-stat-val">' + totalDays + '</div><div class="rpt-stat-lbl">Days Marked</div></div>' +
      '</div>' +
      '<div class="rpt-stat">' +
        '<div class="rpt-stat-icon si-green"><i class="fas fa-circle-check"></i></div>' +
        '<div><div class="rpt-stat-val">' + totalPresent + '</div><div class="rpt-stat-lbl">Total Present</div></div>' +
      '</div>' +
      '<div class="rpt-stat">' +
        '<div class="rpt-stat-icon si-red"><i class="fas fa-circle-xmark"></i></div>' +
        '<div><div class="rpt-stat-val">' + totalAbsent + '</div><div class="rpt-stat-lbl">Total Absent</div></div>' +
      '</div>' +
      '<div class="rpt-stat">' +
        '<div class="rpt-stat-icon si-amber"><i class="fas fa-chart-line"></i></div>' +
        '<div><div class="rpt-stat-val">' + avgPct + '%</div><div class="rpt-stat-lbl">Class Average</div></div>' +
      '</div>' +
    '</div>';

  // Context bar
  html +=
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:8px">' +
      '<div style="font-size:13px;color:var(--text-muted)">' +
        '<strong>' + students.length + '</strong> students &nbsp;·&nbsp; ' +
        '<strong>' + totalDays + '</strong> school days marked &nbsp;·&nbsp; ' +
        'Last marked: <strong>' + esc(lastDateFmt) + '</strong>' +
      '</div>' +
    '</div>';

  // Table
  html += '<div class="card p-0"><div class="rpt-table-wrap"><table class="rpt-table">' +
    '<thead><tr>' +
      '<th style="width:90px"></th>' +
      '<th>Student</th>' +
      '<th>ID</th>' +
      '<th style="text-align:center">Present</th>' +
      '<th style="text-align:center">Absent</th>' +
      '<th style="text-align:center">Late</th>' +
      '<th>Attendance %</th>' +
    '</tr></thead><tbody>';

  students.forEach(s => {
    const p   = parseInt(s.present_days || 0);
    const a   = parseInt(s.absent_days  || 0);
    const l   = parseInt(s.late_days    || 0);
    const tot = parseInt(s.total_marked || 0);
    const pct = tot > 0 ? Math.round((p + l) / tot * 100) : 0;
    const pctColor = pct >= 75 ? 'var(--green)' : (pct >= 50 ? 'var(--amber)' : 'var(--red)');
    const photo = s.photo_path ? BASE_JS + '/' + s.photo_path : (s.gender === 'female' ? AVT_F : AVT_M);

    html +=
      '<tr>' +
        '<td><img class="rpt-photo" src="' + photo + '" alt="" onerror="this.src=\'' + (s.gender==='female'?AVT_F:AVT_M) + '\'"></td>' +
        '<td><div class="rpt-name">' + esc(s.full_name) + '</div>' +
             (s.roll_number ? '<div style="font-size:12px;color:var(--text-muted)">Roll ' + esc(s.roll_number) + '</div>' : '') + '</td>' +
        '<td><span class="rpt-id">' + esc(s.student_id) + '</span></td>' +
        '<td style="text-align:center;font-weight:700;color:var(--green)">' + p + '</td>' +
        '<td style="text-align:center;font-weight:700;color:var(--red)">'   + a + '</td>' +
        '<td style="text-align:center;font-weight:700;color:var(--amber)">' + l + '</td>' +
        '<td>' +
          '<div class="pct-bar-wrap">' +
            '<div class="pct-bar-track">' +
              '<div class="pct-bar-fill" style="width:' + pct + '%;background:' + pctColor + '"></div>' +
            '</div>' +
            '<div class="pct-val" style="color:' + pctColor + '">' + pct + '%</div>' +
          '</div>' +
          (pct < 75 ? '<div style="font-size:10.5px;color:var(--red);margin-top:2px"><i class="fas fa-triangle-exclamation"></i> Low attendance</div>' : '') +
        '</td>' +
      '</tr>';
  });

  html += '</tbody></table></div></div>';

  document.getElementById('reportContent').innerHTML = html;
}

// ── Init ─────────────────────────────────────────────────────────
onMarkSelectorChange();
onReportChange();

// Warn on leave if unsaved
window.addEventListener('beforeunload', function(e) {
  if (hasUnsaved) { e.preventDefault(); e.returnValue = ''; }
});
