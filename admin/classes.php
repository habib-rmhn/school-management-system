<?php
/**
 * EMS Admin — Classes & Groups
 * The classes of this school, the groups (Science, Arts ...) and the class where groups start.
 */
require_once __DIR__ . '/../includes/admin-session.php';
require_once __DIR__ . '/../includes/school-setup.php';

$pageTitle  = 'Classes & Groups';
$activeNav  = 'classes';
$breadcrumb = ['Academic Setup', 'Classes & Groups'];

require_once __DIR__ . '/includes/admin-sidebar.php';

$names = [];
foreach (CLASS_NAMES as $num => $name) $names[] = ['num' => $num, 'name' => $name];
$pageData = ['names' => $names];
?>

<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Classes &amp; Groups</div>
      <div class="page-sub"><i class="fas fa-layer-group"></i> The classes and groups of your school</div>
    </div>
  </div>
</div>

<div class="cg-grid">

  <!-- Classes -->
  <div class="card mb-0">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-school"></i> Classes</div>
      <button class="btn btn-sm btn-primary" id="btnAddClass" onclick="addClass()"><i class="fas fa-plus"></i> Add Class</button>
    </div>
    <div id="classList" class="cg-list"><div class="cg-empty"><i class="fas fa-spinner spin"></i></div></div>
  </div>

  <!-- Groups -->
  <div class="card mb-0">
    <div class="card-header">
      <div class="card-title"><i class="fas fa-object-group"></i> Groups</div>
      <button class="btn btn-sm btn-primary" onclick="addGroup()"><i class="fas fa-plus"></i> Add Group</button>
    </div>
    <div class="cg-start" id="startWrap" style="display:none">
      <label class="form-label" for="groupStart">Groups start from</label>
      <select class="form-control" id="groupStart" onchange="saveGroupStart()"></select>
    </div>
    <div id="groupList" class="cg-list"></div>
  </div>

</div>

<div class="alert alert-info" style="margin-top:20px">
  <i class="fas fa-circle-info"></i>
  <div>Students of the last class finish school in Class Upgrade. A class or group that already has students, exams or a routine can not be deleted, but its name can be changed.</div>
</div>

<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>
