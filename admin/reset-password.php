<?php
/**
 * EMS Admin — Reset Passwords Module
 * Unified password reset hub across Students / Teachers / Admins
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Reset Passwords';
$activeNav  = 'reset-password';
$breadcrumb = ['System', 'Reset Passwords'];

function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}

$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");

$currentSession = null;
foreach ($sessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

$myUid = $_SESSION['ems_uid'] ?? '';

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Reset Passwords</div>
      <div class="page-sub">
        <i class="fas fa-key"></i>
        Reset login passwords for any student, teacher, or administrator
      </div>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     ROLE TABS
     ════════════════════════════════════════════════════════════ -->
<div class="rp-role-tabs">
  <button class="rp-role-tab active" data-role="student" onclick="setRoleTab(this,'student')">
    <i class="fas fa-user-graduate"></i>
    <span class="rp-role-text">Students</span>
    <span class="rp-role-count" id="cntStudent">—</span>
  </button>
  <button class="rp-role-tab" data-role="teacher" onclick="setRoleTab(this,'teacher')">
    <i class="fas fa-chalkboard-teacher"></i>
    <span class="rp-role-text">Teachers</span>
    <span class="rp-role-count" id="cntTeacher">—</span>
  </button>
  <button class="rp-role-tab" data-role="admin" onclick="setRoleTab(this,'admin')">
    <i class="fas fa-user-shield"></i>
    <span class="rp-role-text">Admins</span>
    <span class="rp-role-count" id="cntAdmin">—</span>
  </button>
</div>

<!-- ════════════════════════════════════════════════════════════
     FILTER BAR
     ════════════════════════════════════════════════════════════ -->
<div class="rp-filterbar">

  <div class="rp-search-wrap">
    <i class="fas fa-search"></i>
    <input type="text" id="rpSearch" placeholder="Search by name, ID, or username…" oninput="debouncedSearch()">
  </div>

  <div class="rp-fg" id="sessionFilterWrap">
    <label><i class="fas fa-calendar-alt"></i> Session</label>
    <select id="selSession" class="rp-ctrl" onchange="loadUsers()">
      <option value="0">All Sessions</option>
      <?php foreach ($sessions as $s): ?>
      <option value="<?= $s['session_id'] ?>" <?= ($currentSession && $s['session_id']==$currentSession['session_id'])?'selected':'' ?>>
        <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
      </option>
      <?php endforeach; ?>
    </select>
  </div>

  <div class="rp-fg" id="classFilterWrap">
    <label><i class="fas fa-chalkboard"></i> Class</label>
    <select id="selClass" class="rp-ctrl" onchange="loadUsers()">
      <option value="0">All Classes</option>
      <?php foreach ($classes as $c): ?>
      <option value="<?= $c['class_id'] ?>"><?= h($c['label']) ?></option>
      <?php endforeach; ?>
    </select>
  </div>

  <div class="rp-status-chips">
    <button class="rp-chip active" data-status="" onclick="setStatusFilter(this,'')"><i class="fas fa-layer-group"></i> All</button>
    <button class="rp-chip" data-status="1" onclick="setStatusFilter(this,'1')"><i class="fas fa-circle-check"></i> Active</button>
    <button class="rp-chip" data-status="0" onclick="setStatusFilter(this,'0')"><i class="fas fa-ban"></i> Inactive</button>
  </div>
</div>

<!-- Result count -->
<div style="margin-bottom:14px;font-size:12.5px;font-weight:600;color:var(--text-muted)" id="resultCount"></div>

<!-- ════════════════════════════════════════════════════════════
     USER CARDS GRID
     ════════════════════════════════════════════════════════════ -->
<div class="rp-grid" id="usersGrid">
  <div class="rp-empty"><i class="fas fa-spinner spin"></i><h3>Loading…</h3><p></p></div>
</div>

<!-- ════════════════════════════════════════════════════════════
     RESET PANEL MODAL
     ════════════════════════════════════════════════════════════ -->
<div class="rp-modal-overlay" id="rpModalOverlay">
  <div class="rp-modal" id="rpModal">

    <!-- FORM STATE -->
    <div id="rpFormState">
      <div class="rpm-header">
        <div style="font-size:16px;font-weight:800;color:var(--text)">Reset Password</div>
        <button class="rpm-close" onclick="closeResetModal()" aria-label="Close"><i class="fas fa-xmark"></i></button>
      </div>

      <div class="rpm-user-strip" id="rpmUserStrip"></div>

      <div class="rpm-body">

        <div id="rpmSelfWarn" style="display:none" class="rpm-self-warn">
          <i class="fas fa-triangle-exclamation"></i>
          <div><strong>You are resetting your own password.</strong> You'll need to log in again next time using the new password — make sure you remember it.</div>
        </div>

        <button type="button" id="rpmRecentToggle" class="rpm-recent-toggle" onclick="toggleRecentLogins()">
          <i class="fas fa-clock-rotate-left"></i> Last logins <i class="fas fa-chevron-right chev"></i>
        </button>
        <div class="rpm-recent-list" id="rpmRecentList"></div>

        <div class="form-group" style="margin-bottom:0">
          <label class="form-label" for="newPassword">New Password <span class="req">*</span></label>
          <div class="rpm-pwd-wrap">
            <input type="text" id="newPassword" class="form-control" placeholder="Type a new password" maxlength="72"
                   autocomplete="off" autocapitalize="off" spellcheck="false" oninput="updateStrength(this.value)" onkeydown="if(event.key==='Enter')submitReset()">
            <div class="rpm-pwd-actions">
              <button type="button" class="rpm-pwd-btn" id="togglePwdBtn" onclick="showPassword(document.getElementById('newPassword').type === 'password')" title="Show or hide" aria-label="Show or hide the password"><i class="fas fa-eye-slash"></i></button>
            </div>
          </div>
          <div class="rpm-strength">
            <div class="rpm-strength-track"><div class="rpm-strength-fill" id="strengthFill"></div></div>
            <div class="rpm-strength-label" id="strengthLabel">At least 6 characters</div>
          </div>
          <button type="button" class="rpm-generate-btn" onclick="generatePassword()">
            <i class="fas fa-wand-magic-sparkles"></i> Make an easy password for me
          </button>
        </div>

      </div>

      <div class="rpm-footer">
        <button class="btn btn-outline" onclick="closeResetModal()">Cancel</button>
        <button class="btn btn-primary" id="submitResetBtn" onclick="submitReset()"><i class="fas fa-key"></i> Save New Password</button>
      </div>
    </div>

    <!-- SUCCESS STATE (hidden initially) -->
    <div id="rpSuccessState" style="display:none">
      <div class="rpm-success">
        <div class="rpm-success-icon"><i class="fas fa-circle-check"></i></div>
        <div class="rpm-success-title">Password Changed</div>
        <div class="rpm-success-sub" id="rpSuccessMsg"></div>
      </div>
      <div class="rpm-success-pwd-box">
        <div class="rpm-login-info">
          <span>User ID</span><code id="rpFinalUser"></code>
          <span>Password</span><code id="rpFinalPassword"></code>
        </div>
        <button class="rpm-copy-btn" id="copyPwdBtn" onclick="copyPassword()"><i class="fas fa-copy"></i> Copy</button>
      </div>
      <div style="padding:0 22px 14px;font-size:12px;color:var(--text-muted);text-align:center;line-height:1.6">
        <i class="fas fa-circle-info"></i> Give the user ID and password to the person now. The password can not be seen again later.
      </div>
      <div class="rpm-footer">
        <button class="btn btn-primary" style="width:100%" onclick="closeResetModal()"><i class="fas fa-check"></i> Done</button>
      </div>
    </div>

  </div>
</div>

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">
<input type="hidden" id="myUid" value="<?= h($myUid) ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>