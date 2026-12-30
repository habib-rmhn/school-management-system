/* EMS admin - exams page */
/* ================================================================
   EMS — Exams Page JS
   ================================================================ */
const AJAX_URL  = EMS.base + '/admin/ajax/exams';
const BASE      = EMS.base;

/* ── CSRF ── */
const getToken = ()    => document.getElementById('csrfToken').value;
const setToken = (t)   => { document.getElementById('csrfToken').value = t; };

/* ── Ajax helper ── */
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k, String(v)); });
  const r = await fetch(AJAX_URL, { method:'POST', body:fd });
  const j = await r.json();
  if (j.csrf) setToken(j.csrf);
  return j;
}

/* ── HTML escape ── */
function esc(s) {
  if (!s && s !== 0) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

/* ── Format date ── */
function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(String(d).slice(0, 10) + 'T00:00:00');
  return dt.toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
}
function fmtTime(t) {
  if (!t) return '';
  const [h,m] = t.split(':');
  const hr = parseInt(h);
  return (hr % 12 || 12) + ':' + m + ' ' + (hr >= 12 ? 'PM' : 'AM');
}

/* ================================================================
   STATE
   ================================================================ */
let exams       = [];
let statusFilter = '';
let wizardStep  = 1;
let pickedSubjects = []; // subject objects from DB for chosen class
let selSubjIds  = [];    // subject_ids selected in step 2
let subjConfigs = {};    // { subject_id: what was typed in step 3 }, kept when going back and forth
let pickerKey   = '';    // class and group the subject list was loaded for
let wizBusy     = false; // a step is still loading or saving
let activeExamDetail = null;
let subjectEditorAvailable = {}; // prefix -> array of subject master rows (for auto-fill on pick)

/* ================================================================
   LOAD EXAMS
   ================================================================ */
const pager = EMS.pager({ after: 'examsGrid', key: 'exams', sizes: [12, 24, 48], draw: () => renderExams() });
let request = 0; // number of the newest list request; older answers are ignored

async function loadExams(quiet) {
  const mine = ++request;
  const sid  = document.getElementById('fSession').value;
  const cid  = document.getElementById('fClass').value;
  if (quiet !== true) {
    pager.first(); pager.clear();
    setGrid('<div class="exam-empty"><i class="fas fa-spinner spin"></i><h3>Loading…</h3><p></p></div>');
  }
  const r = await ajax({ action:'fetch_exams', session_id:sid, class_id:cid });
  if (mine !== request) return;
  if (!r.ok) {
    setGrid(`<div class="exam-empty"><i class="fas fa-triangle-exclamation"></i><h3>Could not load the list</h3><p>${esc(r.msg)}</p><button class="btn btn-primary" onclick="loadExams()">Try again</button></div>`);
    return;
  }
  exams = r.exams || [];
  renderExams();
}

function setStatusFilter(el, status) {
  statusFilter = status;
  pager.first();
  document.querySelectorAll('.rs-stab').forEach(b => b.classList.toggle('active', b === el));
  renderExams();
}

function renderExams() {
  let list = exams;
  if (statusFilter) list = list.filter(e => e.status === statusFilter);

  // Header stats
  const total   = exams.length;
  const draft   = exams.filter(e => e.status === 'draft').length;
  const ongoing = exams.filter(e => e.status === 'ongoing').length;
  const pub     = exams.filter(e => e.status === 'published').length;
  document.getElementById('hdrStats').innerHTML =
    `<span style="color:var(--green);font-weight:600">${pub} published</span>` +
    (ongoing > 0 ? ` <span style="font-size:4px">●</span> <span style="color:var(--primary);font-weight:600">${ongoing} on-going</span>` : '') +
    (draft > 0 ? ` <span style="font-size:4px">●</span> <span>${draft} draft</span>` : '');
  document.getElementById('examCountLabel').textContent = total + ' total';
  document.getElementById('examResultsCount').innerHTML = list.length > 0
    ? `<strong>${list.length}</strong> exam${list.length !== 1 ? 's' : ''} shown`
    : '';

  const rows = pager.slice(list);
  if (list.length === 0) {
    setGrid(
      '<div class="exam-empty">' +
      '<i class="fas fa-' + (exams.length === 0 ? 'file-circle-plus' : 'filter-circle-xmark') + '"></i>' +
      '<h3>' + (exams.length === 0 ? 'No exams yet' : 'No exams match filter') + '</h3>' +
      '<p>' + (exams.length === 0
        ? 'Click <strong>Create Exam</strong> to get started.'
        : 'Try changing the session, class, or status filter.') +
      '</p></div>'
    );
    return;
  }

  setGrid(rows.map(examCardHTML).join(''));
}

function setGrid(html) {
  document.getElementById('examsGrid').innerHTML = html;
}

function examCardHTML(e) {
  const status  = e.status; // draft | ongoing | published
  const isDraft = status === 'draft';
  const isOngoing = status === 'ongoing';
  const isPublished = status === 'published';
  const subjCount = parseInt(e.subject_count) || 0;

  const statusIcon  = isPublished ? 'fa-circle-check' : (isOngoing ? 'fa-spinner' : 'fa-clock');
  const statusLabel = isPublished ? 'Published' : (isOngoing ? 'On-going' : 'Draft');
  const statusClass = isPublished ? 'esb-published' : (isOngoing ? 'esb-ongoing' : 'esb-draft');
  const cardClass   = isPublished ? 'is-published' : (isOngoing ? 'is-ongoing' : '');

  const dateStr = e.first_date
    ? fmtDate(e.first_date) + (e.last_date && e.last_date !== e.first_date ? ' – ' + fmtDate(e.last_date) : '')
    : '';

  const totalMarks = parseInt(e.total_marks) || 0;

  return `
  <div class="exam-card ${cardClass}" id="ec-${e.exam_id}">
    <div class="exam-card-strip"></div>
    <div class="exam-card-body">
      <div class="exam-card-header">
        <div class="exam-name">${esc(e.exam_name)}</div>
        <div class="exam-status-badge ${statusClass}">
          <i class="fas ${statusIcon}"></i>
          ${statusLabel}
        </div>
      </div>

      <div class="exam-meta">
        <div class="exam-meta-chip">
          <i class="fas fa-chalkboard"></i> ${esc(e.class_label)}
          ${e.group_name ? `<span style="color:var(--accent)">· ${esc(e.group_name)}</span>` : ''}
        </div>
        <div class="exam-meta-chip">
          <i class="fas fa-calendar-alt"></i> ${esc(e.session_label)}
        </div>
        <div class="exam-meta-chip">
          <i class="fas fa-book"></i> ${subjCount} subject${subjCount !== 1 ? 's' : ''}
        </div>
        ${totalMarks > 0 ? `<div class="exam-meta-chip"><i class="fas fa-star"></i> ${totalMarks} total marks</div>` : ''}
      </div>

      ${dateStr ? `<div class="exam-dates"><i class="fas fa-calendar-week"></i> ${dateStr}</div>` : ''}
    </div>

    <div class="exam-card-footer">
      <button class="exam-btn" onclick='viewExam(${e.exam_id})'>
        <i class="fas ${isDraft ? 'fa-sliders' : 'fa-eye'}"></i> ${isDraft ? 'View & Edit' : 'View'}
      </button>
      ${isDraft
        ? `<button class="exam-btn eb-primary" onclick='startOngoing(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-play"></i> Start On-going
           </button>`
        : isOngoing
        ? `<button class="exam-btn eb-success" onclick='publishExam(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-paper-plane"></i> Publish Result
           </button>
           <button class="exam-btn" onclick='revertToDraft(${e.exam_id},${EMS.arg(e.exam_name)})' title="Back to Draft">
             <i class="fas fa-rotate-left"></i> Back to Draft
           </button>`
        : `<button class="exam-btn" onclick='unpublishExam(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-rotate-left"></i> Unpublish
           </button>`
      }
      <a class="exam-btn" href="${BASE}/admin/marks?exam_id=${e.exam_id}">
        <i class="fas fa-pencil"></i> Marks
      </a>
      ${isPublished
        ? `<a class="exam-btn" href="${BASE}/admin/pdf/exam-documents?type=marksheet&exam_id=${e.exam_id}" title="One marksheet for every student"><i class="fas fa-download"></i> Marksheets</a>
           <a class="exam-btn" href="${BASE}/admin/pdf/results?exam_id=${e.exam_id}" target="_blank" title="Students in rank order, to print for the class and notice board"><i class="fas fa-ranking-star"></i> Result List</a>`
        : `<a class="exam-btn" href="${BASE}/admin/pdf/exam-documents?type=admit-card&exam_id=${e.exam_id}" title="One admit card for every student"><i class="fas fa-download"></i> Admit Cards</a>`}
      ${isDraft
        ? `<button class="exam-btn eb-danger" onclick='deleteExam(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-trash"></i>
           </button>`
        : ''
      }
      <span class="exam-created">
        ${isPublished ? '✓ ' + fmtDate(e.published_at)
          : isOngoing ? '● ' + fmtDate(e.ongoing_at)
          : 'Created ' + fmtDate(e.created_at)}
      </span>
    </div>
  </div>`;
}

/* ================================================================
   EXAM ACTIONS
   ================================================================ */
async function startOngoing(examId, name) {
  window.openModal({
    icon: 'fa-play', iconClass: 'icon-info',
    title: 'Close marks entry?', subtitle: name,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      Moving <strong>${esc(name)}</strong> to <strong>On-going</strong> closes marks entry for teachers. Do this when the teachers have finished. You can still check and correct marks, and then publish the results.
    </p>`,
    confirmLabel: 'Yes, Start', confirmClass: 'btn-primary',
    onConfirm: async () => {
      showToast('info','Starting…','',3000);
      const r = await ajax({ action:'start_ongoing', exam_id: examId });
      if (!r.ok) { showToast('danger','Error',r.msg); return; }
      loadExams(true);
      showToast('success','On-going!', r.msg);
    }
  });
}

async function revertToDraft(examId, name) {
  window.openModal({
    icon: 'fa-rotate-left', iconClass: 'icon-warning',
    title: 'Open marks entry for teachers again?', subtitle: name,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      Teachers can enter and change marks again. Marks already entered are kept.
    </p>`,
    confirmLabel: 'Yes, open it', confirmClass: 'btn-outline',
    onConfirm: async () => {
      const r = await ajax({ action:'revert_to_draft', exam_id: examId });
      if (!r.ok) { showToast('danger','Cannot Revert',r.msg); return; }
      loadExams(true);
      showToast('info','Moved to Draft', r.msg);
    }
  });
}

async function publishExam(examId, name) {
  window.openModal({
    icon: 'fa-paper-plane', iconClass: 'icon-success',
    title: 'Publish Result?', subtitle: name,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      Publishing results for <strong>${esc(name)}</strong> makes the final marks/GPA visible to students.<br><br>
      Make sure all teachers have finished entering marks first.
    </p>`,
    confirmLabel: 'Yes, Publish', confirmClass: 'btn-success',
    onConfirm: async () => {
      showToast('info','Publishing…','',3000);
      sendPublish(examId, name, 0);
    }
  });
}

async function sendPublish(examId, name, force) {
  const r = await ajax({ action:'publish_exam', exam_id: examId, force });
  if (!r.ok) { showToast('danger','Not published',r.msg); return; }
  if (r.needs_confirm) { askMissing(examId, name, r); return; }
  loadExams(true);
  showToast('success','Published!', r.msg);
}

function askMissing(examId, name, r) {
  const list = r.missing_list.map(m => `<li><strong>${esc(m.name)}</strong>: ${esc(m.missing.join(', '))}</li>`).join('');
  const more = r.missing_count - r.missing_list.length;
  window.openModal({
    icon: 'fa-triangle-exclamation', iconClass: 'icon-warning',
    title: `${r.missing_count} student(s) have missing marks`, subtitle: name,
    body: `<ul style="text-align:left;padding-left:18px">${list}</ul>${more > 0 ? `<p>and ${more} more</p>` : ''}<p>Their GPA will be counted only from the marks that are entered.</p>`,
    confirmLabel: 'Publish anyway', confirmClass: 'btn-danger',
    onConfirm: () => sendPublish(examId, name, 1),
  });
}

async function unpublishExam(examId, name) {
  window.openModal({
    icon: 'fa-rotate-left', iconClass: 'icon-warning',
    title: 'Unpublish Result?', subtitle: name,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      Students will no longer see the published result. The exam moves back to <strong>On-going</strong> so you can correct marks.
    </p>`,
    confirmLabel: 'Yes, Unpublish', confirmClass: 'btn-outline',
    onConfirm: async () => {
      const r = await ajax({ action:'unpublish_exam', exam_id: examId });
      if (!r.ok) { showToast('danger','Cannot Unpublish',r.msg); return; }
      loadExams(true);
      showToast('info','Moved to On-going', r.msg);
    }
  });
}

async function deleteExam(examId, name) {
  window.openModal({
    icon: 'fa-trash', iconClass: 'icon-danger',
    title: 'Delete Exam?', subtitle: name,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      This will permanently delete <strong>${esc(name)}</strong> and all its subject configurations.<br>
      <strong>This cannot be undone.</strong> (Exams with submitted marks cannot be deleted.)
    </p>`,
    confirmLabel: 'Yes, Delete', confirmClass: 'btn-danger',
    onConfirm: async () => {
      const r = await ajax({ action:'delete_exam', exam_id: examId });
      if (!r.ok) { showToast('danger','Cannot Delete',r.msg); return; }
      loadExams(true);
      showToast('success','Deleted', r.msg);
    }
  });
}

/* ── View detail drawer ── */
let openExam = 0;
async function viewExam(examId) {
  openExam = examId;
  openDrawer();
  document.getElementById('ddTitle').textContent = 'Loading…';
  document.getElementById('ddSub').innerHTML = '';
  document.getElementById('ddBody').innerHTML =
    '<div style="text-align:center;padding:32px;color:var(--text-muted)"><i class="fas fa-spinner spin" style="font-size:24px"></i></div>';
  document.getElementById('ddFooter').innerHTML = '';

  const r = await ajax({ action:'get_exam', exam_id: examId });
  if (openExam !== examId) return; // closed, or another exam was opened
  if (!r.ok) {
    document.getElementById('ddBody').innerHTML = `<div class="empty-state"><i class="fas fa-triangle-exclamation"></i><p>${esc(r.msg)}</p></div>`;
    return;
  }

  const e = r.exam;
  const subs = r.subjects || [];
  const isDraft = e.status === 'draft';
  const isOngoing = e.status === 'ongoing';
  const published = e.status === 'published';
  const canEditSubjects = isDraft; // subjects are locked once on-going/published
  activeExamDetail = { exam: e, subjects: subs };

  document.getElementById('ddTitle').textContent = e.exam_name;
  document.getElementById('ddSub').innerHTML =
    `<span class="badge ${published ? 'badge-green' : (isOngoing ? 'badge-blue' : 'badge-amber')}">
       ${published ? '✓ Published' : (isOngoing ? '● On-going' : '◷ Draft')}
     </span>` +
    `<span>${esc(e.class_label)}</span>` +
    (e.group_name ? `<span>· ${esc(e.group_name)}</span>` : '') +
    `<span>· ${esc(e.session_label)}</span>`;

  // Build body
  let html = '';

  // Meta info
  html += '<div class="dd-section-title">Exam Info</div>';
  html += `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px">
    <div class="dd-subj-row" style="padding:10px 12px">
      <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:3px">CLASS</div>
      <div style="font-size:14px;font-weight:700">${esc(e.class_label)}</div>
    </div>
    <div class="dd-subj-row" style="padding:10px 12px">
      <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:3px">SESSION</div>
      <div style="font-size:14px;font-weight:700">${esc(e.session_label)}</div>
    </div>
    <div class="dd-subj-row" style="padding:10px 12px">
      <div style="font-size:11px;color:var(--text-muted);font-weight:600;margin-bottom:3px">CREATED</div>
      <div style="font-size:13px;font-weight:600">${fmtDate(e.created_at)}</div>
    </div>
    ${isOngoing || published ? `
    <div class="dd-subj-row" style="padding:10px 12px;border:1.5px solid var(--primary)">
      <div style="font-size:11px;color:var(--primary);font-weight:600;margin-bottom:3px">ON-GOING SINCE</div>
      <div style="font-size:13px;font-weight:600;color:var(--primary)">${e.ongoing_at ? fmtDate(e.ongoing_at) : '—'}</div>
    </div>` : ''}
    ${published ? `
    <div class="dd-subj-row" style="padding:10px 12px;border:1.5px solid var(--green-border)">
      <div style="font-size:11px;color:var(--green);font-weight:600;margin-bottom:3px">PUBLISHED</div>
      <div style="font-size:13px;font-weight:600;color:var(--green)">${fmtDate(e.published_at)}</div>
    </div>` : ''}
  </div>`;

  // Subjects
  html += `<div class="dd-section-title" style="margin-top:16px">${subs.length} Subject${subs.length !== 1 ? 's' : ''}</div>`;

  if (subs.length === 0) {
    html += '<div style="text-align:center;padding:20px;color:var(--text-muted);font-size:13.5px">No subjects configured yet.</div>';
  } else {
    subs.forEach((s, i) => {
      const mcqFull    = parseInt(s.mcq_full_marks) || 0;
      const mcqConvert = parseInt(s.mcq_convert_to) || 0;
      const cqFull     = parseInt(s.cq_full_marks)  || 0;
      const cqConvert  = parseInt(s.cq_convert_to)  || 0;
      const totalFull  = (mcqConvert || mcqFull) + (cqConvert || cqFull);
      const passPct    = parseFloat(s.pass_percentage) || 33;

      html += `<div class="dd-subj-row">
        <div class="dd-subj-top">
          <div class="dd-subj-name">
            <span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:var(--primary-fill, var(--primary));color:#fff;font-size:11px;font-weight:700;flex-shrink:0">${i+1}</span>
            ${esc(s.subject_name)}
            ${s.subject_code ? `<span class="scode">${esc(s.subject_code)}</span>` : ''}
            ${s.group_name ? `<span class="badge badge-purple" style="font-size:10px">${esc(s.group_name)}</span>` : ''}
          </div>
          ${canEditSubjects ? `
            <div class="dd-subj-actions">
              <button class="dd-icon-btn" onclick="openEditExamSubject(${s.exam_subject_id})" title="Edit subject setup">
                <i class="fas fa-pen"></i>
              </button>
              ${s.has_marks ? '' : `<button class="dd-icon-btn danger" onclick='removeExamSubject(${s.exam_subject_id},${EMS.arg(s.subject_name)})' title="Remove subject">
                <i class="fas fa-xmark"></i>
              </button>`}
            </div>` : ''}
        </div>
        <div class="dd-marks-row">
          ${parseInt(s.has_mcq) ? `
            <span class="dd-mark-chip dmc-mcq">
              <i class="fas fa-list-check"></i>
              MCQ: ${mcqFull}${mcqConvert && mcqConvert !== mcqFull ? ` → ${mcqConvert}` : ''} marks
            </span>` : ''}
          ${parseInt(s.has_cq) ? `
            <span class="dd-mark-chip dmc-cq">
              <i class="fas fa-pen-nib"></i>
              CQ: ${cqFull}${cqConvert && cqConvert !== cqFull ? ` → ${cqConvert}` : ''} marks
            </span>` : ''}
          ${totalFull > 0 ? `<span class="dd-mark-chip dmc-tot"><i class="fas fa-sigma"></i> Total: ${totalFull}</span>` : ''}
          <span class="dd-mark-chip dmc-pass"><i class="fas fa-check"></i> Pass: ${passPct}%</span>
        </div>
        ${s.exam_date ? `
        <div class="dd-marks-row">
          <span class="dd-mark-chip dmc-date"><i class="fas fa-calendar-day"></i> ${fmtDate(s.exam_date)}${s.start_time ? ' · ' + fmtTime(s.start_time) : ''}${s.duration_min ? ' · ' + s.duration_min + ' min' : ''}</span>
        </div>` : ''}
      </div>`;
    });
  }

  document.getElementById('ddBody').innerHTML = html;

  // Footer actions
  let footerHtml = '';
  footerHtml += `<button class="btn btn-outline" onclick='renameExam(${e.exam_id},${EMS.arg(e.exam_name)})'><i class="fas fa-pen"></i> Rename</button>`;
  if (published) footerHtml += `<a class="btn btn-outline" href="${BASE}/admin/pdf/results?exam_id=${e.exam_id}" target="_blank"><i class="fas fa-ranking-star"></i> Result List</a>`;
  if (isDraft) {
    footerHtml += `<button class="btn btn-outline" onclick='openAddExamSubject(${e.exam_id})'>
                     <i class="fas fa-plus"></i> Add Subject
                   </button>
                   <button class="btn btn-primary" onclick='closeDrawer();startOngoing(${e.exam_id},${EMS.arg(e.exam_name)})'>
                     <i class="fas fa-play"></i> Start On-going
                   </button>`;
  } else if (isOngoing) {
    footerHtml += `<button class="btn btn-outline" onclick='closeDrawer();revertToDraft(${e.exam_id},${EMS.arg(e.exam_name)})'>
                     <i class="fas fa-rotate-left"></i> Back to Draft
                   </button>
                   <button class="btn btn-success" onclick='closeDrawer();publishExam(${e.exam_id},${EMS.arg(e.exam_name)})'>
                     <i class="fas fa-paper-plane"></i> Publish Result
                   </button>`;
  } else {
    footerHtml += `<button class="btn btn-outline" onclick='closeDrawer();unpublishExam(${e.exam_id},${EMS.arg(e.exam_name)})'>
                     <i class="fas fa-rotate-left"></i> Unpublish
                   </button>`;
  }

  footerHtml += `<a class="btn btn-primary" href="${BASE}/admin/marks?exam_id=${e.exam_id}">
      <i class="fas fa-pencil"></i> Enter Marks
     </a>`;

  if (isDraft) {
    footerHtml += `<button class="btn btn-outline" style="color:var(--red);border-color:var(--red-border)" onclick='closeDrawer();deleteExam(${e.exam_id},${EMS.arg(e.exam_name)})'>
                     <i class="fas fa-trash"></i>
                   </button>`;
  }

  document.getElementById('ddFooter').innerHTML = footerHtml;
}

function renameExam(examId, name) {
  window.openModal({
    icon: 'fa-pen', iconClass: 'icon-info', title: 'Rename Exam',
    body: `<label class="ese-label" for="newExamName">New name</label>
      <input type="text" class="ese-input" id="newExamName" maxlength="80" value="${esc(name)}">
      <p style="font-size:12.5px;color:var(--text-muted);margin-top:8px">If the class has groups, the same exam of the other groups gets the new name too.</p>`,
    confirmLabel: 'Save Name', confirmClass: 'btn-primary',
    onConfirm: async () => {
      const r = await ajax({ action: 'rename_exam', exam_id: examId, exam_name: document.getElementById('newExamName').value.trim() });
      if (!r.ok) { showToast('danger', 'Not renamed', r.msg); return false; }
      showToast('success', 'Renamed', r.msg);
      loadExams(true);
      if (openExam === examId) viewExam(examId);
    }
  });
}

function examSubjectById(examSubjectId) {
  return (activeExamDetail?.subjects || []).find(s => parseInt(s.exam_subject_id) === parseInt(examSubjectId));
}

function subjectEditorHTML(prefix, cfg, opts = {}) {
  cfg = cfg || {};
  const hasCq = parseInt(cfg.has_cq ?? 1) === 1;
  const hasMcq = parseInt(cfg.has_mcq ?? 0) === 1;
  const available = opts.available || [];
  const includeSelect = !!opts.includeSelect;

  return `
  <div class="exam-subject-editor">
    ${opts.note ? `<div class="ese-note">${opts.note}</div>` : ''}
    ${includeSelect ? `
      <div class="ese-subject-select">
        <div class="ese-label">Subject</div>
        <select id="${prefix}Subject" class="ese-input" onchange="onSubjectEditorPick('${prefix}', this.value)">
          <option value="">Select subject</option>
          ${available.map(s => `<option value="${s.subject_id}">${esc(s.subject_name)}${s.subject_code ? ' - ' + esc(s.subject_code) : ''}${s.group_name ? ' (' + esc(s.group_name) + ')' : ''}</option>`).join('')}
        </select>
      </div>` : ''}

    <div class="ese-parts">
      <label class="ese-part">
        <input type="checkbox" id="${prefix}HasCq" ${hasCq ? 'checked' : ''} onchange="syncSubjectEditorParts('${prefix}')">
        <i class="fas fa-pen-nib"></i> CQ
      </label>
      <label class="ese-part">
        <input type="checkbox" id="${prefix}HasMcq" ${hasMcq ? 'checked' : ''} onchange="syncSubjectEditorParts('${prefix}')">
        <i class="fas fa-list-check"></i> MCQ
      </label>
    </div>

    <div class="ese-row-box" id="${prefix}CqBox">
      <div class="ese-row-title"><i class="fas fa-pen-nib" style="color:var(--green)"></i> CQ Marks</div>
      <div class="ese-grid">
        <div>
          <div class="ese-label">Full Marks</div>
          <input type="number" class="ese-input" id="${prefix}CqFull" inputmode="numeric" min="1" max="200" value="${cfg.cq_full_marks || ''}" placeholder="e.g. 70">
        </div>
        <div>
          <div class="ese-label">Convert To</div>
          <input type="number" class="ese-input" id="${prefix}CqConvert" inputmode="numeric" min="1" max="200" value="${cfg.cq_convert_to || ''}" placeholder="Optional">
        </div>
      </div>
    </div>

    <div class="ese-row-box" id="${prefix}McqBox" style="margin-top:10px">
      <div class="ese-row-title"><i class="fas fa-list-check" style="color:var(--primary)"></i> MCQ Marks</div>
      <div class="ese-grid">
        <div>
          <div class="ese-label">Full Marks</div>
          <input type="number" class="ese-input" id="${prefix}McqFull" inputmode="numeric" min="1" max="200" value="${cfg.mcq_full_marks || ''}" placeholder="e.g. 30">
        </div>
        <div>
          <div class="ese-label">Convert To</div>
          <input type="number" class="ese-input" id="${prefix}McqConvert" inputmode="numeric" min="1" max="200" value="${cfg.mcq_convert_to || ''}" placeholder="Optional">
        </div>
      </div>
    </div>

    <div class="ese-row-box" style="margin-top:10px">
      <div class="ese-row-title"><i class="fas fa-calendar-day"></i> Schedule</div>
      <div class="ese-grid">
        <div>
          <div class="ese-label">Exam Date</div>
          <input type="date" class="ese-input" id="${prefix}ExamDate" value="${cfg.exam_date || ''}">
        </div>
        <div>
          <div class="ese-label">Start Time</div>
          <input type="time" class="ese-input" id="${prefix}StartTime" value="${(cfg.start_time || '').slice(0,5)}">
        </div>
        <div>
          <div class="ese-label">Duration</div>
          <div style="display:flex;gap:6px;align-items:center">
            <input type="number" class="ese-input" id="${prefix}DurationH" min="0" max="8" value="${cfg.duration_min ? Math.floor(cfg.duration_min/60) : ''}" placeholder="Hr" style="text-align:center">
            <input type="number" class="ese-input" id="${prefix}DurationM" min="0" max="59" value="${cfg.duration_min ? (cfg.duration_min % 60) : ''}" placeholder="Min" style="text-align:center">
          </div>
        </div>
        <div>
          <div class="ese-label">Pass %</div>
          <input type="number" class="ese-input" id="${prefix}PassPct" min="1" max="100" step="0.5" value="${cfg.pass_percentage || 33}">
        </div>
      </div>
    </div>
  </div>`;
}

/* Auto-fill CQ/MCQ toggle + marks + duration from the subject's own configured
   defaults (from the Subjects page) when a subject is picked in the "Add Subject" editor. */
function onSubjectEditorPick(prefix, subjectId) {
  const list = subjectEditorAvailable[prefix] || [];
  const s = list.find(x => parseInt(x.subject_id) === parseInt(subjectId));
  if (!s) return;

  const subWritten  = parseInt(s.written_marks)  || 0;
  const subMcq      = parseInt(s.mcq_marks)      || 0;
  const subDuration = parseInt(s.exam_duration)  || 0;

  let hasCq  = subWritten > 0;
  let hasMcq = subMcq > 0;
  if (!hasCq && !hasMcq) hasCq = true; // no marks data on the subject — fall back to CQ only

  const setVal = (id, v) => { const el = document.getElementById(prefix + id); if (el) el.value = v; };
  const setChk = (id, v) => { const el = document.getElementById(prefix + id); if (el) el.checked = v; };

  setChk('HasCq',  hasCq);
  setChk('HasMcq', hasMcq);
  setVal('CqFull',  subWritten > 0 ? subWritten : '');
  setVal('McqFull', subMcq     > 0 ? subMcq     : '');
  setVal('DurationH', subDuration > 0 ? Math.floor(subDuration / 60) : '');
  setVal('DurationM', subDuration > 0 ? (subDuration % 60) : '');

  syncSubjectEditorParts(prefix);
}

function syncSubjectEditorParts(prefix) {
  const hasCq = document.getElementById(prefix + 'HasCq')?.checked;
  const hasMcq = document.getElementById(prefix + 'HasMcq')?.checked;
  document.getElementById(prefix + 'CqBox')?.classList.toggle('ese-hidden', !hasCq);
  document.getElementById(prefix + 'McqBox')?.classList.toggle('ese-hidden', !hasMcq);
}

function readSubjectEditor(prefix, subjectId) {
  const hasCq = !!document.getElementById(prefix + 'HasCq')?.checked;
  const hasMcq = !!document.getElementById(prefix + 'HasMcq')?.checked;
  if (!hasCq && !hasMcq) {
    showToast('warning', 'Incomplete', 'Select CQ, MCQ, or both.');
    return null;
  }
  const val = id => document.getElementById(prefix + id)?.value || '';
  const durH = val('DurationH');
  const durM = val('DurationM');
  let durationMin = '';
  if (durH !== '' || durM !== '') {
    durationMin = (Number(durH || 0) * 60) + Number(durM || 0);
    if (durationMin <= 0) durationMin = '';
  }
  const cfg = {
    subject_id: subjectId,
    has_cq: hasCq ? 1 : 0,
    cq_full_marks: hasCq ? val('CqFull') : '',
    cq_convert_to: hasCq ? val('CqConvert') : '',
    has_mcq: hasMcq ? 1 : 0,
    mcq_full_marks: hasMcq ? val('McqFull') : '',
    mcq_convert_to: hasMcq ? val('McqConvert') : '',
    exam_date: val('ExamDate'),
    start_time: val('StartTime'),
    duration_min: durationMin,
    pass_percentage: val('PassPct') || 33,
  };
  if (hasCq && parseInt(cfg.cq_full_marks || '0') < 1) {
    showToast('warning', 'Incomplete', 'CQ full marks are required.');
    return null;
  }
  if (hasMcq && parseInt(cfg.mcq_full_marks || '0') < 1) {
    showToast('warning', 'Incomplete', 'MCQ full marks are required.');
    return null;
  }
  return cfg;
}

function openEditExamSubject(examSubjectId) {
  const sub = examSubjectById(examSubjectId);
  const exam = activeExamDetail?.exam;
  if (!sub || !exam) return;

  window.openModal({
    icon: 'fa-sliders',
    iconClass: 'icon-info',
    title: 'Edit Subject Setup',
    subtitle: sub.subject_name,
    body: subjectEditorHTML('editSubj', sub, {
      note: sub.has_marks ? 'Marks are already given in this subject, so only the date, time and duration can be changed.' : '',
    }),
    confirmLabel: 'Save Changes',
    confirmClass: 'btn-primary',
    onConfirm: async () => {
      const cfg = readSubjectEditor('editSubj', sub.subject_id);
      if (!cfg) return false;
      const r = await ajax({
        action: 'update_exam_subject',
        exam_id: exam.exam_id,
        exam_subject_id: examSubjectId,
        config: JSON.stringify(cfg),
      });
      if (!r.ok) { showToast('danger', 'Cannot Update', r.msg); return; }
      showToast('success', 'Updated', r.msg);
      await viewExam(exam.exam_id);
      loadExams(true);
    }
  });
  setTimeout(() => {
    syncSubjectEditorParts('editSubj');
    if (sub.has_marks) ['HasCq', 'HasMcq', 'CqFull', 'CqConvert', 'McqFull', 'McqConvert', 'PassPct'].forEach(k => { document.getElementById('editSubj' + k).disabled = true; });
  }, 30);
}

async function openAddExamSubject(examId) {
  const r = await ajax({ action: 'fetch_exam_available_subjects', exam_id: examId });
  if (!r.ok) { showToast('danger', 'Error', r.msg); return; }
  const subjects = r.subjects || [];
  if (subjects.length === 0) {
    showToast('info', 'No Subjects Left', 'All matching active subjects are already selected for this exam.');
    return;
  }
  subjectEditorAvailable['addSubj'] = subjects;

  window.openModal({
    icon: 'fa-plus',
    iconClass: 'icon-success',
    title: 'Add Subject',
    subtitle: 'Only unselected subjects for this class/group are shown.',
    body: subjectEditorHTML('addSubj', { has_cq: 1, pass_percentage: 33 }, {
      includeSelect: true,
      available: subjects,
      note: 'Choose an unselected subject, then configure marks and schedule.',
    }),
    confirmLabel: 'Add Subject',
    confirmClass: 'btn-success',
    onConfirm: async () => {
      const sid = parseInt(document.getElementById('addSubjSubject')?.value || '0');
      if (!sid) { showToast('warning', 'Required', 'Please select a subject.'); return; }
      const cfg = readSubjectEditor('addSubj', sid);
      if (!cfg) return;
      const res = await ajax({
        action: 'add_exam_subject',
        exam_id: examId,
        config: JSON.stringify(cfg),
      });
      if (!res.ok) { showToast('danger', 'Cannot Add', res.msg); return; }
      showToast('success', 'Added', res.msg);
      await viewExam(examId);
      loadExams(true);
    }
  });
  setTimeout(() => syncSubjectEditorParts('addSubj'), 30);
}

function removeExamSubject(examSubjectId, subjectName) {
  const exam = activeExamDetail?.exam;
  if (!exam) return;
  window.openModal({
    icon: 'fa-xmark',
    iconClass: 'icon-danger',
    title: 'Remove Subject?',
    subtitle: subjectName,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      This removes <strong>${esc(subjectName)}</strong> from this exam. It cannot be removed if marks were already submitted.
    </p>`,
    confirmLabel: 'Remove',
    confirmClass: 'btn-danger',
    onConfirm: async () => {
      const r = await ajax({ action: 'remove_exam_subject', exam_id: exam.exam_id, exam_subject_id: examSubjectId });
      if (!r.ok) { showToast('danger', 'Cannot Remove', r.msg); return; }
      showToast('success', 'Removed', r.msg);
      await viewExam(exam.exam_id);
      loadExams(true);
    }
  });
}

function openDrawer() {
  document.getElementById('detailDrawer').classList.add('open');
  document.getElementById('ddOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeDrawer() {
  openExam = 0;
  document.getElementById('detailDrawer').classList.remove('open');
  document.getElementById('ddOverlay').classList.remove('open');
  document.body.style.overflow = '';
}

/* ================================================================
   WIZARD
   ================================================================ */
function toggleWizard(sure) {
  const panel = document.getElementById('wizardPanel');
  if (panel.classList.contains('open')) {
    if (sure !== true && (document.getElementById('wExamName').value.trim() || document.getElementById('wClass').value)) {
      window.openModal({
        icon: 'fa-triangle-exclamation', iconClass: 'icon-warning', title: 'Close without saving?',
        body: '<p>The exam is not created yet. What you have typed will be lost.</p>',
        confirmLabel: 'Yes, close it', confirmClass: 'btn-danger', cancelLabel: 'Keep working',
        onConfirm: () => toggleWizard(true),
      });
      return;
    }
    panel.classList.remove('open');
    document.getElementById('btnNewExam').innerHTML = '<i class="fas fa-plus"></i> Create Exam';
    resetWizard();
  } else {
    panel.classList.add('open');
    document.getElementById('btnNewExam').innerHTML = '<i class="fas fa-xmark"></i> Cancel';
    panel.scrollIntoView({ behavior:'smooth', block:'start' });
    // Start with the session and class chosen in the list below
    const fSes = document.getElementById('fSession').value;
    if (fSes && fSes !== '0') document.getElementById('wSession').value = fSes;
    const fCls = document.getElementById('fClass').value;
    if (fCls && fCls !== '0') { document.getElementById('wClass').value = fCls; onWizClassChange(); }
    updateNamePreview();
  }
}

function setExamName(name) {
  document.getElementById('wExamName').value = name;
  updateNamePreview();
}

function resetWizard() {
  wizardStep = 1;
  pickedSubjects = [];
  selSubjIds = [];
  subjConfigs = {};
  pickerKey = '';
  document.getElementById('wExamName').value = '';
  document.getElementById('wClass').value = '';
  document.getElementById('wGroup').value = 'each';
  document.getElementById('wGroupWrap').style.display = 'none';
  document.getElementById('namePreview').style.display = 'none';
  document.getElementById('subjectPickerArea').innerHTML =
    '<div class="subject-loading"><i class="fas fa-book-open text-muted"></i><p>Select a class in Step 1 first</p></div>';
  document.getElementById('subjConfigList').innerHTML = '';
  updateWizardUI();
}

function updateNamePreview() {
  const name = document.getElementById('wExamName').value.trim();
  const selEl = document.getElementById('wSession');
  const year = selEl.options[selEl.selectedIndex]?.dataset?.year || '';
  const preview = document.getElementById('namePreview');
  const previewText = document.getElementById('namePreviewText');
  if (name && year) {
    const finalName = name.includes(year) ? name : name + ' ' + year;
    previewText.textContent = '"' + finalName + '"';
    preview.style.display = 'flex';
  } else {
    preview.style.display = 'none';
  }
}

function onWizClassChange() {
  const sel  = document.getElementById('wClass');
  const num  = parseInt(sel.options[sel.selectedIndex]?.dataset?.num || '0');
  const grpW = document.getElementById('wGroupWrap');
  grpW.style.display = num >= EMS.groupFrom ? '' : 'none';
}

/* Loads the subjects of the chosen class and group, all of them ticked. The same choice again keeps what was picked. */
async function loadSubjectPicker() {
  const sel     = document.getElementById('wClass');
  const classId = sel.value;
  const num     = parseInt(sel.options[sel.selectedIndex]?.dataset?.num || '0');
  const groupId = num >= EMS.groupFrom ? document.getElementById('wGroup').value : '';
  const key     = classId + '|' + groupId;
  if (key === pickerKey) return true;

  const area = document.getElementById('subjectPickerArea');
  const r = await ajax({ action:'fetch_subjects', class_id:classId, group_id: parseInt(groupId) || '' });
  if (!r.ok) { showToast('danger', 'Could not load the subjects', r.msg); return false; }
  pickerKey      = key;
  pickedSubjects = r.subjects || [];
  selSubjIds     = pickedSubjects.map(s => parseInt(s.subject_id));
  subjConfigs    = {};
  updatePickCount();

  if (pickedSubjects.length === 0) {
    area.innerHTML =
      '<div class="subject-loading"><i class="fas fa-book-open text-muted"></i><p>This class has no subjects yet. Please add them first.</p>' +
      `<a href="${BASE}/admin/subjects" class="btn btn-sm btn-outline" style="margin-top:10px">Go to Subjects →</a></div>`;
    return true;
  }
  renderSubjectPicker();
  return true;
}

function renderSubjectPicker() {
  const classNum = parseInt(document.getElementById('wClass').options[document.getElementById('wClass').selectedIndex]?.dataset?.num || '0');
  const hasGroups = classNum >= EMS.groupFrom;

  let html = '';
  const groups = {};

  pickedSubjects.forEach(s => {
    const gk = s.group_id ? s.group_name : '_common';
    if (!groups[gk]) groups[gk] = [];
    groups[gk].push(s);
  });

  if (hasGroups) {
    if (groups['_common']) {
      html += '<div class="group-subhead"><i class="fas fa-users"></i> Common — All Groups</div>';
      html += '<div class="subject-picker-grid">';
      groups['_common'].forEach(s => { html += subjectPickItemHTML(s); });
      html += '</div>';
    }
    Object.entries(groups).forEach(([gk, subs]) => {
      if (gk === '_common') return;
      html += `<div class="group-subhead"><i class="fas fa-tag"></i> ${esc(gk)}</div>`;
      html += '<div class="subject-picker-grid">';
      subs.forEach(s => { html += subjectPickItemHTML(s); });
      html += '</div>';
    });
  } else {
    html += '<div class="subject-picker-grid">';
    pickedSubjects.forEach(s => { html += subjectPickItemHTML(s); });
    html += '</div>';
  }

  document.getElementById('subjectPickerArea').innerHTML = html;
  updatePickCount();
}

function subjectPickItemHTML(s) {
  const checked = selSubjIds.includes(parseInt(s.subject_id));
  return `<label class="subject-pick-item${checked ? ' selected' : ''}">
    <input type="checkbox" value="${s.subject_id}" ${checked ? 'checked' : ''} onchange="readPicked()">
    <span class="subject-pick-label">${esc(s.subject_name)}</span>
    ${s.subject_code ? `<span class="subject-pick-code">${esc(s.subject_code)}</span>` : ''}
  </label>`;
}

/* The ticked boxes are the only truth: the list is read again after every change. */
function readPicked() {
  selSubjIds = [];
  document.querySelectorAll('.subject-pick-item').forEach(el => {
    const box = el.querySelector('input');
    el.classList.toggle('selected', box.checked);
    if (box.checked) selSubjIds.push(parseInt(box.value));
  });
  updatePickCount();
}

function selectAllSubjects(all) {
  document.querySelectorAll('.subject-pick-item input').forEach(box => { box.checked = all; });
  readPicked();
}

function updatePickCount() {
  document.getElementById('pickCountBadge').textContent = selSubjIds.length;
}

/* ── Step 3: Config cards ── */
const pickedList = () => pickedSubjects.filter(s => selSubjIds.includes(parseInt(s.subject_id)));

/* What is typed for one subject, exactly as typed */
const CFG_FIELDS = ['cqFull', 'cqConvert', 'mcqFull', 'mcqConvert', 'examDate', 'startTime', 'durationH', 'durationM', 'passPct'];
function saveTyped() {
  pickedList().forEach(({ subject_id: sid }) => {
    if (!document.getElementById('scc-' + sid)) return;
    const c = { hasCq: document.getElementById('hasCq-' + sid).checked, hasMcq: document.getElementById('hasMcq-' + sid).checked };
    CFG_FIELDS.forEach(k => { c[k] = document.getElementById(k + '-' + sid).value; });
    subjConfigs[sid] = c;
  });
}

/* First values: the Subjects page, else the last exam of this subject, else 100 written marks */
function defaultConfig(s) {
  const last = s.last_exam || {};
  const num  = (v) => parseInt(v) || '';
  const set  = num(s.written_marks) || num(s.mcq_marks);
  const cq   = set ? num(s.written_marks) : num(last.cq_full_marks);
  const mcq  = set ? num(s.mcq_marks) : num(last.mcq_full_marks);
  const min  = num(s.exam_duration) || num(last.duration_min) || 0;
  return {
    hasCq: !!cq || !mcq, hasMcq: !!mcq, cqFull: cq || (mcq ? '' : 100), cqConvert: set ? '' : num(last.cq_convert_to),
    mcqFull: mcq, mcqConvert: set ? '' : num(last.mcq_convert_to),
    examDate: '', startTime: '', durationH: min ? Math.floor(min / 60) : '', durationM: min ? min % 60 : '', passPct: parseFloat(last.pass_percentage) || 33,
  };
}

/* One date after another, Fridays left out. Subjects of different groups share a day: no student sits both. */
function fillDates() {
  const first = document.getElementById('fillDate').value, time = document.getElementById('fillTime').value;
  if (!first && !time) { showToast('warning', 'Choose first', 'Please choose the first exam date or the start time.'); return; }
  const list = pickedList(), common = list.filter(s => !s.group_id).length, inGroup = {};
  let n = 0;
  const days = [];
  if (first) for (const d = new Date(first + 'T00:00:00'); days.length < list.length; d.setDate(d.getDate() + 1)) if (d.getDay() !== 5) days.push(EMS.ymd(d));
  list.forEach(s => {
    const at = s.group_id ? common + (inGroup[s.group_id] = (inGroup[s.group_id] ?? -1) + 1) : n++;
    if (first) document.getElementById('examDate-' + s.subject_id).value = days[at];
    if (time) document.getElementById('startTime-' + s.subject_id).value = time;
    updateSccSummary(s.subject_id);
  });
  showToast('success', 'Filled in', 'Please check the dates and change any you need.');
}

/* Things that are probably a mistake. The exam can still be created. */
function scheduleNotes(configs) {
  const notes = [], list = pickedList();
  configs.forEach((c, i) => {
    if (!c.exam_date) return;
    if (new Date(c.exam_date + 'T00:00:00').getDay() === 5) notes.push(`${list[i].subject_name} is on a Friday.`);
    configs.slice(0, i).forEach((d, j) => {
      const together = !list[i].group_id || !list[j].group_id || list[i].group_id === list[j].group_id;
      if (together && c.exam_date === d.exam_date && (c.start_time || '') === (d.start_time || '')) notes.push(`${list[j].subject_name} and ${list[i].subject_name} are at the same time.`);
    });
  });
  const open = configs.filter(c => !c.exam_date).length;
  if (open) notes.push(`${open} subject${open !== 1 ? 's have' : ' has'} no date yet. You can add it later with "View & Edit".`);
  return notes;
}

function buildConfigCards() {
  const selected = pickedList();
  let html = '';
  selected.forEach((s, i) => {
    const sid    = s.subject_id;
    const c      = subjConfigs[sid] || defaultConfig(s);
    const { hasCq, hasMcq } = c;

    html += `
    <div class="subj-config-card" id="scc-${sid}">
      <div class="scc-header${i === 0 ? ' open' : ''}" role="button" tabindex="0" onclick="toggleScc(${sid})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleScc(${sid})}">
        <div class="scc-num">${i+1}</div>
        <div class="scc-name">${esc(s.subject_name)}</div>
        ${s.subject_code ? `<div class="scc-code">${esc(s.subject_code)}</div>` : ''}
        <div class="scc-summary" id="scc-summary-${sid}">CQ only</div>
        <i class="fas fa-chevron-down scc-chevron"></i>
      </div>
      <div class="scc-body${i === 0 ? ' open' : ''}" id="scc-body-${sid}">

        <!-- CQ / MCQ toggles (modern switch style) -->
        <div class="part-toggle-row">
          <label class="part-toggle part-toggle-cq">
            <input type="checkbox" id="hasCq-${sid}" ${hasCq ? 'checked' : ''}
                   onchange="onPartToggle(${sid})">
            <i class="fas fa-pen-nib pt-icon"></i>
            <span class="part-toggle-label">CQ (Written)</span>
          </label>
          <label class="part-toggle">
            <input type="checkbox" id="hasMcq-${sid}" ${hasMcq ? 'checked' : ''}
                   onchange="onPartToggle(${sid})">
            <i class="fas fa-list-check pt-icon"></i>
            <span class="part-toggle-label">MCQ (Multiple Choice)</span>
          </label>
        </div>

        <!-- CQ config row -->
        <div class="cfg-row" id="cqRow-${sid}" ${!hasCq ? 'style="display:none"' : ''}>
          <div>
            <div class="cfg-label"><i class="fas fa-pen-nib" style="color:var(--green)"></i> CQ Full Marks <span style="color:var(--red)">*</span></div>
            <input type="number" class="cfg-input" id="cqFull-${sid}" min="1" max="200"
                   placeholder="e.g. 70" value="${esc(c.cqFull)}"
                   oninput="updateSccSummary(${sid})">
          </div>
          <div>
            <div class="cfg-label"><i class="fas fa-right-long"></i> Convert To <span style="font-size:10.5px;font-weight:400">(optional)</span></div>
            <input type="number" class="cfg-input" id="cqConvert-${sid}" min="1" max="200"
                   placeholder="Leave blank = no conversion" value="${esc(c.cqConvert)}"
                   oninput="updateSccSummary(${sid})">
          </div>
          <div style="grid-column:span 2">
            <div class="cfg-label" style="color:var(--text-light);font-size:11px">If exam is in 70 marks but student result should be out of 50, enter 70 in Full Marks and 50 in Convert To</div>
          </div>
        </div>

        <!-- MCQ config row -->
        <div class="cfg-row" id="mcqRow-${sid}" ${!hasMcq ? 'style="display:none"' : ''}>
          <div>
            <div class="cfg-label"><i class="fas fa-list-check" style="color:var(--primary)"></i> MCQ Full Marks <span style="color:var(--red)">*</span></div>
            <input type="number" class="cfg-input" id="mcqFull-${sid}" min="1" max="200"
                   placeholder="e.g. 30" value="${esc(c.mcqFull)}"
                   oninput="updateSccSummary(${sid})">
          </div>
          <div>
            <div class="cfg-label"><i class="fas fa-right-long"></i> Convert To <span style="font-size:10.5px;font-weight:400">(optional)</span></div>
            <input type="number" class="cfg-input" id="mcqConvert-${sid}" min="1" max="200"
                   placeholder="Leave blank = no conversion" value="${esc(c.mcqConvert)}"
                   oninput="updateSccSummary(${sid})">
          </div>
          <div style="grid-column:span 2">
            <div class="cfg-label" style="color:var(--text-light);font-size:11px">Students must pass MCQ separately (33% minimum) and combined with CQ</div>
          </div>
        </div>

        <!-- Exam date / time / duration -->
        <div class="cfg-datetime">
          <div>
            <div class="cfg-label"><i class="fas fa-calendar-day"></i> Exam Date <span style="font-size:10.5px;font-weight:400">(optional)</span></div>
            <input type="date" class="cfg-input" id="examDate-${sid}" value="${esc(c.examDate)}" onchange="updateSccSummary(${sid})" style="padding:0 8px">
          </div>
          <div>
            <div class="cfg-label"><i class="fas fa-clock"></i> Start Time <span style="font-size:10.5px;font-weight:400">(optional)</span></div>
            <input type="time" class="cfg-input" id="startTime-${sid}" value="${esc(c.startTime)}" onchange="updateSccSummary(${sid})" style="padding:0 8px">
          </div>
          <div>
            <div class="cfg-label"><i class="fas fa-hourglass-half"></i> Duration <span style="font-size:10.5px;font-weight:400">(optional)</span></div>
            <div style="display:flex;gap:6px;align-items:center">
              <input type="number" class="cfg-input" id="durationH-${sid}" min="0" max="8"
                     placeholder="Hr" value="${esc(c.durationH)}" style="padding:0 6px;text-align:center">
              <span style="font-size:11px;color:var(--text-muted);flex-shrink:0">hr</span>
              <input type="number" class="cfg-input" id="durationM-${sid}" min="0" max="59"
                     placeholder="Min" value="${esc(c.durationM)}" style="padding:0 6px;text-align:center">
              <span style="font-size:11px;color:var(--text-muted);flex-shrink:0">min</span>
            </div>
          </div>
        </div>

        <!-- Pass percentage -->
        <div class="cfg-pass-row">
          <label>Pass Percentage:</label>
          <input type="number" class="cfg-pass-input" id="passPct-${sid}"
                 min="1" max="100" step="0.5"
                 value="${esc(c.passPct)}"
                 oninput="updateSccSummary(${sid})">
          <span>%</span>
          <span class="cfg-pass-note">
            <i class="fas fa-circle-info"></i>
            Students must score at least this percentage in CQ, MCQ (if any), and combined to pass this subject.
            Default: 33%
          </span>
        </div>

      </div><!-- /scc-body -->
    </div>`;
  });

  document.getElementById('subjConfigList').innerHTML = html;
  // update summaries
  selected.forEach(s => updateSccSummary(s.subject_id));
}

function toggleScc(sid) {
  const body = document.getElementById('scc-body-' + sid);
  const hdr  = body?.previousElementSibling;
  const isOpen = body?.classList.contains('open');
  body?.classList.toggle('open', !isOpen);
  hdr?.classList.toggle('open', !isOpen);
}

function onPartToggle(sid) {
  const hasCq  = document.getElementById('hasCq-'  + sid)?.checked;
  const hasMcq = document.getElementById('hasMcq-' + sid)?.checked;
  const cqRow  = document.getElementById('cqRow-'  + sid);
  const mcqRow = document.getElementById('mcqRow-' + sid);
  if (cqRow)  cqRow.style.display  = hasCq  ? '' : 'none';
  if (mcqRow) mcqRow.style.display = hasMcq ? '' : 'none';
  updateSccSummary(sid);
}

function updateSccSummary(sid) {
  const hasCq   = document.getElementById('hasCq-'    + sid)?.checked;
  const hasMcq  = document.getElementById('hasMcq-'   + sid)?.checked;
  const cqFull  = parseInt(document.getElementById('cqFull-'   + sid)?.value)  || 0;
  const cqConv  = parseInt(document.getElementById('cqConvert-'+ sid)?.value)  || 0;
  const mcqFull = parseInt(document.getElementById('mcqFull-'  + sid)?.value)  || 0;
  const mcqConv = parseInt(document.getElementById('mcqConvert-'+sid)?.value)  || 0;
  const passPct = parseFloat(document.getElementById('passPct-' + sid)?.value) || 33;

  const cqEffective  = (hasCq  ? (cqConv  || cqFull)  : 0);
  const mcqEffective = (hasMcq ? (mcqConv || mcqFull) : 0);
  const total = cqEffective + mcqEffective;

  let parts = [];
  if (hasCq)  parts.push('CQ ' + (cqFull  ? (cqConv  && cqConv  !== cqFull  ? `${cqFull}→${cqConv}`  : cqFull)  : '—') + ' marks');
  if (hasMcq) parts.push('MCQ ' + (mcqFull ? (mcqConv && mcqConv !== mcqFull ? `${mcqFull}→${mcqConv}` : mcqFull) : '—') + ' marks');
  const sumEl = document.getElementById('scc-summary-' + sid);
  const date = document.getElementById('examDate-' + sid)?.value;
  if (sumEl) sumEl.textContent = (parts.length ? parts.join(' + ') + (total ? ` = ${total}` : '') : 'Choose CQ or MCQ') + (date ? ' · ' + fmtDate(date) : '');
}

/* ── Read config from DOM ── */
function readSubjConfigs() {
  const selected = pickedList();
  const configs = [];
  for (const s of selected) {
    const sid    = s.subject_id;
    const hasCq  = !!document.getElementById('hasCq-'  + sid)?.checked;
    const hasMcq = !!document.getElementById('hasMcq-' + sid)?.checked;
    if (!hasCq && !hasMcq) return { sid, error: `Subject "${s.subject_name}" must have at least CQ or MCQ.` };

    const cqFull  = parseInt(document.getElementById('cqFull-'    + sid)?.value)  || 0;
    const cqConv  = parseInt(document.getElementById('cqConvert-' + sid)?.value)  || 0;
    const mcqFull = parseInt(document.getElementById('mcqFull-'   + sid)?.value)  || 0;
    const mcqConv = parseInt(document.getElementById('mcqConvert-'+ sid)?.value)  || 0;

    if (hasCq  && cqFull  < 1) return { sid, error: `CQ marks required for "${s.subject_name}".` };
    if (hasMcq && mcqFull < 1) return { sid, error: `MCQ marks required for "${s.subject_name}".` };
    if ([cqFull, cqConv, mcqFull, mcqConv].some(n => n > 200)) return { sid, error: `Marks of "${s.subject_name}" can not be more than 200.` };

    const durH = (document.getElementById('durationH-' + sid)?.value || '').trim();
    const durM = (document.getElementById('durationM-' + sid)?.value || '').trim();
    if (durH !== '' && (isNaN(durH) || Number(durH) < 0)) return { sid, error: `Duration hours is invalid for "${s.subject_name}".` };
    if (durM !== '' && (isNaN(durM) || Number(durM) < 0 || Number(durM) > 59)) return { sid, error: `Duration minutes must be between 0 and 59 for "${s.subject_name}".` };
    let durationMin = null;
    if (durH !== '' || durM !== '') {
      durationMin = (Number(durH || 0) * 60) + Number(durM || 0);
      if (durationMin <= 0) durationMin = null;
      else if (durationMin < 10 || durationMin > 360) return { sid, error: `Duration of "${s.subject_name}" must be between 10 minutes and 6 hours.` };
    }

    configs.push({
      subject_id:      sid,
      has_cq:          hasCq  ? 1 : 0,
      cq_full_marks:   hasCq  ? cqFull  : null,
      cq_convert_to:   (hasCq  && cqConv  > 0 && cqConv  !== cqFull)  ? cqConv  : null,
      has_mcq:         hasMcq ? 1 : 0,
      mcq_full_marks:  hasMcq ? mcqFull : null,
      mcq_convert_to:  (hasMcq && mcqConv > 0 && mcqConv !== mcqFull) ? mcqConv : null,
      exam_date:       document.getElementById('examDate-'  + sid)?.value || null,
      start_time:      document.getElementById('startTime-' + sid)?.value || null,
      duration_min:    durationMin,
      pass_percentage: parseFloat(document.getElementById('passPct-'+ sid)?.value) || 33,
    });
  }
  return { configs };
}

/* ── Step 4: build summary ── */
function buildSummary() {
  const name    = document.getElementById('wExamName').value.trim();
  const sesEl   = document.getElementById('wSession');
  const clsEl   = document.getElementById('wClass');
  const year    = sesEl.options[sesEl.selectedIndex]?.dataset?.year || '';
  const clsLabel= clsEl.options[clsEl.selectedIndex]?.text || '';
  const finalName = name.includes(year) ? name : name + ' ' + year;
  const grpEl   = document.getElementById('wGroup');
  const grpLabel = grpEl.options[grpEl.selectedIndex]?.text;
  const classNum = parseInt(clsEl.options[clsEl.selectedIndex]?.dataset?.num || '0');

  const { configs, error } = readSubjConfigs();
  if (error) return null;

  const selectedSubs = pickedList();
  const notes = scheduleNotes(configs);
  let html = `
  <div class="esb-title">Exam Summary</div>
  <div class="esb-row"><div class="esb-row-label">Exam Name</div><div class="esb-row-value"><strong style="font-size:15px;color:var(--primary)">${esc(finalName)}</strong></div></div>
  <div class="esb-row"><div class="esb-row-label">Class</div><div class="esb-row-value">${esc(clsLabel)}${classNum >= EMS.groupFrom ? ' &nbsp;· ' + esc(grpLabel) : ''}</div></div>
  <div class="esb-row"><div class="esb-row-label">Session</div><div class="esb-row-value">${esc(sesEl.options[sesEl.selectedIndex]?.text || '')}</div></div>
  <div class="esb-row"><div class="esb-row-label">Subjects</div><div class="esb-row-value">
    <div class="esb-subs">${selectedSubs.map((s, i) => `<div>
      <strong>${esc(s.subject_name)}</strong>
      <span>${(configs[i].cq_convert_to || configs[i].cq_full_marks || 0) + (configs[i].mcq_convert_to || configs[i].mcq_full_marks || 0)} marks</span>
      <span>${configs[i].exam_date ? fmtDate(configs[i].exam_date) + (configs[i].start_time ? ', ' + fmtTime(configs[i].start_time) : '') : 'No date'}</span></div>`).join('')}</div>
  </div></div>
  ${notes.length ? `<div class="alert alert-warning" style="margin:10px 0"><i class="fas fa-triangle-exclamation"></i><div>${notes.slice(0, 6).map(esc).join('<br>')}${notes.length > 6 ? `<br>and ${notes.length - 6} more` : ''}</div></div>` : ''}
  <div class="esb-row"><div class="esb-row-label">Status</div><div class="esb-row-value"><span class="badge badge-amber"><i class="fas fa-clock"></i> Draft</span> (not visible to students yet)</div></div>
  `;

  document.getElementById('examSummaryBox').innerHTML = html;
  return configs;
}

/* ── Wizard navigation ── */
async function wizStep(dir) {
  if (wizBusy) return; // the last tap is still working
  wizBusy = true;
  try { await moveStep(dir); } finally { wizBusy = false; }
}

async function moveStep(dir) {
  if (wizardStep === 3) saveTyped();
  const next = wizardStep + dir;

  // ── Validate before moving forward ──
  if (dir > 0) {
    if (wizardStep === 1) {
      const name = document.getElementById('wExamName').value.trim();
      const ses  = document.getElementById('wSession').value;
      const cls  = document.getElementById('wClass').value;
      if (!name) { showToast('warning','Required','Please enter an exam name.'); return; }
      if (!ses)  { showToast('warning','Required','Please select a session.'); return; }
      if (!cls)  { showToast('warning','Required','Please select a class.'); return; }
      // Load subjects for step 2 if class just selected
      if (!await loadSubjectPicker()) return;
    }

    if (wizardStep === 2) {
      if (selSubjIds.length === 0) { showToast('warning','No Subjects','Please select at least one subject.'); return; }
      buildConfigCards();
    }

    if (wizardStep === 3) {
      const { sid, error } = readSubjConfigs();
      if (error) {
        showToast('warning','Incomplete', error);
        if (!document.getElementById('scc-body-' + sid).classList.contains('open')) toggleScc(sid); // show where
        document.getElementById('scc-' + sid).scrollIntoView({ block: 'center' });
        return;
      }
      // Save to state so summary can use them
      const result = buildSummary();
      if (!result) return;
    }

    if (wizardStep === 4) {
      // Final submit
      await submitExam();
      return;
    }
  }

  wizardStep = next;
  updateWizardUI();
  document.getElementById('wizardPanel').scrollIntoView({ block: 'start' });
}

function updateWizardUI() {
  // Update step indicators
  [1,2,3,4].forEach(i => {
    const el = document.getElementById('ws' + i);
    if (!el) return;
    el.classList.remove('active','done');
    if (i < wizardStep)     el.classList.add('done');
    else if (i === wizardStep) el.classList.add('active');
  });

  // Show/hide step bodies
  [1,2,3,4].forEach(i => {
    document.getElementById('wsBody' + i)?.classList.toggle('active', i === wizardStep);
  });

  // Back button
  const back = document.getElementById('btnWizBack');
  back.style.display = wizardStep > 1 ? '' : 'none';

  // Next button label
  const next = document.getElementById('btnWizNext');
  if (wizardStep === 4) {
    next.innerHTML = '<i class="fas fa-circle-check"></i> Create Exam';
    next.className = 'btn btn-success';
  } else {
    next.innerHTML = 'Next <i class="fas fa-arrow-right"></i>';
    next.className = 'btn btn-primary';
  }
}

/* ── Final submit ── */
async function submitExam() {
  const { configs, error } = readSubjConfigs();
  if (error) { showToast('warning','Incomplete',error); wizardStep = 3; updateWizardUI(); return; }

  const name      = document.getElementById('wExamName').value.trim();
  const sessionId = document.getElementById('wSession').value;
  const classId   = document.getElementById('wClass').value;
  const groupId   = document.getElementById('wGroup')?.value || '';

  const btn = document.getElementById('btnWizNext');
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Creating…';
  btn.disabled  = true;

  const r = await ajax({
    action:     'create_exam',
    exam_name:  name,
    session_id: sessionId,
    class_id:   classId,
    group_id:   groupId,
    subjects:   JSON.stringify(configs),
  });

  btn.disabled = false;
  updateWizardUI();

  if (!r.ok) {
    showToast('danger','Error', r.msg);
    return;
  }

  // Show the new exam in the list
  toggleWizard(true);
  document.getElementById('fSession').value = sessionId;
  document.getElementById('fClass').value   = '0';
  setStatusFilter(document.querySelector('.rs-stab[data-status=""]'), '');
  loadExams();
  showToast('success','Exam Created!', r.msg, 8000);
}

document.addEventListener('keydown', e => { if (e.key === 'Escape' && openExam && !document.querySelector('.ems-modal-bd')) closeDrawer(); });

/* ================================================================
   INIT
   ================================================================ */
loadExams();
