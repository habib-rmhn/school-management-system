<?php
/**
 * EMS Admin — New Student Admission
 * ─────────────────────────────────────────────────────────────────
 * Dedicated full page (not a modal) because:
 *  - Photo upload needs proper file input UX
 *  - Many fields — needs breathing room especially on mobile
 *  - Student ID preview shown prominently after class+session pick
 *
 * Flow:
 *  1. Admin fills form (name, dob, gender, class, session, contacts, photo)
 *  2. Student ID auto-previewed via JS as class+session+serial are resolved
 *  3. On submit → POST → PHP validates → inserts system_users + students + enrollments
 *  4. Redirects to students.php with success toast via flash
 *
 * Student ID formula: {ssc_batch_2digit}{class_num_2digit}{serial_3digit}
 *   e.g. Diya admitted Class 6, Session 2016 → SSC 2021 → ID 2106024
 *   ssc_batch = session_year + (10 - class_num) + 1
 */

require_once __DIR__ . '/../includes/admin-session.php';
require_once __DIR__ . '/../includes/enrollments.php';

$pageTitle  = 'New Admission';
$activeNav  = 'admission';
$breadcrumb = [['label' => 'Students', 'url' => BASE_URL . '/admin/students'], 'New Admission'];

// ── Reference data ────────────────────────────────────────────────
function safeRows(string $sql, array $p = []): array {
    try { return dbQuery($sql, $p)->fetchAll(); } catch (Throwable $e) { return []; }
}
function sv(string $sql, array $p = []): mixed {
    try { $v = dbQuery($sql, $p)->fetchColumn(); return $v !== false ? $v : null; } catch (Throwable $e) { return null; }
}

$sessions = safeRows("SELECT session_id, session_year, label, is_current FROM sessions ORDER BY session_year DESC");
$classes  = safeRows("SELECT class_id, class_num, label FROM classes ORDER BY class_num");
$groups   = safeRows("SELECT group_id, group_name FROM `groups` ORDER BY group_id");

$currentSession = null;
foreach ($sessions as $s) { if ($s['is_current']) { $currentSession = $s; break; } }

// Session to preselect: the one right after the current session's year,
// or the current session itself if no later session exists yet.
$preselectSessionId = null;
if ($currentSession) {
    $nextSessions = array_filter($sessions, fn($s) => (int)$s['session_year'] > (int)$currentSession['session_year']);
    if (!empty($nextSessions)) {
        usort($nextSessions, fn($a, $b) => (int)$a['session_year'] <=> (int)$b['session_year']);
        $preselectSessionId = (int)$nextSessions[0]['session_id']; // closest future year
    } else {
        $preselectSessionId = (int)$currentSession['session_id']; // fallback
    }
}

// ── Flash ─────────────────────────────────────────────────────────
function setFlash(string $type, string $msg): void {
    $_SESSION['ems_flash'] = ['type' => $type, 'msg' => $msg];
}

// ── POST: Process admission ───────────────────────────────────────
$errors    = [];
$formData  = [];   // repopulate on error

if ($_SERVER['REQUEST_METHOD'] === 'POST') {

    if (!csrf_verify()) {
        setFlash('danger', 'Invalid request. Please try again.');
        redirect(BASE_URL . '/admin/admission');
    }

    // ── Collect & sanitise inputs ──────────────────────────────────
    $fullName   = trim($_POST['full_name']   ?? '');
    $gender     = trim($_POST['gender']      ?? '');
    $dob        = trim($_POST['date_of_birth'] ?? '');
    $phone      = trim($_POST['phone']       ?? '');
    $phone2     = trim($_POST['phone2']      ?? '');
    $email      = trim($_POST['email']       ?? '');
    $fatherName = trim($_POST['father_name'] ?? '');
    $motherName = trim($_POST['mother_name'] ?? '');
    $address    = trim($_POST['address']     ?? '');
    $classId    = (int)($_POST['class_id']   ?? 0);
    $sessionId  = (int)($_POST['session_id'] ?? 0);
    $groupId    = (int)($_POST['group_id']   ?? 0) ?: null;
    $password   = trim($_POST['password']    ?? '');

    // Repopulate for error display
    $formData = compact('fullName','gender','dob','phone','phone2','email',
                        'fatherName','motherName','address','classId','sessionId','groupId','password');

    // ── Validate ───────────────────────────────────────────────────
    if (empty($fullName))               $errors[] = 'Full name is required.';
    if (mb_strlen($fullName) > 120)        $errors[] = 'Full name is too long.';
    if (!in_array($gender, ['male','female','other'])) $errors[] = 'Please select gender.';
    if ($dob && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dob)) $errors[] = 'Invalid date of birth.';
    if (empty($phone))                  $errors[] = 'Phone number is required.';
    if ($classId < 1)                   $errors[] = 'Please select a class.';
    if ($sessionId < 1)                 $errors[] = 'Please select a session.';
    if (strlen($password) < 6)          $errors[] = 'Password must be at least 6 characters.';

    // Validate class & session exist
    $classRow   = $classId   ? dbQuery("SELECT class_num, label FROM classes  WHERE class_id=?",  [$classId])->fetch()   : null;
    $sessionRow = $sessionId ? dbQuery("SELECT session_year, label FROM sessions WHERE session_id=?", [$sessionId])->fetch() : null;
    if ($classId   && !$classRow)   $errors[] = 'Invalid class selected.';
    if ($sessionId && !$sessionRow) $errors[] = 'Invalid session selected.';

    // Groups start at a class chosen on the Classes & Groups page
    $hasGroups = $classRow && (int)$classRow['class_num'] >= group_from_class();
    if (!$hasGroups) $groupId = null;
    if ($hasGroups && !$groupId) $errors[] = 'Please select a group for ' . $classRow['label'] . '.';

    // ── Subject choices (main/4th/eliminated) — only for classes with groups ──
    $mainSubjectId   = (int)($_POST['main_subject_id']   ?? 0) ?: null;
    $fourthSubjectId = (int)($_POST['fourth_subject_id'] ?? 0) ?: null;
    $elimSubjectId   = (int)($_POST['eliminated_subject_id'] ?? 0) ?: null;

    $formData['mainSubjectId']   = $mainSubjectId;
    $formData['fourthSubjectId'] = $fourthSubjectId;
    $formData['elimSubjectId']   = $elimSubjectId;

    // Same rule as class upgrade and class edit: includes/enrollments.php
    if ($classRow && $groupId) {
        $choice = enrollment_check_choices($classId, (int)$classRow['class_num'], (int)$groupId, (int)$mainSubjectId, (int)$fourthSubjectId, (int)$elimSubjectId);
        if (is_string($choice)) $errors[] = 'Please ' . $choice;
        else ['main' => $mainSubjectId, 'fourth' => $fourthSubjectId, 'elim' => $elimSubjectId] = $choice;
    } else {
        $mainSubjectId = $fourthSubjectId = $elimSubjectId = null;
    }

    // Photo upload
    $photoPath  = null;
    $photoError = null;
    $uploadedFile = $_FILES['photo'] ?? null;
    $hasPhoto = $uploadedFile && $uploadedFile['error'] === UPLOAD_ERR_OK && $uploadedFile['size'] > 0;

    if ($hasPhoto) {
        $imageInfo = @getimagesize($uploadedFile['tmp_name']);
        $mime = $imageInfo['mime'] ?? '';
        
        $allowed = [
            'image/jpeg',
            'image/png',
            'image/webp'
        ];
        if (!in_array($mime, $allowed)) {
            $photoError = 'Photo must be JPG, PNG, or WebP.';
        } elseif ($uploadedFile['size'] > 3 * 1024 * 1024) {
            $photoError = 'Photo must be under 3MB.';
        }
        if ($photoError) $errors[] = $photoError;
    }

    // ── If valid, insert ───────────────────────────────────────────
    if (empty($errors)) {
        try {
            db()->beginTransaction();

            // Generate system UID
            $sysUid = generate_uid();
            // Ensure uniqueness
            while (sv("SELECT COUNT(*) FROM system_users WHERE sys_uid=?", [$sysUid])) {
                $sysUid = generate_uid();
            }

            // Calculate SSC batch
            $classNum = (int)$classRow['class_num'];
            $sessionYear = (int)$sessionRow['session_year'];
            $sscBatch = $sessionYear + (10 - $classNum) + 1;

            // Roll number: next free one. The Student ID starts from the same number.
            $roll = $serial = enrollment_next_roll($classId, $sessionId);

            // Build Student ID: {ssc_batch_2digit}{class_num_2digit}{serial_3digit}. Play, Nursery and KG are 97, 98 and 99.
            $classCode = $classNum > 0 ? $classNum : 99 + $classNum;
            $studentId = sprintf('%02d%02d%03d', $sscBatch % 100, $classCode, $serial);

            // Ensure student ID unique (unlikely but safe)
            $idAttempt = 0;
            while (sv("SELECT COUNT(*) FROM students WHERE student_id=?", [$studentId]) && $idAttempt < 900) {
                $serial++;
                $studentId = sprintf('%02d%02d%03d', $sscBatch % 100, $classCode, $serial);
                $idAttempt++;
            }

            // Username = student_id (used for login)
            $username     = $studentId;
            $passwordHash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);

            // Insert system_users
            dbQuery(
                "INSERT INTO system_users (sys_uid, role, username, password_hash, is_active, created_at)
                 VALUES (?, 'student', ?, ?, 1, NOW())",
                [$sysUid, $username, $passwordHash]
            );

            // Handle photo upload
            if ($hasPhoto) {
                $uploadDir = __DIR__ . '/../uploads/student/photos/';
                if (!is_dir($uploadDir)) mkdir($uploadDir, 0755, true);
                $ext      = ['image/png' => 'png', 'image/webp' => 'webp'][$mime] ?? 'jpg'; // from the real file type, never the name
                $destFile = $uploadDir . $sysUid . '.' . $ext;
                if (move_uploaded_file($uploadedFile['tmp_name'], $destFile)) {
                    $photoPath = 'uploads/student/photos/' . $sysUid . '.' . $ext;
                }
            }

            // Insert students
            dbQuery(
                "INSERT INTO students
                    (sys_uid, student_id, full_name, gender, date_of_birth, phone, phone2,
                     email, father_name, mother_name, address, photo_path, ssc_batch)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                [
                    $sysUid, $studentId, $fullName, $gender,
                    $dob ?: null, $phone, $phone2 ?: null,
                    $email ?: null, $fatherName ?: null, $motherName ?: null,
                    $address ?: null, $photoPath, $sscBatch
                ]
            );

            dbQuery(
                "INSERT INTO enrollments
                    (sys_uid, class_id, session_id, group_id, status, roll_number,
                     main_subject_id, fourth_subject_id, eliminated_subject_id, admitted_at)
                 VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, NOW())",
                [$sysUid, $classId, $sessionId, $groupId, $roll,
                 $mainSubjectId, $fourthSubjectId, $elimSubjectId]
            );

            db()->commit();

            log_activity($_SESSION['ems_uid'], 'admit_student', 'students', $sysUid, [
                'name'       => $fullName,
                'student_id' => $studentId,
                'class'      => $classRow['label'],
            ]);

            setFlash('success',
                "Student <strong>" . h($fullName) . "</strong> admitted successfully! " .
                "Student ID: <strong>" . h($studentId) . "</strong> &nbsp;·&nbsp; " .
                "Password: <code style='background:rgba(255,255,255,.2);padding:1px 6px;border-radius:3px'>" . h($password) . "</code>"
            );
            redirect(BASE_URL . '/admin/students');

        } catch (Throwable $e) {
            db()->rollBack();
            error_log('EMS admission: ' . $e->getMessage());
            $errors[] = 'A database error occurred. Please try again.';
        }
    }
}

require_once __DIR__ . '/includes/admin-sidebar.php';
?>




<!-- ══ Page header ════════════════════════════════════════════════ -->
<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">New Admission</div>
      <div class="page-sub">
        <i class="fas fa-user-plus"></i>
        Admit a new student into the school
      </div>
    </div>
    <div class="page-actions">
      <a href="<?= BASE_URL ?>/admin/students" class="btn btn-outline">
        <i class="fas fa-arrow-left"></i> Back to Students
      </a>
    </div>
  </div>
</div>

<!-- ══ Error banner ═══════════════════════════════════════════════ -->
<?php if (!empty($errors)): ?>
<div class="alert alert-danger mb-4">
  <i class="fas fa-circle-exclamation" style="margin-top:4px;flex-shrink:0"></i>
  <div>
    <strong>Please fix the following errors:</strong>
    <ul class="error-list" style="margin-top:6px">
      <?php foreach ($errors as $err): ?>
        <li><i class="fas fa-circle-xmark" style="margin-top:4px;"></i><?= h($err) ?></li>
      <?php endforeach; ?>
    </ul>
  </div>
</div>
<?php endif; ?>

<!-- ══ Main Form ══════════════════════════════════════════════════ -->
<form method="POST" action="admission" enctype="multipart/form-data" id="admForm" novalidate>
  <input type="hidden" name="csrf_token" id="csrfToken" value="<?= csrf_token() ?>">

  <div class="adm-layout">

    <!-- ════════════════════════════════════════
         LEFT COLUMN — Main form
         ════════════════════════════════════════ -->
    <div class="adm-main">

      <!-- ── Section 1: Academic placement ──────────────────────── -->
      <div class="adm-section">
        <div class="section-hd">
          <div class="section-hd-icon si-blue"><i class="fas fa-school"></i></div>
          <div class="section-hd-title">Academic Placement</div>
          <span class="badge badge-blue" style="font-size:11px">Step 1 — Start here</span>
        </div>
        <div class="section-body">
          <div class="form-2">

            <!-- Session -->
            <div class="form-group mb-0">
              <label class="form-label">Academic Session <span class="req">*</span></label>
              <select name="session_id" class="form-control" id="selSession"
`                      onchange="updateIdPreview()" required>
                <option value="">— Select Session —</option>
                <?php foreach ($sessions as $s): ?>
                  <option value="<?= $s['session_id'] ?>"
                          data-year="<?= $s['session_year'] ?>"
                    <?= ((int)($formData['sessionId'] ?? 0) === (int)$s['session_id']
                          || (!$formData && (int)$s['session_id'] === $preselectSessionId)) ? 'selected' : '' ?>>
                    <?= h($s['label']) ?><?= $s['is_current'] ? ' (Current)' : '' ?>
                  </option>
                <?php endforeach; ?>
              </select>`
              <div class="form-hint"><i class="fas fa-circle-info"></i> The academic year this student begins</div>
            </div>

            <!-- Class -->
            <div class="form-group mb-0">
              <label class="form-label">Class <span class="req">*</span></label>
              <select name="class_id" class="form-control" id="selClass"
                      onchange="onClassChange(); updateIdPreview()" required>
                <option value="">— Select Class —</option>
                <?php foreach ($classes as $c): ?>
                  <option value="<?= $c['class_id'] ?>"
                          data-num="<?= $c['class_num'] ?>"
                    <?= ((int)($formData['classId'] ?? 0) === (int)$c['class_id']) ? 'selected' : '' ?>>
                    <?= h($c['label']) ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </div>

            <!-- Group — shown only for classes with groups -->
            <div class="form-group mb-0" id="groupWrap" style="display:none">
              <label class="form-label">Group <span class="req" id="groupReq">*</span></label>
              <select name="group_id" class="form-control" id="selGroup" onchange="onGroupChange()">
                <option value="">— Select Group —</option>
                <?php foreach ($groups as $g): ?>
                  <option value="<?= $g['group_id'] ?>"
                    <?= ((int)($formData['groupId'] ?? 0) === (int)$g['group_id']) ? 'selected' : '' ?>>
                    <?= h($g['group_name']) ?>
                  </option>
                <?php endforeach; ?>
              </select>
              <div class="form-hint"><i class="fas fa-circle-info"></i> Required for this class</div>
            </div>

          </div>

          <!-- Subject choices — shown only once a group is selected -->
          <div class="form-3" id="subjectChoiceWrap" style="display:none;margin-top:16px"
               data-prev-main="<?= h($formData['mainSubjectId'] ?? '') ?>"
               data-prev-fourth="<?= h($formData['fourthSubjectId'] ?? '') ?>"
               data-prev-elim="<?= h($formData['elimSubjectId'] ?? '') ?>">
            <div class="form-group mb-0">
              <label class="form-label">Main Subject <span class="req">*</span></label>
              <select name="main_subject_id" class="form-control" id="selMainSubject" onchange="onSubjectChoiceChange()">
                <option value="">— Select —</option>
              </select>
              <div class="form-hint"><i class="fas fa-circle-info"></i> Choice subject from own group</div>
            </div>

            <div class="form-group mb-0">
              <label class="form-label">4th Subject <span class="req">*</span></label>
              <select name="fourth_subject_id" class="form-control" id="selFourthSubject" onchange="onSubjectChoiceChange()">
                <option value="">— Select —</option>
              </select>
              <div class="form-hint"><i class="fas fa-circle-info"></i> Own group, or another group's choice subject</div>
            </div>

            <div class="form-group mb-0" id="elimSubjectWrap" style="display:none">
              <label class="form-label">Subject Not Taken <span class="req">*</span></label>
              <select name="eliminated_subject_id" class="form-control" id="selElimSubject">
                <option value="">— Select —</option>
              </select>
              <div class="form-hint"><i class="fas fa-circle-info"></i> Own-group subject dropped for the 4th subject</div>
            </div>
          </div>

        </div>
      </div>


      <!-- ── Section 2: Personal Information ───────────────────── -->
      <div class="adm-section">
        <div class="section-hd">
          <div class="section-hd-icon si-green"><i class="fas fa-user"></i></div>
          <div class="section-hd-title">Personal Information</div>
        </div>
        <div class="section-body">

          <!-- Full name -->
          <div class="form-group">
            <label class="form-label">Full Name <span class="req">*</span></label>
            <input type="text" name="full_name" class="form-control"
                   placeholder="Student's full name (as in birth certificate)"
                   maxlength="120" value="<?= h($formData['fullName'] ?? '') ?>"
                   oninput="updateSummary()" required>
          </div>

          <div class="form-2">

            <!-- Date of Birth -->
            <div class="form-group mb-0">
              <label class="form-label">Date of Birth</label>
              <input type="date" name="date_of_birth" class="form-control"
                     value="<?= h($formData['dob'] ?? '') ?>">
            </div>

            <!-- Gender -->
            <div class="form-group mb-0">
              <label class="form-label">Gender <span class="req">*</span></label>
              <div class="gender-opts" id="genderOpts">
                <?php
                $genderVal = $formData['gender'] ?? 'male';
                foreach ([
                    ['male',   'fa-mars',   'Male',   'selected-male'],
                    ['female', 'fa-venus',  'Female', 'selected-female'],
                    ['other',  'fa-genderless','Other','selected-other'],
                ] as [$val, $icon, $lbl, $selCls]):
                ?>
                <label class="gender-opt <?= $genderVal === $val ? $selCls : '' ?>"
                       onclick="selectGender('<?= $val ?>')">
                  <input type="radio" name="gender" value="<?= $val ?>"
                         <?= $genderVal === $val ? 'checked' : '' ?>>
                  <i class="fas <?= $icon ?> gender-icon" style="color:<?= $val==='male'?'var(--sky)':($val==='female'?'#ec4899':'var(--purple)') ?>"></i>
                  <span class="gender-label"><?= $lbl ?></span>
                </label>
                <?php endforeach; ?>
              </div>
            </div>

          </div>
        </div>
      </div>

      <!-- ── Section 3: Family & Contact ───────────────────────── -->
      <div class="adm-section">
        <div class="section-hd">
          <div class="section-hd-icon si-amber"><i class="fas fa-people-roof"></i></div>
          <div class="section-hd-title">Family &amp; Contact</div>
        </div>
        <div class="section-body">
          <div class="form-2">

            <div class="form-group mb-0">
              <label class="form-label">Father's Name</label>
              <input type="text" name="father_name" class="form-control"
                     placeholder="Father's full name" maxlength="120"
                     value="<?= h($formData['fatherName'] ?? '') ?>">
            </div>

            <div class="form-group mb-0">
              <label class="form-label">Mother's Name</label>
              <input type="text" name="mother_name" class="form-control"
                     placeholder="Mother's full name" maxlength="120"
                     value="<?= h($formData['motherName'] ?? '') ?>">
            </div>

            <div class="form-group mb-0">
              <label class="form-label">Phone <span class="req">*</span></label>
              <input type="tel" name="phone" class="form-control"
                     placeholder="01XXXXXXXXX" maxlength="20"
                     value="<?= h($formData['phone'] ?? '') ?>"
                     oninput="updateSummary()" required>
            </div>

            <div class="form-group mb-0">
              <label class="form-label">Phone 2
                <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(optional)</span>
              </label>
              <input type="tel" name="phone2" class="form-control"
                     placeholder="Alternate number" maxlength="20"
                     value="<?= h($formData['phone2'] ?? '') ?>">
            </div>

            <div class="form-group mb-0">
              <label class="form-label">Email
                <span style="font-weight:400;font-size:11.5px;color:var(--text-muted)">(optional)</span>
              </label>
              <input type="email" name="email" class="form-control"
                     placeholder="student@example.com" maxlength="120"
                     value="<?= h($formData['email'] ?? '') ?>">
            </div>

            <div class="form-group mb-0 form-full">
              <label class="form-label">Address</label>
              <input type="text" name="address" class="form-control"
                     placeholder="Village, Union, Upazila, District"
                     value="<?= h($formData['address'] ?? '') ?>">
            </div>

          </div>
        </div>
      </div>

      <!-- ── Section 4: Login Credentials ──────────────────────── -->
      <div class="adm-section">
        <div class="section-hd">
          <div class="section-hd-icon si-purple"><i class="fas fa-key"></i></div>
          <div class="section-hd-title">Login Credentials</div>
        </div>
        <div class="section-body">
          <div class="alert alert-info" style="margin-bottom:16px;padding:10px 14px;font-size:13px">
            <i class="fas fa-circle-info" style="margin-top:3px;flex-shrink:0"></i>
            <div>The student will log in with their <strong>Student ID</strong> (auto-generated above) and this password.</div>
          </div>
          <div class="form-group mb-0">
            <label class="form-label">Initial Password <span class="req">*</span></label>
            <div class="pwd-input-wrap">
              <input type="text" name="password" id="pwdField" class="form-control"
                     placeholder="Min 6 characters"
                     value="<?= h($formData['password'] ?? '123456') ?>"
                     oninput="checkAdmPwdStrength(this.value)" autocomplete="new-password">
              <div class="pwd-actions">
                <button type="button" class="pwd-action-btn pwd-gen-btn" onclick="genAdmPwd()">
                  <i class="fas fa-dice"></i> Auto
                </button>
              </div>
            </div>
            <div class="pwd-strength-bar-wrap">
              <div class="pwd-strength-bar" id="admPwdBar" style="width:0%"></div>
            </div>
            <div class="form-hint" id="admPwdHint">
              <i class="fas fa-circle-info"></i> Note this password — share it with the student
            </div>
          </div>
        </div>
        <!-- Submit bar inside form -->
        <div class="submit-bar">

  <span style="font-size:12.5px;color:var(--text-muted);margin-right:auto">
    <i class="fas fa-shield-halved"></i> All data is saved securely
  </span>

  <a href="<?= BASE_URL ?>/admin/students" class="btn btn-outline btn-lg">
    Cancel
  </a>

  <button type="submit" class="btn btn-primary btn-lg" id="submitBtn">
    <i class="fas fa-user-plus"></i> Complete Admission
  </button>

</div>
      </div>

    </div><!-- /.adm-main -->

    <!-- ════════════════════════════════════════
         RIGHT COLUMN — Sidebar
         ════════════════════════════════════════ -->
    <div class="adm-sidebar">

      <!-- Student ID Preview -->
      <div class="id-preview-card">
        <div class="section-hd" style="border-bottom:1px solid var(--border-light)">
          <div class="section-hd-icon si-blue"><i class="fas fa-id-card"></i></div>
          <div class="section-hd-title">Student ID Preview</div>
        </div>
        <div class="id-preview-inner">
          <div class="id-preview-label">Auto-Generated Student ID</div>
          <div class="id-preview-num placeholder" id="idPreviewNum">
            Select class &amp; session
          </div>
          <div class="id-breakdown" id="idBreakdown" style="display:none">
            <span class="id-part id-part-ssc"    id="bpSsc">—</span>
            <span style="color:var(--text-light);padding:3px 2px;font-size:11px">SSC</span>
            <span class="id-part id-part-class"  id="bpClass">—</span>
            <span style="color:var(--text-light);padding:3px 2px;font-size:11px">Class</span>
            <span class="id-part id-part-serial" id="bpSerial">—</span>
            <span style="color:var(--text-light);padding:3px 2px;font-size:11px">Serial</span>
          </div>
          <div class="id-preview-meta" id="idPreviewMeta"></div>
        </div>
      </div>

      <!-- Photo Upload -->
      <div class="adm-section">
        <div class="section-hd">
          <div class="section-hd-icon si-teal"><i class="fas fa-camera"></i></div>
          <div class="section-hd-title">Student Photo</div>
          <span style="font-size:11px;color:var(--text-muted)">Optional</span>
        </div>
        <div class="section-body">
          <div class="photo-upload-area">
            <div class="photo-preview-ring" onclick="document.getElementById('photoInput').click()">
              <img src="<?= BASE_URL ?>/assets/images/student-avatar-m.jpg"
                   id="photoPreview" alt="Photo preview">
              <div class="photo-overlay">
                <i class="fas fa-camera"></i>
                <span>Click to upload</span>
              </div>
            </div>
            <input type="file" name="photo" id="photoInput" accept="image/*"
                   style="display:none" onchange="previewPhoto(this)">
            <div class="photo-hint">
              JPG, PNG or WebP · Max 3MB<br>
              <button type="button" class="btn btn-sm btn-ghost" style="margin-top:4px"
                      onclick="document.getElementById('photoInput').click()">
                <i class="fas fa-upload"></i> Choose Photo
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Live Summary -->
      <div class="summary-card">
        <div class="section-hd" style="border-bottom:1px solid var(--border-light)">
          <div class="section-hd-icon si-gray"><i class="fas fa-clipboard-check"></i></div>
          <div class="section-hd-title">Admission Summary</div>
        </div>
        <div class="summary-item">
          <i class="fas fa-user"></i>
          <span class="summary-key">Name</span>
          <span class="summary-val" id="sumName" style="color:var(--text-light)">—</span>
        </div>
        <div class="summary-item">
          <i class="fas fa-venus-mars"></i>
          <span class="summary-key">Gender</span>
          <span class="summary-val" id="sumGender">Male</span>
        </div>
        <div class="summary-item">
          <i class="fas fa-school"></i>
          <span class="summary-key">Class</span>
          <span class="summary-val" id="sumClass" style="color:var(--text-light)">—</span>
        </div>
        <div class="summary-item">
          <i class="fas fa-calendar-alt"></i>
          <span class="summary-key">Session</span>
          <span class="summary-val" id="sumSession" style="color:var(--text-light)">—</span>
        </div>
        <div class="summary-item">
          <i class="fas fa-phone"></i>
          <span class="summary-key">Phone</span>
          <span class="summary-val" id="sumPhone" style="color:var(--text-light)">—</span>
        </div>
        <div class="summary-item">
          <i class="fas fa-graduation-cap"></i>
          <span class="summary-key">SSC Batch</span>
          <span class="summary-val" id="sumSsc" style="color:var(--text-light)">—</span>
        </div>
      </div>

    </div><!-- /.adm-sidebar -->
  </div><!-- /.adm-layout -->
</form>


<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>