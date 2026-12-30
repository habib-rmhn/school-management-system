/* EMS admin - seat plan page */
const AJAX = EMS.base + '/admin/ajax/seat-plan';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const roomDialog = $('roomDialog'), editRoomDialog = $('editRoomDialog');

let exams  = [];          // exams of the chosen session
let picked = new Set();   // exam ids chosen in step 1
let rooms  = [];          // room tiles of step 2
let chosenRooms = new Set();
let need   = 0;
let plan   = null;        // saved plan shown in step 3
let step   = 1;
let openRoom = null;      // room id shown in the students window
let editRoom = 0;
let busy = false;

async function ajax(action, data) {
  const fd = new FormData();
  fd.append('csrf_token', $('csrfToken').value);
  fd.append('action', action);
  Object.entries(data || {}).forEach(([k, v]) => fd.append(k, v));
  const r = await (await fetch(AJAX, { method: 'POST', body: fd })).json();
  if (r.csrf) $('csrfToken').value = r.csrf;
  if (!r.ok) showToast('danger', 'Not done', r.msg);
  return r;
}
const examIds = () => [...picked].join(',');
const fmtDay = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
const className = (e) => e.class_label + (e.group_name ? ' (' + e.group_name + ')' : '');

/* ── Steps ─────────────────────────────────────────────────────── */
async function goStep(n) {
  if (n > 1 && !picked.size) { showToast('warning', 'Choose a class', 'Tap at least one class first.'); return; }
  if (n === 3 && !(await loadPlan())) return;
  if (n === 2 && !(await loadRooms())) return;
  step = n;
  [1, 2, 3].forEach(i => { $('step' + i).hidden = i !== n; });
  document.querySelectorAll('#spSteps button').forEach((b, i) => {
    b.classList.toggle('on', i + 1 === n);
    if (i + 1 === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  renderBar();
  window.scrollTo({ top: 0 });
}

function renderBar() {
  const bar = $('spBar');
  bar.hidden = step === 3 || (step === 1 && !picked.size);
  if (bar.hidden) return;
  if (step === 1) {
    const list = exams.filter(e => picked.has(+e.exam_id));
    const total = list.reduce((n, e) => n + +e.students, 0);
    const done = list.every(e => +e.seated > 0);
    $('barText').innerHTML = `<strong>${list.length} class${list.length > 1 ? 'es' : ''}</strong>, ${total} students`;
    $('barBtns').innerHTML = (done ? '<button class="btn btn-outline btn-lg" onclick="goStep(3)">See seat plan</button>' : '') +
      '<button class="btn btn-primary btn-lg" onclick="goStep(2)">Next: rooms <i class="fas fa-arrow-right"></i></button>';
  } else {
    const free = freeSeats(), enough = free >= need;
    $('barText').innerHTML = enough
      ? `<span class="text-success"><i class="fas fa-circle-check"></i> <strong>Enough seats</strong></span>`
      : `<span class="text-danger"><i class="fas fa-circle-exclamation"></i> <strong>${need - free} more seats needed</strong></span>`;
    $('barBtns').innerHTML = `<button class="btn btn-success btn-lg" id="makeBtn" onclick="makePlan()" ${enough && !busy ? '' : 'disabled'}>
      <i class="fas fa-chair"></i> Make seat plan</button>`;
  }
}

/* ── Step 1: classes ───────────────────────────────────────────── */
async function loadExams() {
  picked.clear();
  const r = await ajax('fetch_exams', { session_id: $('spSession').value });
  exams = r.exams || [];
  renderExams();
  goStep(1);
}

function renderExams() {
  if (!exams.length) {
    $('examList').innerHTML = `<div class="card empty-state"><i class="fas fa-file-circle-plus"></i>
      <p>There are no exams in this session yet.</p><p><a class="btn btn-primary" href="${EMS.base}/admin/exams">Create an exam</a></p></div>`;
    return;
  }
  const groups = {};
  exams.forEach(e => (groups[e.exam_name] = groups[e.exam_name] || []).push(e));
  const finished = (list) => list.every(e => e.status === 'published');
  const block = ([name, list]) => {
    const dates = list.map(e => e.first_date).filter(Boolean).sort(), last = list.map(e => e.last_date).filter(Boolean).sort().pop();
    return `<div class="card sp-exam">
      <div class="card-header">
        <div><div class="card-title">${esc(name)}</div>
          <div class="sp-help">${dates.length ? fmtDay(dates[0]) + ' to ' + fmtDay(last) : 'No exam dates yet'}</div></div>
        <button type="button" class="btn btn-outline" onclick="pickAll(${EMS.arg(name).replace(/"/g, '&quot;')})">Choose all</button>
      </div>
      <div class="sp-classes">${list.map(classTile).join('')}</div>
    </div>`;
  };
  const now = Object.entries(groups).filter(([, l]) => !finished(l)), old = Object.entries(groups).filter(([, l]) => finished(l));
  $('examList').innerHTML = now.map(block).join('') +
    (old.length ? `<details class="sp-old" ${now.length ? '' : 'open'}><summary>Finished exams (${old.length})</summary>${old.map(block).join('')}</details>` : '');
}

function classTile(e) {
  const on = picked.has(+e.exam_id), seated = +e.seated > 0;
  return `<button type="button" class="sp-class ${on ? 'on' : ''}" aria-pressed="${on}" data-exam="${e.exam_id}" onclick="pick(${e.exam_id})">
    <span class="sp-tick"><i class="fas fa-check"></i></span>
    <span class="sp-class-name">${esc(className(e))}</span>
    <span class="sp-class-info">${e.students} students</span>
    ${seated ? `<span class="badge badge-green"><i class="fas fa-check"></i> Plan ready, ${e.rooms} room${+e.rooms > 1 ? 's' : ''}</span>`
             : '<span class="badge badge-gray">No plan yet</span>'}
  </button>`;
}

/* Only classes of the same exam are seated together. */
function pick(id) {
  const e = exams.find(x => +x.exam_id === id);
  if (picked.has(id)) picked.delete(id);
  else {
    [...picked].forEach(p => { if (exams.find(x => +x.exam_id === p).exam_name !== e.exam_name) picked.delete(p); });
    picked.add(id);
  }
  refreshPicks();
}
function pickAll(name) {
  const ids = exams.filter(e => e.exam_name === name).map(e => +e.exam_id);
  const all = ids.every(i => picked.has(i));
  picked = new Set(all ? [] : ids);
  refreshPicks();
}
function refreshPicks() {
  document.querySelectorAll('.sp-class').forEach(t => {
    const on = picked.has(+t.dataset.exam);
    t.classList.toggle('on', on); t.setAttribute('aria-pressed', on);
  });
  renderBar();
}

/* ── Step 2: rooms ─────────────────────────────────────────────── */
async function loadRooms(keep) {
  const r = await ajax('prepare', { exam_ids: examIds() });
  if (!r.ok) return false;
  rooms = r.rooms; need = r.need;
  $('mixBox').hidden = r.classes < 2;
  if (r.classes < 2) $('optMix').checked = false;
  if (keep) chosenRooms = new Set([...chosenRooms].filter(id => rooms.some(x => x.room_id === id)));
  else {
    chosenRooms = new Set(rooms.filter(x => x.chosen).map(x => x.room_id));
    if (freeSeats() < need) suggestRooms(true);
  }
  $('needBox').dataset.undated = r.undated;
  renderRooms();
  return true;
}
const freeSeats = () => rooms.filter(r => chosenRooms.has(r.room_id)).reduce((n, r) => n + r.free, 0);

/* Takes rooms in order until everyone fits. */
function suggestRooms(silent) {
  chosenRooms.clear();
  let n = 0;
  for (const r of rooms) { if (n >= need) break; if (r.free > 0) { chosenRooms.add(r.room_id); n += r.free; } }
  if (silent !== true) {
    renderRooms();
    if (n < need) showToast('warning', 'Not enough rooms', `All rooms together have ${n} free seats, but ${need} are needed. Please add a room.`);
  }
}

function renderRooms() {
  const free = freeSeats(), pct = need ? Math.min(100, Math.round(free / need * 100)) : 100, undated = +$('needBox').dataset.undated;
  const list = exams.filter(e => picked.has(+e.exam_id));
  $('needBox').innerHTML = `
    <div class="sp-need-row"><span>${esc(list.map(className).join(', '))}</span></div>
    <div class="sp-need-row"><strong>${need} seats needed</strong><strong class="${free >= need ? 'text-success' : 'text-danger'}">${free} seats chosen</strong></div>
    <div class="sp-meter"><div style="width:${pct}%" class="${free >= need ? 'ok' : ''}"></div></div>
    ${undated ? `<div class="alert alert-warning"><i class="fas fa-calendar-xmark"></i><span>${undated} subject${undated > 1 ? 's have' : ' has'} no date or time yet.
      Please set them on the <a href="${EMS.base}/admin/exams">Exams page</a> first, so that two exams never use the same seat at the same time.</span></div>` : ''}`;
  $('roomTiles').innerHTML = rooms.map(r => {
    const on = chosenRooms.has(r.room_id), full = r.free === 0;
    return `<div class="sp-room ${on ? 'on' : ''} ${full ? 'full' : ''}">
      <button type="button" class="sp-room-main" aria-pressed="${on}" ${full ? 'disabled' : ''} onclick="toggleRoom(${r.room_id})">
        <span class="sp-tick"><i class="fas fa-check"></i></span>
        <span class="sp-room-name">${esc(r.room_number)}</span>
        <span class="sp-room-free">${full ? 'Full' : r.free + ' free seats'}</span>
        <span class="sp-room-note">${r.shared_with.length ? 'Also used by ' + esc(r.shared_with.join(', ')) : esc(r.description || '')}</span>
      </button>
      <button type="button" class="sp-room-edit" aria-label="Change ${esc(r.room_number)}" onclick="openRoomForm(${r.room_id})"><i class="fas fa-pen"></i></button>
    </div>`;
  }).join('') + `<button type="button" class="sp-room sp-room-add" onclick="openRoomForm(0)"><i class="fas fa-plus"></i> Add room</button>`;
  renderBar();
}
function toggleRoom(id) {
  if (chosenRooms.has(id)) chosenRooms.delete(id); else chosenRooms.add(id);
  renderRooms();
}

function openRoomForm(id) {
  const r = rooms.find(x => x.room_id === id);
  editRoom = id;
  $('erTitle').textContent = r ? 'Change ' + r.room_number : 'Add room';
  $('erName').value = r ? r.room_number : '';
  $('erCap').value  = r ? r.capacity : 30;
  $('erDesc').value = r ? r.description || '' : '';
  $('erDelete').hidden = !r;
  editRoomDialog.showModal();
}
async function saveRoom(ev) {
  ev.preventDefault();
  $('erSave').disabled = true;
  const r = await ajax('save_room', { room_id: editRoom, room_number: $('erName').value, capacity: $('erCap').value, description: $('erDesc').value });
  $('erSave').disabled = false;
  if (!r.ok) return;
  editRoomDialog.close();
  if (!editRoom) chosenRooms.add(r.room_id);
  await loadRooms(true);
  showToast('success', 'Saved', r.msg);
}
function deleteRoom() {
  editRoomDialog.close();
  window.openModal({ icon: 'fa-trash', iconClass: 'icon-danger', title: 'Remove this room?', subtitle: $('erName').value,
    body: 'It will no longer appear in the list of rooms.', confirmLabel: 'Remove', confirmClass: 'btn-danger',
    onConfirm: async () => {
      const r = await ajax('delete_room', { room_id: editRoom });
      if (r.ok) { showToast('success', 'Removed', r.msg); loadRooms(true); }
    } });
}

function makePlan() {
  const ready = exams.some(e => picked.has(+e.exam_id) && +e.seated > 0);
  if (!ready) { sendPlan(); return; }
  window.openModal({ icon: 'fa-rotate-right', iconClass: 'icon-warning', title: 'Replace the old seat plan?',
    body: 'These classes already have a seat plan. Students may get another room.', confirmLabel: 'Yes, make a new plan', onConfirm: sendPlan });
}
async function sendPlan() {
  busy = true; renderBar();
  $('makeBtn').innerHTML = '<i class="fas fa-spinner spin"></i> Please wait…';
  const r = await ajax('make_plan', {
    exam_ids: examIds(), room_ids: rooms.filter(x => chosenRooms.has(x.room_id)).map(x => x.room_id).join(','),
    order: document.querySelector('[name=order]:checked').value,
    same_room: document.querySelector('[name=same]:checked').value, mix: $('optMix').checked ? 1 : 0,
  });
  busy = false; renderBar();
  if (!r.ok) return;
  exams.forEach(e => { if (picked.has(+e.exam_id)) { e.seated = e.students; e.rooms = r.plan.rooms.length; } });
  renderExams();
  showPlan(r);
  goStep(3);
  showToast('success', 'Seat plan ready', r.msg);
}

/* ── Step 3: the plan ──────────────────────────────────────────── */
async function loadPlan() {
  const r = await ajax('get_plan', { exam_ids: examIds() });
  if (!r.ok) return false;
  if (!r.plan.rooms.length) { showToast('info', 'No plan yet', 'Choose the rooms first, then make the plan.'); return false; }
  showPlan(r);
  return true;
}

function showPlan(r) {
  plan = r.plan;
  const p = plan, day = $('planDay').value;
  $('planTitle').textContent = r.exams[0].exam_name;
  $('planSub').textContent = r.exams.map(e => e.title).join(', ') + '. ' + (p.total - p.unseated.length) + ' students in ' + p.rooms.length + ' rooms.';
  $('planDay').innerHTML = '<option value="">All exam days</option>' +
    Object.keys(r.days).map(d => `<option value="${d}">${fmtDay(d)}</option>`).join('');
  $('planDay').value = r.days[day] ? day : '';

  $('planAlerts').innerHTML = (p.unseated.length ? `<div class="alert alert-warning sp-alert"><i class="fas fa-user-clock"></i>
      <div><strong>${p.unseated.length} student${p.unseated.length > 1 ? 's have' : ' has'} no seat:</strong> ${esc(p.unseated.slice(0, 5).map(s => s.name).join(', '))}${p.unseated.length > 5 ? '…' : ''}</div>
      <button class="btn btn-primary" onclick="change('seat_missing')">Give them a seat</button></div>` : '') +
    (p.excluded.length ? `<details class="card sp-excluded"><summary>${p.excluded.length} student${p.excluded.length > 1 ? 's do' : ' does'} not take this exam</summary>
      ${p.excluded.map(s => `<div class="sp-student"><div><strong>${esc(s.name)}</strong><span>${esc(s.title)}, roll ${esc(s.roll || '-')}</span></div>
        <button class="btn btn-outline" onclick="change('set_excluded',{enrollment_id:${s.enrollment_id},excluded:0})">Takes it again</button></div>`).join('')}</details>` : '');

  $('planRooms').innerHTML = p.rooms.map(x => `<article class="card sp-plan-room">
      <div class="sp-plan-head"><h3>${esc(x.room_number)}</h3><span class="badge badge-blue">${x.students.length} students</span></div>
      ${x.description ? `<p class="sp-help">${esc(x.description)}</p>` : ''}
      <ul>${x.groups.map(g => `<li><strong>${esc(g.title)}</strong><span>Roll ${esc(g.rolls || '-')}</span></li>`).join('')}</ul>
      <div class="sp-plan-btns">
        <button class="btn btn-outline" onclick="showRoom(${x.room_id})"><i class="fas fa-users"></i> Students</button>
        <a class="btn btn-outline" data-print="door" data-room="${x.room_id}"><i class="fas fa-print"></i> Door list</a>
      </div></article>`).join('');
  updatePrintLinks();
  if (roomDialog.open) renderRoomStudents();
}

function updatePrintLinks() {
  $('printBar').innerHTML = [['notice', 'fa-bullhorn', 'Notice board'], ['door', 'fa-door-open', 'All door lists'], ['attendance', 'fa-signature', 'Attendance sheets']]
    .map(([t, i, l]) => `<a class="btn btn-primary" data-print="${t}"><i class="fas ${i}"></i> ${l}</a>`).join('');
  document.querySelectorAll('[data-print]').forEach(a => {
    a.target = '_blank';
    a.href = EMS.base + '/admin/pdf/seat-plan?' + new URLSearchParams({ type: a.dataset.print, exam_ids: examIds(), date: $('planDay').value, room_id: a.dataset.room || '' });
  });
}

function showRoom(id) {
  openRoom = id;
  $('rdSearch').value = '';
  renderRoomStudents();
  roomDialog.showModal();
}
function renderRoomStudents() {
  const r = plan.rooms.find(x => x.room_id === openRoom);
  if (!r) { roomDialog.close(); return; }
  const q = $('rdSearch').value.trim().toLowerCase();
  $('rdTitle').textContent = r.room_number;
  $('rdSub').textContent = r.students.length + ' students';
  const list = r.students.filter(s => !q || s.name.toLowerCase().includes(q) || String(s.roll) === q || s.student_id.includes(q));
  $('rdList').innerHTML = list.map(s => `<div class="sp-student">
      <b class="sp-seat" title="Seat">${s.seat}</b>
      <div><strong>${esc(s.name)}</strong><span>${esc(s.title)}, roll ${esc(s.roll || '-')}</span></div>
      <button class="btn btn-outline" onclick="moveStudent(${s.enrollment_id})">Move</button>
      <button class="btn btn-ghost" onclick="excludeStudent(${s.enrollment_id})">Not taking exam</button>
    </div>`).join('') || '<div class="empty-state"><p>No student found.</p></div>';
}
const findStudent = (id) => plan.rooms.flatMap(r => r.students).find(s => s.enrollment_id === id);

async function moveStudent(id) {
  const s = findStudent(id);
  const r = await ajax('prepare', { exam_ids: examIds() });
  if (!r.ok) return;
  roomDialog.close();
  window.openModal({ icon: 'fa-right-left', title: 'Move to which room?', subtitle: s.name,
    body: `<select id="mvRoom" class="form-control" aria-label="Room">${r.rooms.filter(x => x.room_id !== openRoom).map(x => `<option value="${x.room_id}">${esc(x.room_number)}</option>`).join('')}</select>`,
    confirmLabel: 'Move', onConfirm: () => change('move_student', { enrollment_id: id, room_id: $('mvRoom').value }) });
}
function excludeStudent(id) {
  const s = findStudent(id);
  roomDialog.close();
  window.openModal({ icon: 'fa-user-slash', iconClass: 'icon-warning', title: 'Not taking this exam?', subtitle: s.name,
    body: 'The seat becomes free and the student gets no admit card. You can change this later.', confirmLabel: 'Yes',
    onConfirm: () => change('set_excluded', { enrollment_id: id, excluded: 1 }) });
}
async function change(action, data) {
  const r = await ajax(action, Object.assign({ exam_ids: examIds() }, data));
  if (!r.ok) return;
  showPlan(r);
  showToast('success', 'Done', r.msg);
}
function clearPlan() {
  window.openModal({ icon: 'fa-trash', iconClass: 'icon-danger', title: 'Remove this seat plan?', body: 'Students will not see a room until you make a new plan.',
    confirmLabel: 'Remove', confirmClass: 'btn-danger',
    onConfirm: async () => {
      const r = await ajax('clear_plan', { exam_ids: examIds() });
      if (r.ok) { showToast('success', 'Removed', r.msg); loadExams(); }
    } });
}

loadExams();
