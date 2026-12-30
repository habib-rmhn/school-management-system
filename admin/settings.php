<?php
/**
 * EMS Admin — Settings  (settings.php)
 *
 * Sections:
 *   1. School Profile  — name, address, phone, email, logo
 *      (used on PDFs: admit cards, result sheets, letterheads)
 *   2. Grading Scale   — read-only reference of the fixed BD grading bands
 *   3. Security        — admin changes own password
 *   4. System Info     — PHP/DB version, storage usage, quick stats
 *
 * No destructive "danger zone" actions live here — this page is purely
 * configuration + reference, safe for a non-technical rural admin.
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Settings';
$activeNav  = 'settings';
$breadcrumb = ['System', 'Settings'];

// School profile values — falls back to EMS_* constants in db.php until
// app_settings.sql has been imported / the admin saves a custom profile.
$schoolName    = getSchoolName();
$schoolAddress = getSchoolAddress();
$schoolPhone   = getSchoolPhone();
$schoolEmail   = getSchoolEmail();
$schoolLogoUrl = getSetting('school_logo_path') !== '' ? getSchoolLogoUrl() : '';
$schoolShort   = getSetting('school_short_name');

// Maintenance mode is file-based (not DB-based) on purpose — it has to
// keep working even when the database itself is what's under maintenance.
$maintenanceActive  = false;
$maintenanceMessage = '';
$maintenanceEta     = '';
try {
    $maintFile = __DIR__ . '/../includes/maintenance-status.php';
    if (is_file($maintFile)) {
        $maintStatus = include $maintFile;
        if (is_array($maintStatus)) {
            $maintenanceActive  = !empty($maintStatus['active']);
            $maintenanceMessage = $maintStatus['message'] ?? '';
            $maintenanceEta     = $maintStatus['eta']     ?? '';
        }
    }
} catch (Throwable $e) { /* non-fatal — panel just shows defaults */ }

// Split the stored ETA (e.g. "2026-07-20T18:30") into separate date/time
// parts to pre-fill the two Expected-back inputs below. strtotime() reads
// both the "T"-separated format datetime-local produces and plain
// space-separated strings, so this stays compatible with anything already
// saved in maintenance-status.php.
$maintenanceEtaDate = '';
$maintenanceEtaTime = '';
if ($maintenanceEta !== '') {
    $etaTs = strtotime($maintenanceEta);
    if ($etaTs !== false) {
        $maintenanceEtaDate = date('Y-m-d', $etaTs);
        $maintenanceEtaTime = date('H:i', $etaTs);
    }
}

$adminUsername = '';
try {
    $adminUsername = (string)(dbQuery(
        "SELECT username FROM system_users WHERE sys_uid=? AND role='admin'", [$_SESSION['ems_uid']]
    )->fetchColumn() ?: '');
} catch (Throwable $e) {}

require_once __DIR__ . '/includes/admin-sidebar.php';
?>


<!-- ════════════════════════════════════════════════════════════
     PAGE HEADER
     ════════════════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Settings</div>
      <div class="page-sub">
        <i class="fas fa-gear"></i>
        School profile, security, and system information
      </div>
    </div>
  </div>
</div>

<!-- ════════════════════════════════════════════════════════════
     SETTINGS LAYOUT
     ════════════════════════════════════════════════════════════ -->
<div class="settings-layout">

  <!-- Section nav -->
  <nav class="settings-nav" aria-label="Settings sections">
    <button class="sn-item active" data-panel="profile" onclick="showPanel('profile',this)">
      <i class="fas fa-school"></i> School Profile
    </button>
    <button class="sn-item" data-panel="grading" onclick="showPanel('grading',this)">
      <i class="fas fa-star"></i> Grading Scale
    </button>
    <button class="sn-item" data-panel="security" onclick="showPanel('security',this)">
      <i class="fas fa-shield-halved"></i> Security
    </button>
    <button class="sn-item" data-panel="system" onclick="showPanel('system',this)">
      <i class="fas fa-server"></i> System Info
    </button>
    <button class="sn-item<?= $maintenanceActive ? ' sn-item-warn' : '' ?>" data-panel="maintenance" onclick="showPanel('maintenance',this)">
      <i class="fas fa-triangle-exclamation"></i> Maintenance Mode
      <?php if ($maintenanceActive): ?><span class="sn-live-dot"></span><?php endif; ?>
    </button>
  </nav>

  <div class="settings-content">

    <!-- ═══════════════ PANEL 1: SCHOOL PROFILE ═══════════════ -->
    <div class="settings-panel active" id="panel-profile">
      <div class="set-card">
        <div class="set-card-header">
          <div class="set-card-title"><i class="fas fa-school"></i> School Profile</div>
          <div class="set-card-desc">
            This information appears on admit cards, result sheets, and other printed documents.
          </div>
        </div>
        <div class="set-card-body">
          <div class="profile-grid">

            <!-- Logo uploader -->
            <div class="logo-uploader">
              <div class="logo-preview <?= $schoolLogoUrl ? 'has-logo' : '' ?>" id="logoPreview">
                <?php if ($schoolLogoUrl): ?>
                  <img src="<?= h($schoolLogoUrl) ?>" alt="School logo" id="logoImg">
                <?php else: ?>
                  <div class="logo-placeholder" id="logoPlaceholder">
                    <i class="fas fa-image"></i>
                    <span>No Logo</span>
                  </div>
                <?php endif; ?>
              </div>
              <div class="logo-actions">
                <button class="logo-btn" onclick="document.getElementById('logoFileInput').click()">
                  <i class="fas fa-upload"></i> Upload
                </button>
                <button class="logo-btn lb-danger" id="btnRemoveLogo" onclick="removeLogo()" <?= $schoolLogoUrl ? '' : 'style="display:none"' ?>>
                  <i class="fas fa-trash"></i>
                </button>
              </div>
              <input type="file" id="logoFileInput" accept="image/png,image/jpeg,image/webp" style="display:none" onchange="onLogoSelected(this)">
              <div class="logo-hint">JPG, PNG or WEBP. Max 2MB. Square images look best.</div>
            </div>

            <!-- Profile fields -->
            <form id="profileForm" class="profile-fields" onsubmit="saveProfile(event)">
              <div class="form-group">
                <label class="form-label">School Name <span class="req">*</span></label>
                <input type="text" class="form-control" id="schoolName" maxlength="150"
                       value="<?= h($schoolName) ?>" placeholder="e.g. Model High School" required>
                <div class="form-hint"><i class="fas fa-circle-info"></i> Use English for the name and address. Bangla letters are not joined correctly in PDF files.</div>
              </div>

              <div class="form-group">
                <label class="form-label">Short Name</label>
                <input type="text" class="form-control" id="schoolShort" maxlength="12"
                       value="<?= h($schoolShort) ?>" placeholder="<?= h(trim(preg_replace('/EMS$/', '', EMS_NAME)) ?: 'e.g. MHS') ?>">
                <div class="form-hint"><i class="fas fa-circle-info"></i> Shown in the menu before "EMS". Leave it empty to use the first letters of the school name.</div>
              </div>

              <div class="form-group">
                <label class="form-label">Address</label>
                <textarea class="form-control" id="schoolAddress" maxlength="300" rows="2"
                          placeholder="Village, Upazila, District, Bangladesh"><?= h($schoolAddress) ?></textarea>
              </div>

              <div class="form-row">
                <div class="form-group">
                  <label class="form-label">Phone Number</label>
                  <input type="text" class="form-control" id="schoolPhone" maxlength="20"
                         value="<?= h($schoolPhone) ?>" placeholder="01XXXXXXXXX">
                </div>
                <div class="form-group">
                  <label class="form-label">Email Address</label>
                  <input type="email" class="form-control" id="schoolEmail" maxlength="120"
                         value="<?= h($schoolEmail) ?>" placeholder="school@example.com">
                </div>
              </div>

              <button type="submit" class="btn btn-primary" id="btnSaveProfile">
                <i class="fas fa-floppy-disk"></i> Save Profile
              </button>
            </form>

          </div>
        </div>
      </div>
    </div><!-- /panel-profile -->

    <!-- ═══════════════ PANEL 2: GRADING SCALE ═══════════════ -->
    <div class="settings-panel" id="panel-grading">
      <div class="set-card">
        <div class="set-card-header">
          <div class="set-card-title"><i class="fas fa-star"></i> Grading Scale</div>
          <div class="set-card-desc">
            The Bangladesh national grading system used to calculate grades and GPA automatically when marks are entered.
            This scale is fixed and applies to every exam.
          </div>
        </div>
        <div class="set-card-body" style="padding:0">
          <table class="grade-scale-table">
            <thead>
              <tr>
                <th>Marks Range</th>
                <th class="tc">Grade</th>
                <th class="tc">Grade Point (GPA)</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>80% – 100%</td><td class="tc"><span class="gs-badge gs-ap">A+</span></td><td class="tc">5.00</td><td>Outstanding</td></tr>
              <tr><td>70% – 79%</td> <td class="tc"><span class="gs-badge gs-a">A</span></td> <td class="tc">4.00</td><td>Excellent</td></tr>
              <tr><td>60% – 69%</td> <td class="tc"><span class="gs-badge gs-am">A-</span></td><td class="tc">3.50</td><td>Very Good</td></tr>
              <tr><td>50% – 59%</td> <td class="tc"><span class="gs-badge gs-b">B</span></td> <td class="tc">3.00</td><td>Good</td></tr>
              <tr><td>40% – 49%</td> <td class="tc"><span class="gs-badge gs-c">C</span></td> <td class="tc">2.00</td><td>Satisfactory</td></tr>
              <tr><td>33% – 39%</td> <td class="tc"><span class="gs-badge gs-d">D</span></td> <td class="tc">1.00</td><td>Pass (minimum)</td></tr>
              <tr><td>0% – 32%</td>  <td class="tc"><span class="gs-badge gs-f">F</span></td> <td class="tc">0.00</td><td>Fail</td></tr>
            </tbody>
          </table>
          <div style="padding:18px 22px">
            <div class="pass-note">
              <i class="fas fa-circle-info"></i>
              <div>
                <strong>Pass requirement:</strong> Students must score at least <strong>33%</strong> in MCQ (if applicable),
                <strong>33%</strong> in CQ (if applicable), <strong>and</strong> 33% combined to pass a subject.
                This is set automatically by default but can be adjusted per-subject when creating an exam.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div><!-- /panel-grading -->

    <!-- ═══════════════ PANEL 3: SECURITY ═══════════════ -->
    <div class="settings-panel" id="panel-security">
      <div class="set-card">
        <div class="set-card-header">
          <div class="set-card-title"><i class="fas fa-key"></i> Change Your Password</div>
          <div class="set-card-desc">
            Logged in as <strong><?= h($adminUsername) ?></strong>. Use a password you haven't used anywhere else.
          </div>
        </div>
        <div class="set-card-body">
          <form id="passwordForm" onsubmit="changePassword(event)" style="max-width:420px">

            <div class="form-group">
              <label class="form-label">Current Password <span class="req">*</span></label>
              <input type="password" class="form-control" id="curPassword" autocomplete="current-password" required>
            </div>

            <div class="form-group">
              <label class="form-label">New Password <span class="req">*</span></label>
              <input type="password" class="form-control" id="newPassword" autocomplete="new-password"
                     oninput="checkPasswordStrength()" required>
              <div class="pw-strength">
                <div class="pw-bar-track"><div class="pw-bar-fill" id="pwBarFill"></div></div>
                <div class="pw-strength-label" id="pwStrengthLabel">Enter a new password</div>
              </div>
              <div class="pw-reqs">
                <div class="pw-req" id="reqLen"><i class="far fa-circle"></i> At least 8 characters</div>
                <div class="pw-req" id="reqLetter"><i class="far fa-circle"></i> Contains a letter</div>
                <div class="pw-req" id="reqNumber"><i class="far fa-circle"></i> Contains a number</div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label">Confirm New Password <span class="req">*</span></label>
              <input type="password" class="form-control" id="confirmPassword" autocomplete="new-password"
                     oninput="checkPasswordMatch()" required>
              <div class="form-hint" id="matchHint"></div>
            </div>

            <button type="submit" class="btn btn-primary" id="btnChangePassword">
              <i class="fas fa-shield-halved"></i> Update Password
            </button>
          </form>
        </div>
      </div>

      <div class="set-card">
        <div class="set-card-header">
          <div class="set-card-title"><i class="fas fa-clock"></i> Session Security</div>
        </div>
        <div class="set-card-body">
          <div class="alert alert-info" style="margin-bottom:0">
            <i class="fas fa-circle-info"></i>
            <div>
              Your session automatically refreshes every 15 minutes while you're active, and you'll be logged out
              after 2 hours of inactivity. All login attempts are recorded — check
              <a href="<?= BASE_URL ?>/admin/login-logs" style="color:var(--primary);font-weight:600">Login Logs</a>
              if you notice anything unusual.
            </div>
          </div>
        </div>
      </div>
    </div><!-- /panel-security -->

    <!-- ═══════════════ PANEL 4: SYSTEM INFO ═══════════════ -->
    <div class="settings-panel" id="panel-system">
      <div class="set-card">
        <div class="set-card-header">
          <div class="set-card-title"><i class="fas fa-server"></i> System Information</div>
          <div class="set-card-desc">Technical details — useful when contacting your developer for support.</div>
        </div>
        <div class="set-card-body">
          <div class="sysinfo-refresh-row">
            <button class="btn btn-sm btn-outline" onclick="loadSystemInfo()" id="btnRefreshSys">
              <i class="fas fa-rotate"></i> Refresh
            </button>
          </div>
          <div class="sysinfo-grid" id="sysInfoGrid">
            <div class="sysinfo-item" style="grid-column:1/-1;text-align:center;color:var(--text-muted)">
              <i class="fas fa-spinner spin"></i> Loading…
            </div>
          </div>

          <div class="backup-tip">
            <i class="fas fa-database"></i>
            <div>
              <div class="backup-tip-title">Keep your data safe</div>
              <div class="backup-tip-text">
                Ask your hosting provider or developer to set up <strong>automatic daily database backups</strong>.
                If something ever goes wrong, a recent backup means nothing is permanently lost — student records,
                marks, and payment history can all be restored.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div><!-- /panel-system -->

    <!-- ═══════════════ PANEL 5: MAINTENANCE MODE ═══════════════ -->
    <div class="settings-panel" id="panel-maintenance">
      <div class="set-card">
        <div class="set-card-header">
          <div class="set-card-title"><i class="fas fa-triangle-exclamation"></i> Maintenance Mode</div>
          <div class="set-card-desc">
            Show every student and teacher a "we'll be right back" page while you work on the system.
            You'll stay logged in and keep full access yourself — this only affects everyone else.
          </div>
        </div>
        <div class="set-card-body">

          <div class="maint-toggle-row">
            <div>
              <div class="maint-toggle-label">Maintenance Mode</div>
              <div class="maint-toggle-sub" id="maintStatusText">
                <?= $maintenanceActive
                    ? '<span class="maint-live"><i class="fas fa-circle"></i> Currently ON — students and teachers are seeing the maintenance page</span>'
                    : '<span class="maint-off">Currently off — everyone can use the system normally</span>' ?>
              </div>
            </div>
            <label class="maint-switch">
              <input type="checkbox" id="maintToggle" <?= $maintenanceActive ? 'checked' : '' ?>>
              <span class="maint-switch-track"><span class="maint-switch-thumb"></span></span>
            </label>
          </div>

          <div class="form-group" style="margin-top:22px">
            <label class="form-label">Message shown to visitors</label>
            <textarea class="form-control" id="maintMessage" rows="3" maxlength="500"
                      placeholder="We're currently performing scheduled maintenance to improve your experience. We'll be back online shortly."><?= h($maintenanceMessage) ?></textarea>
            <div class="form-hint"><i class="fas fa-circle-info"></i> Leave blank to use the friendly default message shown above as a placeholder.</div>
          </div>

          <div class="form-group">
            <label class="form-label">Expected back (optional)</label>
            <div class="eta-row">
              <input type="date" class="form-control" id="maintEtaDate"
                     value="<?= h($maintenanceEtaDate) ?>">
              <input type="time" class="form-control" id="maintEtaTime"
                     value="<?= h($maintenanceEtaTime) ?>">
            </div>
            <div class="form-hint"><i class="fas fa-circle-info"></i> If set, visitors will see a live countdown to this date &amp; time on the maintenance page. Leave blank to show an animated "Working on it" indicator instead.</div>
          </div>

          <button type="button" class="btn btn-primary" id="btnSaveMaintenance">
            <i class="fas fa-floppy-disk"></i> Save Changes
          </button>

          <div class="maint-preview-link">
            <a href="<?= BASE_URL ?>/maintenance" target="_blank" rel="noopener">
              <i class="fas fa-arrow-up-right-from-square"></i> Preview the maintenance page in a new tab
            </a>
          </div>

        </div>
      </div>
    </div><!-- /panel-maintenance -->

  </div><!-- /settings-content -->
</div><!-- /settings-layout -->

<!-- CSRF -->
<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>