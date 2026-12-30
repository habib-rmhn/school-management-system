<?php
/**
 * EMS Student — My Payments  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Shows the logged-in student's fee dues and payment history.
 * Data loads via AJAX (ajax/payments.php) — no page reload when
 * switching sessions or tabs.
 *
 * Important: this is a READ-ONLY view. There is no online payment
 * gateway in this system by design — fees are always collected and
 * recorded manually by the school office. This page exists purely
 * so a student/parent can check what's owed and what's been paid
 * without having to visit the office to ask.
 *
 * Flow:
 *   1. Student picks a class/session (only shown if more than one).
 *   2. A summary banner shows total due, total paid, and balance
 *      at a glance — colour-coded green (clear) or red (owing).
 *   3. Two tabs: "My Dues" (each fee with its own paid/balance and
 *      an expandable history of payments against it) and
 *      "Payment History" (a flat, most-recent-first list of every
 *      payment ever recorded, regardless of which fee it was for).
 *
 * Design notes for a rural Class 6–10 audience:
 *   - Money is shown with the Bangladeshi Taka symbol (৳) and
 *     formatted with thousands separators — never a raw decimal.
 *   - A scholarship percentage, if any, is explained plainly
 *     ("10% scholarship applied") rather than left as a bare number
 *     a student has to interpret themselves.
 *   - Status uses colour + icon + word together: green check "Paid
 *     in full", amber clock "Partially paid", red alert "Not paid
 *     yet" — never colour alone.
 */
require_once __DIR__ . '/../includes/student-session.php';

$pageTitle = 'My Payments';
$activeNav = 'payments';

require_once __DIR__ . '/includes/student-sidebar.php';
?>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE HEADER
     ═══════════════════════════════════════════════════════════════ -->
<div class="py-header">
  <div>
    <div class="py-title"><i class="fas fa-money-bill-wave"></i> My Payments</div>
    <div class="py-sub" id="pySubLabel">Loading your payment details…</div>
  </div>
  <div class="py-session-wrap" id="pySessionWrap" style="display:none">
    <label class="py-session-label" for="pySessionSelect">Class / Session</label>
    <select id="pySessionSelect" class="filter-select"></select>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     LOADING / ERROR / EMPTY STATES
     ═══════════════════════════════════════════════════════════════ -->
<div id="pyLoading" class="card">
  <div class="empty-state">
    <i class="fas fa-spinner fa-spin"></i>
    <p>Loading your payment details…</p>
  </div>
</div>

<div id="pyError" class="alert alert-danger" style="display:none"></div>

<div id="pyOldDue" class="alert alert-warning" style="display:none"></div>

<div id="pyNoEnrollment" class="alert alert-warning" style="display:none">
  <i class="fas fa-triangle-exclamation"></i>
  <span>You don't have any class enrollment on record yet. Please contact your school admin office.</span>
</div>

<div id="pyEmpty" class="card" style="display:none">
  <div class="empty-state">
    <i class="fas fa-circle-check" style="color:var(--green)"></i>
    <p>No fees have been added for your account yet. Nothing is due right now.</p>
  </div>
</div>

<!-- ═══════════════════════════════════════════════════════════════
     MAIN CONTENT (hidden until data loads)
     ═══════════════════════════════════════════════════════════════ -->
<div id="pyContent" style="display:none">

  <!-- ── Summary banner ──────────────────────────────────────────── -->
  <div class="py-summary-banner" id="pySummaryBanner"></div>

  <div id="pyScholarshipNote" class="alert alert-info" style="display:none"></div>

  <!-- ── Tabs ─────────────────────────────────────────────────────── -->
  <div class="py-tabs" role="tablist">
    <button type="button" class="py-tab active" data-tab="dues" role="tab" aria-selected="true">
      <i class="fas fa-file-invoice-dollar"></i> My Dues
    </button>
    <button type="button" class="py-tab" data-tab="history" role="tab" aria-selected="false">
      <i class="fas fa-clock-rotate-left"></i> Payment History
    </button>
  </div>

  <!-- ── Tab: My Dues ─────────────────────────────────────────────── -->
  <div class="py-tab-panel" id="pyPanelDues">
    <div id="pyDuesList"></div>
  </div>

  <!-- ── Tab: Payment History ─────────────────────────────────────── -->
  <div class="py-tab-panel" id="pyPanelHistory" style="display:none">
    <div class="card">
      <div class="table-wrap py-history-table-wrap">
        <table class="ems-table" id="pyHistoryTable">
          <thead><tr><th>Date</th><th>Fee Type</th><th>Amount Paid</th><th>Note</th></tr></thead>
          <tbody id="pyHistoryTableBody"></tbody>
        </table>
      </div>
      <div class="py-history-cards" id="pyHistoryCards"></div>
      <div id="pyHistoryEmpty" class="empty-state" style="display:none">
        <i class="fas fa-receipt"></i>
        <p>No payments have been recorded yet.</p>
      </div>
    </div>
  </div>

</div>

<!-- ═══════════════════════════════════════════════════════════════
     PAGE-SPECIFIC STYLES
     ═══════════════════════════════════════════════════════════════ -->

<!-- CSRF token for AJAX requests (matches admin panel convention) -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php

require_once __DIR__ . '/includes/student-footer.php';
?>