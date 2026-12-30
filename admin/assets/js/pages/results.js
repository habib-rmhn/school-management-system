/* EMS admin - results page */
/* ================================================================
   EMS — Publish Results JS
   ================================================================ */
const AJAX = EMS.base + '/admin/ajax/results';
const BASE = EMS.base;

const getToken = ()  => document.getElementById('csrfToken').value;
const setToken = (t) => { if(t) document.getElementById('csrfToken').value = t; };

async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if(v!==null && v!==undefined) fd.append(k, String(v)); });
  const r = await fetch(AJAX, {method:'POST', body:fd});
  const j = await r.json();
  setToken(j.csrf);
  return j;
}

const esc = s => String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const fmtDate = d => d ? new Date(d.slice(0,10)+'T00:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : '—';
const fmtDateTime = dt => dt ? new Date(dt.replace(' ','T')).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}) : '—';

/* ================================================================
   STATE
   ================================================================ */
let allExams     = [];
let statusFilter = '';
let previewExam  = null;     // currently previewing
let previewData  = null;     // { exam, subjects, students, marks, summaries, stats }
let visibleSubjs = new Set();// which subject columns to show

/* ================================================================
   FILTER & LOAD
   ================================================================ */
function onFilter() { loadExams(); }

function setStatus(btn, status) {
  statusFilter = status;
  pager.first();
  document.querySelectorAll('.rs-stab').forEach(b => b.classList.toggle('active', b===btn));
  renderCards();
}

const pager = EMS.pager({ after: 'examsGrid', key: 'results', sizes: [12, 24, 48], draw: () => renderCards() });
let request = 0;

/* Rank list for the class and the notice board. In Class 9 and 10 there is also one list for all groups together. */
function resultListButtons(e, cls) {
  const url = `${BASE}/admin/pdf/results?exam_id=${e.exam_id}`;
  return `<a class="${cls}" href="${url}" target="_blank" title="Students in rank order, to print for the class and notice board"><i class="fas fa-ranking-star"></i> Result List</a>` +
    (e.group_name ? ` <a class="${cls}" href="${url}&whole=1" target="_blank" title="Every group of the class in one list"><i class="fas fa-ranking-star"></i> All Groups List</a>` : '');
}

async function loadExams(quiet) {
  const mine = ++request;
  const sid = document.getElementById('selSession').value;
  const cid = document.getElementById('selClass').value;
  if (quiet !== true) { pager.first(); pager.clear(); setGrid('<div class="rs-empty" style="grid-column:1/-1"><i class="fas fa-spinner spin"></i><h3>Loading…</h3><p></p></div>'); }
  try {
    const r = await ajax({action:'fetch_exams_for_results', session_id:sid, class_id:cid});
    if (mine !== request) return;
    if (!r.ok) {
      setGrid(`<div class="rs-empty" style="grid-column:1/-1"><i class="fas fa-triangle-exclamation"></i><h3>Could not load the list</h3><p>${esc(r.msg)}</p><button class="btn btn-primary" onclick="loadExams()">Try again</button></div>`);
      return;
    }
    allExams = r.exams || [];
    renderCards();
  } catch(e) {
    setGrid('<div class="rs-empty" style="grid-column:1/-1"><i class="fas fa-triangle-exclamation"></i><h3>Load Failed</h3><p>Check your connection and try again.</p></div>');
  }
}

function renderCards() {
  let list = statusFilter ? allExams.filter(e => e.status === statusFilter) : allExams;
  document.getElementById('totalCount').textContent = list.length + ' exam' + (list.length!==1?'s':'');

  const rows = pager.slice(list);
  if (!list.length) {
    setGrid(`<div class="rs-empty" style="grid-column:1/-1">
      <i class="fas fa-${allExams.length?'filter-circle-xmark':'file-circle-question'}"></i>
      <h3>${allExams.length?'No exams match filter':'No exams found'}</h3>
      <p>${allExams.length?'Try changing the session, class or status filter.':'Create exams first from the Exams page.'}</p>
    </div>`);
    return;
  }
  setGrid(rows.map(examCardHTML).join(''));
}

function setGrid(h) { document.getElementById('examsGrid').innerHTML = h; }

/* ── Exam Card ── */
function examCardHTML(e) {
  const status       = e.status; // draft | ongoing | published
  const pub          = status === 'published';
  const isOngoing    = status === 'ongoing';
  const isDraft      = status === 'draft';
  const statusClass  = pub ? 'ecb-published' : (isOngoing ? 'ecb-ongoing' : 'ecb-draft');
  const cardClass    = pub ? 'is-published' : (isOngoing ? 'is-ongoing' : '');
  const stripClass   = pub ? 'ec-strip-published' : (isOngoing ? 'ec-strip-ongoing' : 'ec-strip-draft');
  const statusIcon   = pub ? 'fa-circle-check' : (isOngoing ? 'fa-spinner' : 'fa-clock');
  const statusLabel  = pub ? 'Published' : (isOngoing ? 'On-going' : 'Draft');
  const total       = parseInt(e.total_enrolled)     || 0;
  const withMarks   = parseInt(e.students_with_marks) || 0;
  const results     = parseInt(e.results_count)       || 0;
  const subjects    = parseInt(e.subject_count)       || 0;
  const pct         = total > 0 ? Math.round(withMarks/total*100) : 0;
  const barCls      = pct===100?'ecb-full':pct>0?'ecb-partial':'ecb-none';

  // Completion readiness chip
  let readChip = '';
  if (!pub) {
    if (pct === 100) {
      readChip = `<span class="ec-chip" style="background:var(--green-bg);border-color:var(--green-border);color:var(--green)"><i class="fas fa-circle-check"></i> Ready to publish</span>`;
    } else if (withMarks > 0) {
      readChip = `<span class="ec-chip" style="background:var(--amber-bg);border-color:var(--amber-border);color:var(--amber)"><i class="fas fa-triangle-exclamation"></i> ${total-withMarks} missing marks</span>`;
    } else {
      readChip = `<span class="ec-chip" style="background:var(--red-bg);border-color:var(--red-border);color:var(--red)"><i class="fas fa-xmark"></i> No marks entered</span>`;
    }
  }

  return `
  <div class="exam-card ${cardClass}" id="ec-${e.exam_id}">
    <div class="ec-strip ${stripClass}"></div>
    <div class="ec-body">
      <div class="ec-head">
        <div class="ec-name">${esc(e.exam_name)}</div>
        <div class="ec-badge ${statusClass}">
          <i class="fas ${statusIcon}"></i>
          ${statusLabel}
        </div>
      </div>

      <div class="ec-meta">
        <div class="ec-chip"><i class="fas fa-chalkboard"></i>${esc(e.class_label)}${e.group_name?` · ${esc(e.group_name)}`:''}</div>
        <div class="ec-chip"><i class="fas fa-calendar-alt"></i>${esc(e.session_label)}</div>
        <div class="ec-chip"><i class="fas fa-book"></i>${subjects} subject${subjects!==1?'s':''}</div>
        ${readChip}
      </div>

      ${total > 0 ? `
      <div class="ec-completion">
        <div class="ec-completion-meta">
          <span class="ec-completion-label"><i class="fas fa-pencil" style="font-size:11px;color:var(--text-muted)"></i> Marks entered</span>
          <span class="ec-completion-count">${withMarks} / ${total} students (${pct}%)</span>
        </div>
        <div class="ec-bar-track"><div class="ec-bar-fill ${barCls}" style="width:${pct}%"></div></div>
      </div>` : ''}

      ${pub && e.published_at ? `
      <div class="ec-pub-date">
        <i class="fas fa-circle-check"></i> Published ${fmtDateTime(e.published_at)}
        ${results > 0 ? ` · ${results} student results` : ''}
      </div>` : ''}
    </div>

    <div class="ec-footer">
      <button class="ec-btn" onclick='openPreview(${e.exam_id})'>
        <i class="fas fa-eye"></i> ${pub ? 'View Results' : 'Review'}
      </button>
      ${isDraft
        ? `<button class="ec-btn" style="color:var(--primary);border-color:var(--primary);background:var(--primary-xlight)" onclick='startOngoing(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-play"></i> Start On-going
           </button>`
        : isOngoing
        ? `<button class="ec-btn ec-btn-green" onclick='openPreview(${e.exam_id},true)'>
             <i class="fas fa-paper-plane"></i> Publish Results
           </button>
           <button class="ec-btn" onclick='revertToDraft(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-rotate-left"></i> Revert to Draft
           </button>`
        : `<button class="ec-btn" onclick='doUnpublish(${e.exam_id},${EMS.arg(e.exam_name)})'>
             <i class="fas fa-rotate-left"></i> Unpublish
           </button>`
      }
      <a class="ec-btn ec-btn-marks" href="${BASE}/admin/marks?exam_id=${e.exam_id}">
        <i class="fas fa-pencil"></i> Edit Marks
      </a>
      ${pub ? `<a class="ec-btn" href="${BASE}/admin/pdf/exam-documents?type=marksheet&exam_id=${e.exam_id}" title="One marksheet for every student"><i class="fas fa-download"></i> Marksheets</a>` : ''}
      ${results > 0 ? resultListButtons(e, 'ec-btn') : ''}
    </div>
  </div>`;
}

/* ================================================================
   PREVIEW DRAWER
   ================================================================ */
async function openPreview(examId, autoScroll) {
  previewExam = examId;
  previewData = null;
  visibleSubjs.clear();

  // Open drawer
  document.getElementById('pvOverlay').classList.add('open');
  document.getElementById('pvDrawer').classList.add('open');
  document.body.style.overflow = 'hidden';

  // Reset content
  document.getElementById('pdTitle').textContent = 'Loading…';
  document.getElementById('pdSub').innerHTML = '';
  document.getElementById('pdReadiness').innerHTML = '';
  document.getElementById('pdStats').innerHTML = '';
  document.getElementById('pvSubjFilter').innerHTML = '';
  document.getElementById('pdBody').innerHTML = '<div class="pd-loading"><i class="fas fa-spinner spin"></i><p>Loading result sheet…</p></div>';
  document.getElementById('pdFooter').innerHTML = '';

  const r = await ajax({action:'get_result_preview', exam_id:examId});
  if (previewExam !== examId) return; // closed, or another exam was opened
  if (!r.ok) {
    document.getElementById('pdBody').innerHTML =
      `<div class="pd-loading"><i class="fas fa-triangle-exclamation" style="color:var(--red)"></i><p>${esc(r.msg)}</p></div>`;
    return;
  }

  previewData = r;
  renderPreview(autoScroll);
}

function renderPreview(autoScroll) {
  const { exam, subjects, students, marks, summaries, stats } = previewData;
  const pub       = exam.status === 'published';
  const isOngoing = exam.status === 'ongoing';
  const statusBadgeCls = pub ? 'badge-green' : (isOngoing ? 'badge-blue' : 'badge-amber');
  const statusLabel    = pub ? 'Published' : (isOngoing ? 'On-going' : 'Draft');

  // Init visible subjects (all visible by default)
  subjects.forEach(s => visibleSubjs.add(parseInt(s.exam_subject_id)));

  // Header
  document.getElementById('pdTitle').textContent = exam.exam_name;
  document.getElementById('pdSub').innerHTML =
    `<span class="badge ${statusBadgeCls}">${statusLabel}</span>
     <span>${esc(exam.class_label)}</span>
     ${exam.group_name?`<span>· ${esc(exam.group_name)}</span>`:''}
     <span>· ${esc(exam.session_label)}</span>`;

  // Readiness strip
  renderReadiness();

  // Stats
  const passCount = Object.values(summaries).filter(s=>s.overall_status==='pass').length;
  const failCount = Object.values(summaries).filter(s=>s.overall_status==='fail').length;
  const gpas = Object.values(summaries).map(s=>parseFloat(s.gpa||0)).filter(g=>g>0);
  const avgGpa = gpas.length ? (gpas.reduce((a,b)=>a+b,0)/gpas.length).toFixed(2) : '—';

  document.getElementById('pdStats').innerHTML =
    `<div class="pd-stat"><div class="pd-stat-val">${stats.total_students}</div><div class="pd-stat-lbl">Total Students</div></div>
     <div class="pd-stat"><div class="pd-stat-val">${stats.complete_count}</div><div class="pd-stat-lbl">Marks Complete</div></div>
     <div class="pd-stat" style="border-color:var(--green-border)"><div class="pd-stat-val" style="color:var(--green)">${passCount}</div><div class="pd-stat-lbl">Passing</div></div>
     <div class="pd-stat" style="border-color:var(--red-border)"><div class="pd-stat-val" style="color:var(--red)">${failCount}</div><div class="pd-stat-lbl">Failing</div></div>
     <div class="pd-stat" style="border-color:var(--purple-border)"><div class="pd-stat-val" style="color:var(--purple)">${avgGpa}</div><div class="pd-stat-lbl">Avg GPA</div></div>`;

  // Subject column toggles
  let sfHtml = '<span style="font-size:12px;font-weight:600;color:var(--text-muted);align-self:center;white-space:nowrap;margin-right:4px">Columns:</span>';
  subjects.forEach(s => {
    sfHtml += `<button class="pv-subj-toggle active" id="stgl-${s.exam_subject_id}"
               onclick='toggleSubjCol(${s.exam_subject_id},this)'>
               ${esc(s.subject_name)}${s.subject_code?` <span style="opacity:.6;font-size:10px">${esc(s.subject_code)}</span>`:''}
             </button>`;
  });
  document.getElementById('pvSubjFilter').innerHTML = sfHtml;

  renderTable();
  renderFooter();

  if (autoScroll) {
    document.getElementById('pdFooter').scrollIntoView({behavior:'smooth', block:'nearest'});
  }
}

/* ── Readiness strip ── */
function renderReadiness() {
  const { stats, exam } = previewData;
  const pub     = exam.status === 'published';
  const isDraft = exam.status === 'draft';
  let html = '';

  if (pub) {
    html = `<div class="alert alert-success" style="margin:0">
      <i class="fas fa-circle-check"></i>
      <div><strong>Results are live.</strong> Students can view their results. Marks are locked. Use Unpublish to make changes.</div>
    </div>`;
  } else if (isDraft) {
    html = `<div class="alert alert-warning" style="margin:0">
      <i class="fas fa-circle-info"></i>
      <div><strong>This exam is still a draft.</strong> Teachers are entering marks now. When they have finished, move it to <strong>On-going</strong> to check and publish the results.</div>
    </div>`;
  } else if (stats.missing_count === 0) {
    html = `<div class="alert alert-success" style="margin:0">
      <i class="fas fa-circle-check"></i>
      <div><strong>Ready to publish!</strong> All ${stats.total_students} students have marks entered for all ${stats.total_subjects} subjects.</div>
    </div>`;
  } else {
    const names = (stats.missing_list||[]).slice(0,3).map(m =>
      `<strong>${esc(m.name)}</strong> (missing: ${esc(m.missing.join(', '))})`).join('; ');
    const more  = (stats.missing_list||[]).length > 3 ? ` and ${(stats.missing_list||[]).length-3} more…` : '';
    html = `<div class="alert alert-warning" style="margin:0">
      <i class="fas fa-triangle-exclamation"></i>
      <div>
        <strong>${stats.missing_count} student${stats.missing_count!==1?'s':''} have incomplete marks.</strong>
        You can still publish — those students will show <em>N/A</em> for missing subjects.
        <div style="margin-top:6px;font-size:12.5px;line-height:1.6">${names}${more}</div>
      </div>
    </div>`;
  }
  document.getElementById('pdReadiness').innerHTML = html;
}

/* ── Toggle subject column ── */
function toggleSubjCol(esId, btn) {
  esId = parseInt(esId);
  if (visibleSubjs.has(esId)) {
    if (visibleSubjs.size === 1) return; // keep at least one
    visibleSubjs.delete(esId);
    btn.classList.remove('active');
  } else {
    visibleSubjs.add(esId);
    btn.classList.add('active');
  }
  renderTable();
}

/* ── Result table ── */
function renderTable() {
  const { subjects, students, marks, summaries, not_taken } = previewData;
  const visSubjs = subjects.filter(s => visibleSubjs.has(parseInt(s.exam_subject_id)));

  // Header
  let thHtml = `<th style="width:34px" class="tc">Rank</th>
    <th>Student</th>`;
  visSubjs.forEach(s => {
    const eff = (parseInt(s.cq_convert_to||s.cq_full_marks)||0) + (parseInt(s.mcq_convert_to||s.mcq_full_marks)||0);
    thHtml += `<th class="tc">${esc(s.subject_name)}<br><span style="font-weight:400;font-size:9.5px;opacity:.7">${s.subject_code||''}${eff?' / '+eff:''}${s.has_mcq&&s.has_cq?' CQ+MCQ':s.has_mcq?' MCQ':' CQ'}</span></th>`;
  });
  thHtml += `<th class="tc">GPA</th><th class="tc">Total</th><th class="tc">Result</th>`;

  // Sort students: summaries first by rank, then rest alphabetically
  const rankedIds = new Set(Object.keys(summaries).map(Number));
  const ranked    = students
    .filter(s => rankedIds.has(s.enrollment_id))
    .sort((a,b) => {
      const ra = parseInt(summaries[a.enrollment_id]?.position||999);
      const rb = parseInt(summaries[b.enrollment_id]?.position||999);
      return ra - rb;
    });
  const unranked = students.filter(s => !rankedIds.has(s.enrollment_id));
  const sorted   = [...ranked, ...unranked];

  let tbHtml = '';
  sorted.forEach((st, i) => {
    const eid     = st.enrollment_id;
    const summary = summaries[eid];
    const hasAll  = visSubjs.every(s => not_taken[eid]?.[s.exam_subject_id] || marks[eid]?.[s.exam_subject_id]?.total_marks != null);
    const rank    = summary ? parseInt(summary.position||0) : 0;

    const rankHtml = rank
      ? `<span class="rank-sm ${rank===1?'r-1':rank===2?'r-2':rank===3?'r-3':'r-n'}">${rank}</span>`
      : `<span class="rank-sm r-n">—</span>`;

    let subjectTds = '';
    visSubjs.forEach(s => {
      const esId = parseInt(s.exam_subject_id);
      const m    = marks[eid]?.[esId];
      if (not_taken[eid]?.[esId]) { subjectTds += '<td class="tc" style="color:var(--text-light)">—</td>'; return; }
      if (!m || m.total_marks == null) {
        subjectTds += `<td class="tc"><span class="missing-cell"><i class="fas fa-triangle-exclamation"></i>N/A</span></td>`;
        return;
      }
      const gc = gradeClass(m.grade);
      const tot = parseFloat(m.total_marks).toFixed(1);
      // MCQ / CQ breakdowns
      let detail = '';
      if (s.has_mcq && s.has_cq) {
        detail = `<div style="font-size:10px;color:var(--text-light);margin-top:2px">MCQ:${parseFloat(m.mcq_marks_converted||0).toFixed(1)} CQ:${parseFloat(m.cq_marks_converted||0).toFixed(1)}</div>`;
      }
      subjectTds += `<td class="tc">
        <span class="gb-sm ${gc}">${esc(m.grade||'—')}</span>
        <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">${tot}</div>
        ${detail}
      </td>`;
    });

    const gpa = summary ? parseFloat(summary.gpa).toFixed(2) : '—';
    const tot = summary ? parseFloat(summary.total_marks).toFixed(1) : '—';
    const st_class = summary?.overall_status;
    const gpaCls = gpaClass(summary?.gpa);

    tbHtml += `<tr class="${!hasAll?'row-missing':''}">
      <td class="tc">${rankHtml}</td>
      <td>
        <div style="font-weight:700;font-size:13.5px">${esc(st.full_name)}</div>
        <div style="font-size:11.5px;color:var(--text-muted)">${esc(st.student_id)} · Roll ${st.roll_number||'—'}</div>
      </td>
      ${subjectTds}
      <td class="tc">${gpa !== '—' ? `<span class="gpa-sm ${gpaCls}">${gpa}</span>` : '<span style="color:var(--text-light)">—</span>'}</td>
      <td class="tc" style="font-weight:700">${tot}</td>
      <td class="tc">
        ${st_class==='pass'?'<span class="pv-pass"><i class="fas fa-circle-check"></i> Pass</span>'
          :st_class==='fail'?'<span class="pv-fail"><i class="fas fa-circle-xmark"></i> Fail</span>'
          :'<span class="pv-miss"><i class="fas fa-minus"></i> —</span>'}
      </td>
    </tr>`;
  });

  document.getElementById('pdBody').innerHTML =
    `<table class="pv-table">
       <thead><tr>${thHtml}</tr></thead>
       <tbody>${tbHtml || '<tr><td colspan="99" style="text-align:center;padding:32px;color:var(--text-muted)">No data to display.</td></tr>'}</tbody>
     </table>`;
}

/* ── Drawer footer ── */
function renderFooter() {
  const { exam, stats } = previewData;
  const pub       = exam.status === 'published';
  const isOngoing = exam.status === 'ongoing';
  const isDraft   = exam.status === 'draft';

  let html;
  if (pub) {
    html = `<div class="pd-footer-info">
         <i class="fas fa-lock" style="color:var(--green)"></i>
         <strong>Results are published.</strong> Marks locked. Students can view results now.
       </div>
       <button class="btn btn-outline" onclick='doUnpublish(${exam.exam_id},${EMS.arg(exam.exam_name)})'>
         <i class="fas fa-rotate-left"></i> Unpublish
       </button>
       <a class="btn btn-outline" href="${BASE}/admin/marks?exam_id=${exam.exam_id}">
         <i class="fas fa-pencil"></i> View Marks
       </a>`;
  } else if (isDraft) {
    html = `<div class="pd-footer-info">
         <i class="fas fa-circle-info" style="color:var(--primary)"></i>
         Move this exam to <strong>On-going</strong> before results can be published.
       </div>
       <button class="btn btn-primary" onclick='startOngoing(${exam.exam_id},${EMS.arg(exam.exam_name)})'>
         <i class="fas fa-play"></i> Start On-going
       </button>`;
  } else {
    html = `<div class="pd-footer-info">
         ${stats.missing_count > 0
           ? `<span class="unsaved-dot" style="background:var(--amber);width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:5px"></span>
              <strong>${stats.missing_count}</strong> student${stats.missing_count!==1?'s':''} with missing marks.`
           : `<i class="fas fa-circle-check" style="color:var(--green)"></i> All marks entered — ready!`}
       </div>
       <a class="btn btn-outline" href="${BASE}/admin/marks?exam_id=${exam.exam_id}">
         <i class="fas fa-pencil"></i> Edit Marks
       </a>
       <button class="btn btn-outline" onclick='revertToDraft(${exam.exam_id},${EMS.arg(exam.exam_name)})'>
         <i class="fas fa-rotate-left"></i> Revert to Draft
       </button>
       <button class="btn btn-success" onclick='doPublish(${exam.exam_id},${EMS.arg(exam.exam_name)},${stats.missing_count})'>
         <i class="fas fa-paper-plane"></i> Publish Results
       </button>`;
  }
  if (Object.keys(previewData.summaries).length) html += resultListButtons(exam, 'btn btn-outline');
  document.getElementById('pdFooter').innerHTML = html;
}

function closePreview() {
  document.getElementById('pvOverlay').classList.remove('open');
  document.getElementById('pvDrawer').classList.remove('open');
  document.body.style.overflow = '';
  previewExam = null;
  previewData = null;
}

/* ================================================================
   ACTIONS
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
      closePreview();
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
      closePreview();
      loadExams(true);
      showToast('info','Moved to Draft', r.msg);
    }
  });
}

async function doPublish(examId, name, missingCount) {
  const hasGap = missingCount > 0;
  window.openModal({
    icon: hasGap ? 'fa-triangle-exclamation' : 'fa-paper-plane',
    iconClass: hasGap ? 'icon-warning' : 'icon-success',
    title: 'Publish Results?',
    subtitle: name,
    body: hasGap
      ? `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
           <strong>${missingCount} student${missingCount!==1?'s':''}</strong> have incomplete marks.
           They will appear in the result sheet with <em>N/A</em> for missing subjects.<br><br>
           You can still publish and complete the missing marks later, or go back and enter them first.
         </p>`
      : `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
           All marks are complete. Publishing will:<br><br>
           <strong>• Lock all marks</strong> — teachers can no longer edit<br>
           <strong>• Calculate ranks &amp; GPA</strong> for every student<br>
           <strong>• Make results visible</strong> to students immediately
         </p>`,
    confirmLabel: hasGap ? 'Publish Anyway' : 'Publish Results',
    confirmClass: hasGap ? 'btn-outline' : 'btn-success',
    onConfirm: async () => {
      showToast('info', 'Publishing…', 'Locking marks and rebuilding summaries…', 8000);
      const r = await ajax({action:'publish_results', exam_id:examId, force:1});
      if (!r.ok) { showToast('danger','Publish Failed', r.msg); return; }
      closePreview();
      loadExams(true);
      showToast('success','Results Published!', r.msg);
    }
  });
}

async function doUnpublish(examId, name) {
  window.openModal({
    icon: 'fa-rotate-left', iconClass: 'icon-warning',
    title: 'Unpublish Results?', subtitle: name,
    body: `<p style="font-size:14px;color:var(--text-sub);line-height:1.6">
      Unpublishing will:<br><br>
      <strong>• Hide results</strong> from students immediately<br>
      <strong>• Unlock all marks</strong> — you can correct them<br><br>
      Results summaries are kept — republishing will recalculate everything.
    </p>`,
    confirmLabel: 'Yes, Unpublish', confirmClass: 'btn-outline',
    onConfirm: async () => {
      const r = await ajax({action:'unpublish_results', exam_id:examId});
      if (!r.ok) { showToast('danger','Error', r.msg); return; }
      closePreview();
      loadExams(true);
      showToast('info','Unpublished', r.msg);
    }
  });
}

/* ── Grade helpers ── */
function gradeClass(g) {
  return {'A+':'g-ap','A':'g-a','A-':'g-am','B':'g-b','C':'g-c','D':'g-d','F':'g-f'}[g]||'g-blank';
}
function gpaClass(gp) {
  gp = parseFloat(gp);
  if (gp>=5)   return 'gpa-5';
  if (gp>=4)   return 'gpa-4';
  if (gp>=3.5) return 'gpa-35';
  if (gp>=3)   return 'gpa-3';
  if (gp>=2)   return 'gpa-2';
  if (gp>=1)   return 'gpa-1';
  return 'gpa-0';
}

/* ================================================================
   INIT
   ================================================================ */
loadExams();
