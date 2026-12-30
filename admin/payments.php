<?php
/**
 * EMS Admin — Payments Module
 * Add dues (single/bulk), record manual payments, scholarship %, ledger view
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Manage Payments';
$activeNav  = 'payments';
$breadcrumb = ['Finance', 'Manage Payments'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$groups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

$currentSession = null;
foreach ($sessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Manage Payments</div>
      <div class="page-sub">
        <i class="fas fa-money-bill-wave"></i>
        Add fees and record the money students pay
      </div>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary" onclick="openAddDueModal('bulk')">
        <i class="fas fa-plus"></i> Add Fee
      </button>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     SELECTOR
     ════════════════════════════════════════════════════════════ -->
<div class="pay-selector">
  <div class="pay-sel-group">
    <label><i class="fas fa-calendar-alt"></i> Session</label>
    <select id="selSession" class="pay-ctrl" onchange="onFilterChange()">
      <?php foreach ($sessions as $s): ?>
      <option value="<?= $s['session_id'] ?>" <?= ($currentSession && $s['session_id']==$currentSession['session_id'])?'selected':'' ?>>
        <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
      </option>
      <?php endforeach; ?>
    </select>
  </div>
  <div class="pay-sel-group">
    <label><i class="fas fa-chalkboard"></i> Class</label>
    <select id="selClass" class="pay-ctrl" onchange="onClassChangeFilter()">
      <option value="0">All Classes</option>
      <?php foreach ($classes as $c): ?>
      <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>"><?= h($c['label']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>
  <div class="pay-sel-group" id="groupFilterWrap" style="display:none">
    <label><i class="fas fa-tag"></i> Group</label>
    <select id="selGroup" class="pay-ctrl" onchange="onFilterChange()">
      <option value="0">All Groups</option>
      <?php foreach ($groups as $g): ?>
      <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     SUMMARY STATS
     ════════════════════════════════════════════════════════════ -->
<div class="pay-stats" id="payStats"></div>

<!-- ════════════════════════════════════════════════════════════
     TOOLBAR
     ════════════════════════════════════════════════════════════ -->
<div class="pay-toolbar">
  <div class="pay-toolbar-left">
    <div class="pay-search-wrap">
      <i class="fas fa-search"></i>
      <input type="text" id="paySearch" placeholder="Name, student ID or roll…" oninput="debouncedSearch()">
    </div>
    <div class="pay-status-chips">
      <button class="pay-chip active" data-status="" onclick="setStatusFilter(this,'')"><i class="fas fa-layer-group"></i> All</button>
      <button class="pay-chip" data-status="owing" onclick="setStatusFilter(this,'owing')"><i class="fas fa-circle-xmark"></i> Owes money</button>
      <button class="pay-chip" data-status="paid" onclick="setStatusFilter(this,'paid')"><i class="fas fa-circle-check"></i> Fully paid</button>
      <button class="pay-chip" data-status="none" onclick="setStatusFilter(this,'none')"><i class="fas fa-minus"></i> No fees yet</button>
    </div>
  </div>
  <div class="pay-toolbar-right">
    <span id="resultCount" style="font-size:12.5px;color:var(--text-muted);font-weight:600"></span>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     STUDENT TABLE
     ════════════════════════════════════════════════════════════ -->
<div class="pay-table-wrap" id="payListTop">
  <div class="table-wrap">
    <table class="pay-table">
      <colgroup>
        <col style="width:26%">
        <col style="width:9%">
        <col style="width:14%">
        <col style="width:14%">
        <col style="width:14%">
        <col style="width:12%">
        <col style="width:11%">
      </colgroup>
      <thead>
        <tr>
          <th>Student</th>
          <th class="tc">Roll</th>
          <th class="tr">Total Fees</th>
          <th class="tr">Paid</th>
          <th class="tr">Balance</th>
          <th class="tc">Status</th>
          <th class="tr">Actions</th>
        </tr>
      </thead>
      <tbody id="studentsBody">
        <tr><td colspan="7" style="text-align:center;padding:48px"><i class="fas fa-spinner spin" style="font-size:24px;color:var(--text-muted)"></i></td></tr>
      </tbody>
    </table>
  </div>
  <div id="payPager"></div>
</div>

<!-- ════════════════════════════════════════════════════════════
     LEDGER DRAWER (per-student dues + payments)
     ════════════════════════════════════════════════════════════ -->
<div class="ledger-overlay" id="ledgerOverlay" onclick="closeLedger()"></div>
<div class="ledger-drawer" id="ledgerDrawer">
  <div class="ld-header">
    <div class="ld-stu" id="ldStuInfo"></div>
    <button class="ld-close" onclick="closeLedger()"><i class="fas fa-xmark"></i></button>
  </div>
  <div class="ld-totals" id="ldTotals"></div>
  <div class="ld-body" id="ldBody">
    <div style="text-align:center;padding:32px"><i class="fas fa-spinner spin" style="font-size:22px;color:var(--text-muted)"></i></div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     MODAL: ADD DUE
     ════════════════════════════════════════════════════════════ -->
<div class="form-modal-overlay" id="addDueOverlay">
  <div class="form-modal">
    <div class="fm-header">
      <div>
        <div class="fm-title" id="addDueTitle">Add Fee</div>
        <div class="fm-sub" id="addDueSub">Assign a fee to a student or whole class</div>
      </div>
      <button class="fm-close" onclick="closeAddDueModal()"><i class="fas fa-xmark"></i></button>
    </div>
    <div class="fm-body">

      <div class="fm-mode-toggle" id="dueModeToggle">
        <button class="fm-mode-btn active" id="modeBtnSingle" onclick="setDueMode('single')">
          <i class="fas fa-user"></i> Single Student
        </button>
        <button class="fm-mode-btn" id="modeBtnBulk" onclick="setDueMode('bulk')">
          <i class="fas fa-users"></i> Whole Class
        </button>
      </div>

      <div id="bulkTargetInfo" style="display:none">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="dueClass">Class <span class="req">*</span></label>
            <select id="dueClass" class="form-control" onchange="onDueClassChange()">
              <option value="0">— Choose class —</option>
              <?php foreach ($classes as $c): ?>
              <option value="<?= $c['class_id'] ?>" data-num="<?= $c['class_num'] ?>"><?= h($c['label']) ?></option>
              <?php endforeach; ?>
            </select>
          </div>
          <div class="form-group" id="dueGroupWrap" style="display:none">
            <label class="form-label" for="dueGroup">Group</label>
            <select id="dueGroup" class="form-control">
              <option value="0">All Groups</option>
              <?php foreach ($groups as $g): ?>
              <option value="<?= $g['group_id'] ?>"><?= h($g['group_name']) ?></option>
              <?php endforeach; ?>
            </select>
          </div>
        </div>
      </div>

      <div class="form-group" id="singleStudentWrap">
        <label class="form-label" for="dueEnrollmentId">Student <span class="req">*</span></label>
        <select id="dueEnrollmentId" class="form-control">
          <option value="">— Choose student —</option>
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="dueFeeType">Fee Name <span class="req">*</span></label>
        <input type="text" id="dueFeeType" class="form-control" placeholder="e.g. Tuition Fee, Exam Fee, Admission Fee" maxlength="60">
        <div class="fm-presets">
          <span class="fm-preset-chip" onclick="setFeeType('Tuition Fee')">Tuition Fee</span>
          <span class="fm-preset-chip" onclick="setFeeType('Exam Fee')">Exam Fee</span>
          <span class="fm-preset-chip" onclick="setFeeType('Admission Fee')">Admission Fee</span>
          <span class="fm-preset-chip" onclick="setFeeType('Session Fee')">Session Fee</span>
          <span class="fm-preset-chip" onclick="setFeeType('Re-admission Fee')">Re-admission Fee</span>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="dueAmountFull">Full Amount (৳) <span class="req">*</span></label>
          <input type="number" id="dueAmountFull" class="form-control" placeholder="0.00" min="1" step="0.01" oninput="updateDuePreview()">
        </div>
        <div class="form-group">
          <label class="form-label" for="dueDate">Pay before (optional)</label>
          <input type="date" id="dueDate" class="form-control">
        </div>
      </div>

      <div class="fm-scholarship-row" id="schSwitchRow">
        <label class="fm-toggle-switch">
          <input type="checkbox" id="useDefaultSch" checked onchange="onScholarshipModeChange()">
          <span class="fm-toggle-slider"></span>
        </label>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:600">Use the student's own scholarship</div>
          <div style="font-size:11.5px;color:var(--text-muted)" id="defaultSchNote">Set in the student's profile</div>
        </div>
      </div>

      <div class="form-group" id="customSchWrap" style="display:none">
        <label class="form-label">Scholarship % for this fee</label>
        <input type="number" id="dueCustomSch" class="form-control" placeholder="0" min="0" max="100" step="0.5" oninput="updateDuePreview()">
      </div>

      <div class="fm-preview-box" id="duePreviewBox" style="display:none">
        <div class="fm-preview-row"><span>Full Amount</span><span id="pvFull">৳ 0.00</span></div>
        <div class="fm-preview-row"><span>Scholarship Discount</span><span id="pvDiscount" style="color:var(--green)">− ৳ 0.00 (0%)</span></div>
        <div class="fm-preview-row"><span>Amount Due</span><span id="pvDue">৳ 0.00</span></div>
      </div>

    </div>
    <div class="fm-footer">
      <button class="btn btn-outline" onclick="closeAddDueModal()">Cancel</button>
      <button class="btn btn-primary" id="submitDueBtn" onclick="submitAddDue()"><i class="fas fa-plus"></i> Add Fee</button>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     MODAL: RECORD PAYMENT
     ════════════════════════════════════════════════════════════ -->
<div class="form-modal-overlay" id="recordPayOverlay">
  <div class="form-modal" style="max-width:400px">
    <div class="fm-header">
      <div>
        <div class="fm-title">Receive Payment</div>
        <div class="fm-sub" id="recordPayDueInfo"></div>
      </div>
      <button class="fm-close" onclick="closeRecordPayModal()"><i class="fas fa-xmark"></i></button>
    </div>
    <div class="fm-body">
      <div class="form-group">
        <label class="form-label" for="payAmount">Amount Received (৳) <span class="req">*</span></label>
        <input type="number" id="payAmount" class="form-control" placeholder="0.00" min="0.01" step="0.01">
        <div class="form-hint" id="payRemainingHint"></div>
      </div>
      <div class="form-group">
        <label class="form-label" for="payDate">Date received</label>
        <input type="date" id="payDate" class="form-control" max="<?= date('Y-m-d') ?>" value="<?= date('Y-m-d') ?>">
      </div>
      <div class="form-group">
        <label class="form-label" for="payNote">Note (optional)</label>
        <textarea id="payNote" class="form-control" rows="2" placeholder="e.g. Paid in cash, receipt #..." maxlength="255"></textarea>
      </div>
    </div>
    <div class="fm-footer">
      <button class="btn btn-outline" onclick="closeRecordPayModal()">Cancel</button>
      <button class="btn btn-success" id="submitPayBtn" onclick="submitRecordPayment()"><i class="fas fa-check"></i> Save Payment</button>
    </div>
  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>
