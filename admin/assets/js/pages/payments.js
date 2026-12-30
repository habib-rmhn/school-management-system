/* EMS admin - payments page */
/* ════════════════════════════════════════════════════════════════
   PAYMENTS — Full AJAX JS
   ════════════════════════════════════════════════════════════════ */
const AJAX_URL = EMS.base + '/admin/ajax/payments';
const BASE_JS  = EMS.base;
const AVT_M    = EMS.base + '/assets/images/student-avatar-m.jpg';
const AVT_F    = EMS.base + '/assets/images/student-avatar-f.jpg';

let currentStudents = [];
let statusFilter     = '';
let searchDebounce   = null;
let dueMode          = 'single';
let activeLedgerEnrollmentId = null;
let activeRecordDueId        = null;
let activeRecordRemaining    = 0;
let listRequest  = 0;      // number of the newest list request; older answers are ignored
let editingDueId = null;   // set while the fee form is changing an existing fee
let ledger       = null;   // what the open student drawer shows

/* ── CSRF ── */
function getToken() { return document.getElementById('csrfToken').value; }
function setToken(t){ document.getElementById('csrfToken').value = t; }

/* ── AJAX ── */
async function ajax(data) {
  data.csrf_token = getToken();
  const fd = new FormData();
  Object.entries(data).forEach(([k,v]) => { if (v !== null && v !== undefined) fd.append(k, v); });
  const res  = await fetch(AJAX_URL, { method:'POST', body:fd });
  const json = await res.json();
  if (json.csrf) setToken(json.csrf);
  return json;
}

function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function money(n) { return '৳ ' + Number(n||0).toLocaleString('en-BD', {minimumFractionDigits:2, maximumFractionDigits:2}); }
function moneyShort(n) { n = Number(n||0); return '৳ ' + (n % 1 === 0 ? n.toLocaleString('en-BD') : n.toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:2})); }

/* ════════════════════════════════════════════════════════════════
   FILTER HANDLING
   ════════════════════════════════════════════════════════════════ */
function onClassChangeFilter() {
  const sel = document.getElementById('selClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset?.num || '0');
  document.getElementById('groupFilterWrap').style.display = (num >= EMS.groupFrom) ? '' : 'none';
  if (num < EMS.groupFrom) document.getElementById('selGroup').value = '0';
  onFilterChange();
}

function onFilterChange() { loadStudents(); }

function setStatusFilter(btn, status) {
  statusFilter = status;
  document.querySelectorAll('.pay-chip').forEach(c => c.classList.toggle('active', c === btn));
  loadStudents();
}

function debouncedSearch() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => loadStudents(), 350);
}

/* ════════════════════════════════════════════════════════════════
   LOAD STUDENTS LIST
   ════════════════════════════════════════════════════════════════ */
const pager = EMS.pager({ inside: 'payPager', key: 'payments', draw: () => renderTable(), top: 'payListTop' });
let lastFilter = '';

async function loadStudents(quiet) {
  const mine = ++listRequest;
  const sessionId = document.getElementById('selSession').value;
  const classId   = document.getElementById('selClass').value;
  const groupId   = document.getElementById('selGroup')?.value || '0';
  const search    = document.getElementById('paySearch').value.trim();

  const filter = [sessionId, classId, groupId, statusFilter, search].join('|');
  if (filter !== lastFilter) { lastFilter = filter; pager.first(); }

  if (quiet !== true) document.getElementById('studentsBody').innerHTML =
    '<tr><td colspan="7" style="text-align:center;padding:48px"><i class="fas fa-spinner spin" style="font-size:24px;color:var(--text-muted)"></i></td></tr>';

  const r = await ajax({ action:'fetch_students', session_id:sessionId, class_id:classId, group_id:groupId, status:statusFilter, search });
  if (mine !== listRequest) return;
  if (!r.ok) {
    pager.clear();
    document.getElementById('studentsBody').innerHTML =
      `<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--red)"><i class="fas fa-triangle-exclamation"></i> ${esc(r.msg)}</td></tr>`;
    return;
  }

  currentStudents = r.students || [];
  renderStats(r.summary);
  renderTable();
  renderDueDropdown();
}

/* ── Summary stat cards ── */
function renderStats(summary) {
  document.getElementById('payStats').innerHTML = `
    <div class="pay-stat">
      <div class="pay-stat-icon si-blue"><i class="fas fa-file-invoice-dollar"></i></div>
      <div><div class="pay-stat-val">${moneyShort(summary.total_due)}</div><div class="pay-stat-lbl">Total Fees</div></div>
    </div>
    <div class="pay-stat">
      <div class="pay-stat-icon si-green"><i class="fas fa-circle-check"></i></div>
      <div><div class="pay-stat-val" style="color:var(--green)">${moneyShort(summary.total_paid)}</div><div class="pay-stat-lbl">Total Collected</div></div>
    </div>
    <div class="pay-stat">
      <div class="pay-stat-icon si-red"><i class="fas fa-triangle-exclamation"></i></div>
      <div><div class="pay-stat-val" style="color:var(--red)">${moneyShort(summary.total_balance)}</div><div class="pay-stat-lbl">Still to Collect</div></div>
    </div>
    <div class="pay-stat">
      <div class="pay-stat-icon si-amber"><i class="fas fa-users"></i></div>
      <div><div class="pay-stat-val">${summary.owing}<span style="font-size:12px;color:var(--text-muted);font-weight:500"> / ${summary.students}</span></div><div class="pay-stat-lbl">Students who owe money</div></div>
    </div>`;
}

function jsArg(s) { return encodeURIComponent(String(s ?? '')); }
function fromJsArg(s) { try { return decodeURIComponent(String(s ?? '')); } catch(e) { return String(s ?? ''); } }

/* ── Render table rows ── */
function renderTable() {
  const tbody = document.getElementById('studentsBody');
  document.getElementById('resultCount').textContent = currentStudents.length + ' student' + (currentStudents.length !== 1 ? 's' : '');

  const rows = pager.slice(currentStudents);
  if (currentStudents.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7">
      <div class="pay-empty">
        <i class="fas fa-user-slash"></i>
        <h3>No students found</h3>
        <p>Try adjusting the session, class, or status filter.</p>
      </div>
    </td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(s => {
    const avatar = s.photo_path ? (BASE_JS + '/' + s.photo_path) : (s.gender === 'female' ? AVT_F : AVT_M);
    const statusMap = {
      paid:    ['psb-paid','fa-circle-check','Paid'],
      partial: ['psb-partial','fa-clock','Part paid'],
      unpaid:  ['psb-unpaid','fa-circle-xmark','Unpaid'],
      none:    ['psb-none','fa-minus','No fees'],
    };
    const [cls, icon, label] = statusMap[s.pay_status] || statusMap.none;

    return `<tr onclick="openLedger(${s.enrollment_id})">
      <td>
        <div class="pay-stu-cell">
          <img src="${avatar}" class="pay-avatar" alt="" onerror="this.src='${s.gender === 'female' ? AVT_F : AVT_M}'">
          <div>
            <div class="pay-stu-name">${esc(s.full_name)}</div>
            <div class="pay-stu-meta">${esc(s.student_id)} · ${esc(s.class_label)}${s.group_name ? ' · ' + esc(s.group_name) : ''}</div>
          </div>
        </div>
      </td>
      <td data-label="Roll" class="tc">${s.roll_number || '—'}</td>
      <td data-label="Total fees" class="tr"><span class="pay-amt ${parseFloat(s.total_due) > 0 ? 'pay-amt-due' : 'pay-amt-zero'}">${money(s.total_due)}</span></td>
      <td data-label="Paid" class="tr"><span class="pay-amt ${parseFloat(s.total_paid) > 0 ? 'pay-amt-paid' : 'pay-amt-zero'}">${money(s.total_paid)}</span></td>
      <td data-label="Balance" class="tr"><span class="pay-amt ${parseFloat(s.balance) > 0 ? 'pay-amt-bal' : 'pay-amt-zero'}">${money(s.balance)}</span></td>
      <td class="tc"><span class="pay-status-badge ${cls}"><i class="fas ${icon}"></i> ${label}</span></td>
      <td class="tr">
        <div class="pay-row-action" onclick="event.stopPropagation()">
          <button class="pay-icon-btn add" title="Add fee" aria-label="Add fee" onclick="openAddDueModal('single', ${s.enrollment_id})"><i class="fas fa-plus"></i></button>
          <button class="pay-icon-btn" title="Open" aria-label="Open" onclick="openLedger(${s.enrollment_id})"><i class="fas fa-receipt"></i></button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

/* ── Populate the "single student" dropdown inside Add Due modal ── */
function renderDueDropdown() {
  const sel = document.getElementById('dueEnrollmentId');
  const current = sel.value;
  sel.innerHTML = '<option value="">— Choose student —</option>' + currentStudents.map(dueOption).join('');
  if (current) sel.value = current;
}
function dueOption(s) {
  return `<option value="${s.enrollment_id}" data-sch="${s.default_scholarship || 0}">${s.roll_number ? 'Roll ' + s.roll_number + ' - ' : ''}${esc(s.full_name)} (${esc(s.student_id)})</option>`;
}

/* ════════════════════════════════════════════════════════════════
   ADD DUE MODAL
   ════════════════════════════════════════════════════════════════ */
function openAddDueModal(mode, enrollmentId) {
  editingDueId = null;
  document.getElementById('dueModeToggle').style.display = '';
  document.getElementById('schSwitchRow').style.display = '';
  document.getElementById('addDueTitle').textContent = 'Add Fee';
  document.getElementById('addDueSub').textContent = 'For one student or a whole class';
  resetDueButton();
  document.getElementById('dueClass').value = document.getElementById('selClass').value;
  onDueClassChange();
  document.getElementById('dueGroup').value = document.getElementById('selGroup').value;
  document.getElementById('dueEnrollmentId').value = '';
  setDueMode(mode);
  document.getElementById('dueFeeType').value     = '';
  document.getElementById('dueAmountFull').value  = '';
  document.getElementById('dueDate').value        = '';
  document.getElementById('useDefaultSch').checked = true;
  document.getElementById('dueCustomSch').value   = '';
  document.getElementById('customSchWrap').style.display = 'none';
  document.getElementById('duePreviewBox').style.display = 'none';

  if (mode === 'single' && enrollmentId) {
    // The open student may be missing from the filtered list behind the drawer.
    const sel = document.getElementById('dueEnrollmentId');
    sel.value = enrollmentId;
    if (sel.value != enrollmentId && ledger && ledger.student.enrollment_id == enrollmentId) {
      sel.insertAdjacentHTML('beforeend', dueOption(ledger.student));
      sel.value = enrollmentId;
    }
    onSingleStudentSelected();
  }

  document.getElementById('addDueOverlay').classList.add('open');
  setTimeout(() => document.getElementById('dueFeeType').focus(), 80);
}

function closeAddDueModal() {
  document.getElementById('addDueOverlay').classList.remove('open');
}

function setDueMode(mode) {
  dueMode = mode;
  document.getElementById('modeBtnSingle').classList.toggle('active', mode === 'single');
  document.getElementById('modeBtnBulk').classList.toggle('active', mode === 'bulk');
  document.getElementById('singleStudentWrap').style.display = (mode === 'single') ? '' : 'none';
  document.getElementById('bulkTargetInfo').style.display    = (mode === 'bulk') ? '' : 'none';

  document.getElementById('defaultSchNote').textContent = mode === 'bulk'
    ? "Each student's own scholarship % is used" : "Set in the student's profile";
  updateDuePreview();
}

function onDueClassChange() {
  const sel = document.getElementById('dueClass');
  const num = parseInt(sel.options[sel.selectedIndex]?.dataset?.num || '0');
  document.getElementById('dueGroupWrap').style.display = num >= EMS.groupFrom ? '' : 'none';
  if (num < EMS.groupFrom) document.getElementById('dueGroup').value = '0';
}

function resetDueButton() {
  const btn = document.getElementById('submitDueBtn');
  btn.disabled = false;
  btn.innerHTML = editingDueId ? '<i class="fas fa-check"></i> Save Changes' : '<i class="fas fa-plus"></i> Add Fee';
}

/* ── Change an existing fee, using the same form ── */
function openEditDue(dueId) {
  const d = ledger.dues.find(x => x.due_id == dueId);
  if (!d) return;
  openAddDueModal('single', ledger.student.enrollment_id);
  editingDueId = dueId;
  document.getElementById('dueModeToggle').style.display = 'none';
  document.getElementById('singleStudentWrap').style.display = 'none';
  document.getElementById('schSwitchRow').style.display = 'none';
  document.getElementById('addDueTitle').textContent = 'Change Fee';
  document.getElementById('addDueSub').textContent = ledger.student.full_name;
  document.getElementById('dueFeeType').value = d.fee_type;
  document.getElementById('dueAmountFull').value = parseFloat(d.amount_full);
  document.getElementById('dueDate').value = d.due_date || '';
  document.getElementById('dueCustomSch').value = parseFloat(d.scholarship_pct);
  document.getElementById('useDefaultSch').checked = false;
  onScholarshipModeChange();
  resetDueButton();
}

function setFeeType(val) {
  document.getElementById('dueFeeType').value = val;
}

function onScholarshipModeChange() {
  const useDefault = document.getElementById('useDefaultSch').checked;
  document.getElementById('customSchWrap').style.display = useDefault ? 'none' : '';
  updateDuePreview();
}

function onSingleStudentSelected() {
  const sel = document.getElementById('dueEnrollmentId');
  const sch = parseFloat(sel.options[sel.selectedIndex]?.dataset?.sch || '0');
  document.getElementById('defaultSchNote').textContent =
    sch > 0 ? `Default scholarship for this student: ${sch}%` : 'This student has no default scholarship set';
  updateDuePreview();
}
document.getElementById('dueEnrollmentId')?.addEventListener('change', onSingleStudentSelected);

function updateDuePreview() {
  const full = parseFloat(document.getElementById('dueAmountFull').value) || 0;
  if (full <= 0) { document.getElementById('duePreviewBox').style.display = 'none'; return; }

  const useDefault = document.getElementById('useDefaultSch').checked;
  let sch = 0;

  if (dueMode === 'single') {
    const sel = document.getElementById('dueEnrollmentId');
    const defaultSch = parseFloat(sel.options[sel.selectedIndex]?.dataset?.sch || '0');
    sch = useDefault ? defaultSch : (parseFloat(document.getElementById('dueCustomSch').value) || 0);
  } else {
    // Bulk: if using default, we can't show one number (varies per student) — show generic note
    sch = useDefault ? null : (parseFloat(document.getElementById('dueCustomSch').value) || 0);
  }

  const box = document.getElementById('duePreviewBox');
  box.style.display = '';

  if (sch === null) {
    document.getElementById('pvFull').textContent     = money(full);
    document.getElementById('pvDiscount').textContent = 'Varies per student (own scholarship %)';
    document.getElementById('pvDue').textContent       = '≤ ' + money(full);
    return;
  }

  const discount = full * (sch / 100);
  const due      = full - discount;
  document.getElementById('pvFull').textContent     = money(full);
  document.getElementById('pvDiscount').textContent = `− ${money(discount)} (${sch}%)`;
  document.getElementById('pvDue').textContent       = money(due);
}

async function submitAddDue(extra) {
  const useDefault = document.getElementById('useDefaultSch').checked ? 1 : 0;
  const payload = {
    action: editingDueId ? 'edit_due' : 'add_due', mode: dueMode,
    fee_type: document.getElementById('dueFeeType').value.trim(),
    amount_full: parseFloat(document.getElementById('dueAmountFull').value) || 0,
    due_date: document.getElementById('dueDate').value,
    use_default_scholarship: useDefault,
  };
  if (!useDefault) payload.scholarship_pct = document.getElementById('dueCustomSch').value || 0;

  if (editingDueId) {
    payload.due_id = editingDueId;
  } else if (dueMode === 'single') {
    payload.enrollment_id = document.getElementById('dueEnrollmentId').value;
    if (!payload.enrollment_id) { showToast('warning','Choose a student','Please choose who this fee is for.'); return; }
  } else {
    payload.session_id = document.getElementById('selSession').value;
    payload.class_id   = document.getElementById('dueClass').value;
    payload.group_id   = document.getElementById('dueGroup').value;
    if (payload.class_id === '0') { showToast('warning','Choose a class','Please choose which class this fee is for.'); return; }
  }
  if (!payload.fee_type)        { showToast('warning','Fee name needed','Please write the fee name.'); return; }
  if (payload.amount_full <= 0) { showToast('warning','Amount needed','Please write the amount.'); return; }

  const btn = document.getElementById('submitDueBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…';
  const r = await ajax(Object.assign(payload, extra || {}));
  resetDueButton();

  if (r.code === 'same_due') { askSameDue(r); return; }
  if (!r.ok) { showToast('danger','Not saved', r.msg); return; }
  showToast('success', 'Saved', r.msg);
  closeAddDueModal();
  await refreshAll();
}

/* The same fee with the same date exists: a double entry most of the time, so ask first. */
function askSameDue(r) {
  const bulk = dueMode === 'bulk';
  if (bulk && r.left === 0) { showToast('warning','Already added', 'Every student in this class already has this fee.'); return; }
  window.openModal({
    icon:'fa-copy', iconClass:'icon-warning', title:'This fee was already added',
    body: esc(r.msg) + (bulk ? `<br>Add it only for the other <strong>${r.left}</strong> student(s)?` : '<br>Add it one more time?'),
    confirmLabel: bulk ? 'Add for the others' : 'Add again',
    onConfirm: () => submitAddDue(bulk ? { allow_same:1, skip_same:1 } : { allow_same:1 }),
  });
}

/* After any change: the open student first, then the list behind it. */
async function refreshAll() {
  if (activeLedgerEnrollmentId) await loadLedger(activeLedgerEnrollmentId, true);
  await loadStudents(true);
}

/* ════════════════════════════════════════════════════════════════
   LEDGER DRAWER
   ════════════════════════════════════════════════════════════════ */
function openLedger(enrollmentId) {
  activeLedgerEnrollmentId = enrollmentId;
  document.getElementById('ledgerOverlay').classList.add('open');
  document.getElementById('ledgerDrawer').classList.add('open');
  document.body.style.overflow = 'hidden';
  loadLedger(enrollmentId);
}

function closeLedger() {
  document.getElementById('ledgerOverlay').classList.remove('open');
  document.getElementById('ledgerDrawer').classList.remove('open');
  document.body.style.overflow = '';
  activeLedgerEnrollmentId = null;
}

async function loadLedger(enrollmentId, quiet) {
  if (!quiet) document.getElementById('ldBody').innerHTML =
    '<div style="text-align:center;padding:32px"><i class="fas fa-spinner spin" style="font-size:22px;color:var(--text-muted)"></i></div>';

  const r = await ajax({ action:'fetch_student_ledger', enrollment_id: enrollmentId });
  if (activeLedgerEnrollmentId != enrollmentId) return;
  if (!r.ok) {
    document.getElementById('ldBody').innerHTML = `<div class="pay-empty"><i class="fas fa-triangle-exclamation"></i><p>${esc(r.msg)}</p></div>`;
    return;
  }
  ledger = r;
  renderLedger(r.student, r.dues, r.totals);
}

function renderLedger(student, dues, totals) {
  const avatar = student.photo_path ? (BASE_JS + '/' + student.photo_path) : (student.gender === 'female' ? AVT_F : AVT_M);

  document.getElementById('ldStuInfo').innerHTML = `
    <img src="${avatar}" class="ld-avatar" alt="" onerror="this.src='${student.gender === 'female' ? AVT_F : AVT_M}'">
    <div>
      <div class="ld-name">${esc(student.full_name)}</div>
      <div class="ld-meta">${esc(student.student_id)} · ${esc(student.class_label)} · Roll ${student.roll_number || '—'} · ${esc(student.session_label)}</div>
    </div>`;

  document.getElementById('ldTotals').innerHTML = `
    <div class="ld-tot-box"><div class="ld-tot-val">${moneyShort(totals.due)}</div><div class="ld-tot-lbl">Total Fees</div></div>
    <div class="ld-tot-box"><div class="ld-tot-val" style="color:var(--green)">${moneyShort(totals.paid)}</div><div class="ld-tot-lbl">Total Paid</div></div>
    <div class="ld-tot-box"><div class="ld-tot-val" style="color:${totals.balance > 0 ? 'var(--red)' : 'var(--text-light)'}">${moneyShort(totals.balance)}</div><div class="ld-tot-lbl">Balance</div></div>`;

  let html = `<button class="ld-add-due-btn" onclick="openAddDueModal('single', ${student.enrollment_id})">
    <i class="fas fa-plus"></i> Add fee for ${esc(student.full_name.split(' ')[0])}
  </button>`;

  if (!dues.length) {
    html += `<div class="pay-empty" style="padding:32px 12px">
      <i class="fas fa-receipt"></i>
      <h3>No fees yet</h3>
      <p>Press the button above to add the first one.</p>
    </div>`;
  } else {
    dues.forEach(d => {
      const pct = d.amount_due > 0 ? Math.min(100, Math.round((d.paid_amount / d.amount_due) * 100)) : 100;
      const statusCls  = d.status === 'paid' ? 'is-paid' : (d.status === 'partial' ? 'is-partial' : '');
      const barColor    = d.status === 'paid' ? 'var(--green)' : (d.status === 'partial' ? 'var(--amber)' : 'var(--border)');
      const statusBadge = d.status === 'paid'
        ? '<span class="pay-status-badge psb-paid"><i class="fas fa-circle-check"></i> Paid</span>'
        : d.status === 'partial'
        ? '<span class="pay-status-badge psb-partial"><i class="fas fa-clock"></i> Part paid</span>'
        : '<span class="pay-status-badge psb-unpaid"><i class="fas fa-circle-xmark"></i> Unpaid</span>';

      const canDelete = !d.records.length;

      html += `<div class="due-card ${statusCls}">
        <div class="due-card-head">
          <div>
            <div class="due-card-title">${esc(d.fee_type)}</div>
            <div class="due-card-sub">
              ${statusBadge}
              ${d.due_date ? `<span><i class="fas fa-calendar-day"></i> Pay before ${fmtDate(d.due_date)}</span>` : ''}
              ${d.scholarship_pct > 0 ? `<span><i class="fas fa-tag"></i> ${parseFloat(d.scholarship_pct)}% scholarship</span>` : ''}
            </div>
          </div>
          <div class="due-card-actions">
            <button class="pay-icon-btn" title="Change" aria-label="Change fee" onclick="openEditDue(${d.due_id})"><i class="fas fa-pen"></i></button>
            ${canDelete ? `<button class="pay-icon-btn" title="Delete" aria-label="Delete fee" onclick="deleteDue(${d.due_id}, '${jsArg(d.fee_type)}')"><i class="fas fa-trash"></i></button>` : ''}
          </div>
        </div>
        <div class="due-card-body">
          <div class="due-amounts">
            <div class="due-amt-item">Full Amount<strong>${money(d.amount_full)}</strong></div>
            <div class="due-amt-item">To Pay<strong style="color:var(--primary)">${money(d.amount_due)}</strong></div>
            <div class="due-amt-item">Paid<strong style="color:var(--green)">${money(d.paid_amount)}</strong></div>
            <div class="due-amt-item">Balance<strong style="color:${d.balance > 0 ? 'var(--red)' : 'var(--text-light)'}">${money(d.balance)}</strong></div>
          </div>
          <div class="due-progress-track"><div class="due-progress-fill" style="width:${pct}%;background:${barColor}"></div></div>

          ${d.records && d.records.length ? `<div class="pr-list">${d.records.map(rec => `
            <div class="pr-item">
              <div class="pr-item-icon"><i class="fas fa-check"></i></div>
              <div class="pr-item-info">
                <div class="pr-item-amt">${money(rec.amount_paid)}</div>
                <div class="pr-item-meta">${fmtDateTime(rec.paid_at)} · by ${esc(rec.received_by_name || 'admin')}${rec.note ? ' · ' + esc(rec.note) : ''}</div>
              </div>
              <a class="pay-icon-btn" title="Receipt" aria-label="Receipt" target="_blank" href="${BASE_JS}/admin/pdf/payment-receipt?record_id=${rec.record_id}"><i class="fas fa-print"></i></a>
              <button class="pr-item-del" title="Remove this payment" onclick="deletePaymentRecord(${rec.record_id}, ${d.due_id})"><i class="fas fa-trash"></i></button>
            </div>`).join('')}</div>` : ''}

          ${d.balance > 0
            ? `<button class="due-record-btn" onclick="openRecordPayModal(${d.due_id}, '${jsArg(d.fee_type)}', ${d.balance})">
                 <i class="fas fa-money-bill-wave"></i> Receive Payment
               </button>`
            : `<div style="text-align:center;font-size:12px;color:var(--green);font-weight:700;padding:6px 0"><i class="fas fa-circle-check"></i> Fully Paid</div>`
          }
        </div>
      </div>`;
    });
  }

  document.getElementById('ldBody').innerHTML = html;
}

/* ── Delete due ── */
function deleteDue(dueId, feeType) {
  feeType = fromJsArg(feeType);
  window.openModal({
    icon: 'fa-trash', iconClass: 'icon-danger',
    title: 'Delete this fee?',
    subtitle: feeType,
    body: '<p style="font-size:13.5px;color:var(--text-sub)">The fee will be removed from this student.</p>',
    confirmLabel: 'Delete', confirmClass: 'btn-danger',
    onConfirm: async () => {
      const r = await ajax({ action:'delete_due', due_id: dueId });
      if (!r.ok) { showToast('danger','Cannot Delete', r.msg); return; }
      showToast('success','Deleted', r.msg);
      await refreshAll();
    }
  });
}

/* ── Delete payment record ── */
function deletePaymentRecord(recordId, dueId) {
  window.openModal({
    icon: 'fa-trash', iconClass: 'icon-danger',
    title: 'Remove this payment?',
    subtitle: 'Only to correct a mistake',
    body: '<p style="font-size:13.5px;color:var(--text-sub)">The student will owe this money again.</p>',
    confirmLabel: 'Remove', confirmClass: 'btn-danger',
    onConfirm: async () => {
      const r = await ajax({ action:'delete_payment_record', record_id: recordId });
      if (!r.ok) { showToast('danger','Error', r.msg); return; }
      showToast('success','Removed', r.msg);
      await refreshAll();
    }
  });
}

/* ════════════════════════════════════════════════════════════════
   RECORD PAYMENT MODAL
   ════════════════════════════════════════════════════════════════ */
function openRecordPayModal(dueId, feeType, remaining) {
  feeType = fromJsArg(feeType);
  activeRecordDueId     = dueId;
  activeRecordRemaining = remaining;

  document.getElementById('recordPayDueInfo').innerHTML =
    `${esc(feeType)} &middot; Left to pay: <strong>${money(remaining)}</strong>`;
  document.getElementById('payAmount').value = remaining;
  document.getElementById('payAmount').max   = remaining;
  document.getElementById('payRemainingHint').innerHTML =
    `<i class="fas fa-circle-info"></i> Left to pay: ${money(remaining)}`;
  document.getElementById('payNote').value = '';
  const d = document.getElementById('payDate'); d.value = d.max;

  document.getElementById('recordPayOverlay').classList.add('open');
  setTimeout(() => document.getElementById('payAmount').select(), 80);
}

function closeRecordPayModal() {
  document.getElementById('recordPayOverlay').classList.remove('open');
  activeRecordDueId = null;
}

async function submitRecordPayment() {
  const amount = parseFloat(document.getElementById('payAmount').value) || 0;
  const note   = document.getElementById('payNote').value.trim();

  if (amount <= 0) { showToast('warning','Required','Please enter a payment amount.'); return; }
  if (amount > activeRecordRemaining ) {
    showToast('warning','Too Much', `Amount exceeds remaining balance of ${money(activeRecordRemaining)}.`);
    return;
  }

  const btn = document.getElementById('submitPayBtn');
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner spin"></i> Saving…';

  const r = await ajax({ action:'record_payment', due_id: activeRecordDueId, amount_paid: amount, note, paid_date: document.getElementById('payDate').value });

  btn.disabled = false;
  btn.innerHTML = '<i class="fas fa-check"></i> Save Payment';

  if (!r.ok) { showToast('danger','Error', r.msg); return; }

  showToast('success', 'Payment Recorded', r.msg);
  closeRecordPayModal();
  await refreshAll();
}

/* ── Date formatting helpers ── */
function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
}
function fmtDateTime(dt) {
  if (!dt) return '—';
  const d = new Date(dt.replace(' ', 'T'));
  return d.toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }) + ', ' +
         d.toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' });
}

/* ── Init ── */
document.getElementById('addDueOverlay').addEventListener('click', e => { if (e.target.id === 'addDueOverlay') closeAddDueModal(); });
document.getElementById('recordPayOverlay').addEventListener('click', e => { if (e.target.id === 'recordPayOverlay') closeRecordPayModal(); });

loadStudents();
