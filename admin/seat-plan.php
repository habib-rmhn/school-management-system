<?php
/**
 * EMS Admin — Seat Plan
 *
 * Three simple steps on one page:
 *   1. Choose the classes to seat (one or many of the same exam)
 *   2. Tap the rooms; enough rooms are already chosen automatically
 *   3. One button makes the plan; then print, move or exclude students
 */
require_once __DIR__ . '/../includes/admin-session.php';

$pageTitle  = 'Seat Plan';
$activeNav  = 'seat-plan';
$breadcrumb = ['Examinations', 'Seat Plan'];

$sessions = dbQuery("SELECT session_id, label, is_current FROM sessions ORDER BY session_year DESC")->fetchAll();

require_once __DIR__ . '/includes/admin-sidebar.php';
?>

<div class="page-header">
  <div class="page-header-top">
    <div>
      <div class="page-title">Seat Plan</div>
      <div class="page-sub"><i class="fas fa-chair"></i> Give every student a seat for the exam</div>
    </div>
    <div class="page-actions">
      <label class="sp-session">Session
        <select id="spSession" class="form-control" onchange="loadExams()">
          <?php foreach ($sessions as $s): ?>
          <option value="<?= (int)$s['session_id'] ?>" <?= $s['is_current'] ? 'selected' : '' ?>><?= h($s['label']) ?></option>
          <?php endforeach; ?>
        </select>
      </label>
    </div>
  </div>
</div>

<ol class="sp-steps" id="spSteps">
  <li><button type="button" onclick="goStep(1)"><b>1</b> Classes</button></li>
  <li><button type="button" onclick="goStep(2)"><b>2</b> Rooms</button></li>
  <li><button type="button" onclick="goStep(3)"><b>3</b> Seat plan</button></li>
</ol>

<!-- STEP 1 -->
<section id="step1" class="sp-step">
  <p class="sp-help">Tap the classes you want to seat together, then press <strong>Next</strong>.</p>
  <div id="examList"><div class="empty-state"><i class="fas fa-spinner spin"></i></div></div>
</section>

<!-- STEP 2 -->
<section id="step2" class="sp-step" hidden>
  <div class="sp-need card" id="needBox"></div>
  <div class="sp-row-head">
    <h2>Which rooms do you want to use?</h2>
    <button type="button" class="btn btn-outline" onclick="suggestRooms()"><i class="fas fa-wand-magic-sparkles"></i> Choose for me</button>
  </div>
  <div class="sp-rooms" id="roomTiles"></div>

  <details class="card sp-options">
    <summary><i class="fas fa-sliders"></i> More options</summary>
    <div class="sp-options-body">
      <fieldset>
        <legend>Seat order</legend>
        <label><input type="radio" name="order" value="roll" checked> By roll number</label>
        <label><input type="radio" name="order" value="name"> By name</label>
        <label><input type="radio" name="order" value="random"> Mixed up (random)</label>
      </fieldset>
      <fieldset>
        <legend>Room of a student</legend>
        <label><input type="radio" name="same" value="1" checked> Same room on every exam day (easiest for students)</label>
        <label><input type="radio" name="same" value="0"> Can change from day to day (needs fewer rooms)</label>
      </fieldset>
      <fieldset id="mixBox">
        <legend>Classes</legend>
        <label><input type="checkbox" id="optMix"> Seat different classes next to each other (harder to copy)</label>
      </fieldset>
    </div>
  </details>
</section>

<!-- STEP 3 -->
<section id="step3" class="sp-step" hidden>
  <div class="sp-row-head">
    <div>
      <h2 id="planTitle"></h2>
      <p class="sp-help" id="planSub"></p>
    </div>
    <select id="planDay" class="form-control sp-day" aria-label="Exam day" onchange="updatePrintLinks()"></select>
  </div>
  <div class="sp-print" id="printBar"></div>
  <div id="planAlerts"></div>
  <div class="sp-plan" id="planRooms"></div>
  <div class="sp-danger">
    <button type="button" class="btn btn-outline" onclick="goStep(2)"><i class="fas fa-rotate-right"></i> Make it again</button>
    <button type="button" class="btn btn-ghost text-danger" onclick="clearPlan()"><i class="fas fa-trash"></i> Remove this plan</button>
  </div>
</section>

<div class="sp-bar" id="spBar" hidden>
  <div id="barText"></div>
  <div class="sp-bar-btns" id="barBtns"></div>
</div>

<!-- Room students -->
<dialog class="sp-dialog" id="roomDialog" aria-labelledby="rdTitle">
  <header>
    <div><h3 id="rdTitle"></h3><p id="rdSub"></p></div>
    <button type="button" class="btn btn-ghost" onclick="roomDialog.close()" aria-label="Close"><i class="fas fa-xmark"></i></button>
  </header>
  <input type="search" class="form-control" id="rdSearch" placeholder="Name, roll or student ID" oninput="renderRoomStudents()">
  <div id="rdList" class="sp-students"></div>
</dialog>

<!-- Add / change room -->
<dialog class="sp-dialog sp-small" id="editRoomDialog" aria-labelledby="erTitle">
  <form onsubmit="saveRoom(event)">
    <header>
      <h3 id="erTitle">Add room</h3>
      <button type="button" class="btn btn-ghost" onclick="editRoomDialog.close()" aria-label="Close"><i class="fas fa-xmark"></i></button>
    </header>
    <div class="form-group"><label class="form-label" for="erName">Room name or number</label>
      <input class="form-control" id="erName" maxlength="40" required placeholder="Room 101"></div>
    <div class="form-group"><label class="form-label" for="erCap">How many students can sit?</label>
      <input class="form-control" id="erCap" type="number" min="1" max="500" value="30" required></div>
    <div class="form-group"><label class="form-label" for="erDesc">Where is it? (optional)</label>
      <input class="form-control" id="erDesc" maxlength="120" placeholder="Ground floor"></div>
    <footer>
      <button type="button" class="btn btn-ghost text-danger" id="erDelete" onclick="deleteRoom()"><i class="fas fa-trash"></i> Remove</button>
      <button class="btn btn-primary" id="erSave">Save room</button>
    </footer>
  </form>
</dialog>

<input type="hidden" id="csrfToken" value="<?= csrf_token() ?>">

<?php require_once __DIR__ . '/includes/admin-footer.php'; ?>
