<?php
/**
 * EMS — Setup page for a new school.
 *
 * Works only on a fresh copy. It is closed as soon as includes/config.local.php
 * exists (the last thing this page writes) or the uploads folder holds files.
 * It needs an empty database and never changes or deletes tables it did not make itself.
 */
require_once __DIR__ . '/includes/db.php'; // constants and session only, no connection yet
require_once __DIR__ . '/includes/school-setup.php';

const CONFIG_FILE = __DIR__ . '/includes/config.local.php';
const SCHEMA_FILE = __DIR__ . '/database/schema.sql';

header('Cache-Control: no-store');
if (isset($_GET['clean'])) { header('Content-Type: text/plain'); exit('ok'); } // asked for as /install?clean to test clean addresses

function e(mixed $s): string { return htmlspecialchars((string)$s, ENT_QUOTES | ENT_HTML5, 'UTF-8'); }

/** What the server must have: [text, ok, what to do]. */
function server_checks(): array {
    $list = [['PHP 8.1 or newer (this server: ' . PHP_VERSION . ')', PHP_VERSION_ID >= 80100, 'Choose a newer PHP version in the hosting panel.']];
    foreach (['pdo_mysql' => 'database', 'mbstring' => 'Bangla text', 'gd' => 'photos in PDF files', 'fileinfo' => 'photo upload'] as $ext => $for) {
        $list[] = ["PHP extension $ext ($for)", extension_loaded($ext), 'Switch it on in the hosting panel or in php.ini.'];
    }
    $list[] = ['PDF library (extensions/TCPDF)', is_file(__DIR__ . '/extensions/TCPDF/tcpdf.php'), 'Copy the TCPDF folder into extensions. README.md says where to get it.'];
    $list[] = ['Database file (database/schema.sql)', is_file(SCHEMA_FILE), 'Put the file schema.sql in the folder database. README.md says how to get it.'];
    foreach (['includes', 'uploads/school', 'uploads/student/photos', 'uploads/teacher/photos'] as $dir) {
        if (!is_dir(__DIR__ . '/' . $dir)) @mkdir(__DIR__ . '/' . $dir, 0755, true);
        $list[] = ["Folder $dir can be written", is_writable(__DIR__ . '/' . $dir), 'Give the web server write permission for this folder.'];
    }
    return $list;
}

/** Hidden files are easily lost while copying (GitHub's web upload skips them), so missing ones are written again. */
function protect_folders(): void {
    $deny = "# Internal files: never opened directly from a browser.\nRequire all denied\n";
    $list = ['uploads' => "# Uploaded files are only ever shown as images; scripts must not run here.\n<FilesMatch \"(?i)\\.(php\\d?|phtml|phar|pl|py|cgi|sh|html?|svg)\">\n    Require all denied\n</FilesMatch>\n"];
    foreach (['includes', 'admin/includes', 'teacher/includes', 'student/includes', 'database', 'extensions', 'docs'] as $dir) $list[$dir] = $deny;
    foreach ($list as $dir => $text) {
        $file = __DIR__ . "/$dir/.htaccess";
        if (is_dir(dirname($file)) && !is_file($file)) @file_put_contents($file, $text);
    }
}

function answer(bool $ok, string $msg, string $field = ''): never {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => $ok, 'msg' => $msg, 'field' => $field]);
    exit;
}

/** The statements of schema.sql one by one, without its default login. */
function schema_statements(): array {
    $sql = preg_replace('/^--.*$/m', '', str_replace("\r\n", "\n", (string)file_get_contents(SCHEMA_FILE)));
    $out = [];
    foreach (preg_split('/;\s*\n/', $sql . "\n") as $one) {
        $one = trim($one);
        if ($one === '' || preg_match('/^(START TRANSACTION|COMMIT|INSERT INTO|SET time_zone)/i', $one)) continue;
        $out[] = $one;
    }
    return $out;
}

/** Makes everything in the empty database. Returns the tables made so far through $made, for cleaning up after a problem. */
function build_school(PDO $pdo, array $in, array &$made): void {
    foreach (schema_statements() as $one) {
        $pdo->exec($one);
        if (preg_match('/^CREATE TABLE `([a-z0-9_]+)`/i', $one, $m)) $made[] = $m[1];
    }
    $run = function (string $sql, array $p) use ($pdo): int { $pdo->prepare($sql)->execute($p); return (int)$pdo->lastInsertId(); };

    $pdo->beginTransaction();
    foreach (['school_name' => $in['school_name'], 'school_short_name' => $in['short_name'], 'school_address' => $in['address'],
              'school_phone' => $in['phone'], 'school_email' => $in['email']] as $key => $value) {
        $run("INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)", [$key, $value]);
    }
    $run("INSERT INTO sessions (session_year, label, is_current, start_date, end_date) VALUES (?, ?, 1, ?, ?)",
        [$in['year'], 'Session ' . $in['year'], $in['year'] . '-01-01', $in['year'] . '-12-31']);

    $groups = []; // kind => id
    foreach ($in['groups'] as $name) {
        $id = $run("INSERT INTO `groups` (group_name, applies_from_class) VALUES (?, ?)", [$name, $in['group_from']]);
        if ($kind = group_kind($name)) $groups[$kind] ??= $id;
    }
    foreach (CLASS_NAMES as $num => $name) {
        if ($num < $in['class_first'] || $num > $in['class_last']) continue;
        $classId = $run("INSERT INTO classes (class_num, label) VALUES (?, ?)", [$num, $name]);
        if (!$in['subjects']) continue;
        foreach (usual_subjects($num, $in['groups'] && $num >= $in['group_from']) as [$subject, $code, $kind, $choice]) {
            if ($kind && !isset($groups[$kind])) continue;
            $run("INSERT INTO subjects (subject_name, subject_code, class_id, group_id, is_choice, is_active) VALUES (?, ?, ?, ?, ?, 1)",
                [$subject, $code, $classId, $kind ? $groups[$kind] : null, $choice]);
        }
    }
    $run("INSERT INTO system_users (sys_uid, role, username, password_hash, is_active) VALUES (?, 'admin', ?, ?, 1)",
        [bin2hex(random_bytes(5)), $in['username'], password_hash($in['password'], PASSWORD_BCRYPT, ['cost' => 12])]);
    $pdo->commit();
}

$closed = !ems_is_new_copy();

// ── Save ─────────────────────────────────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($closed) answer(false, 'The setup is finished already. This page is closed.');
    $token = $_POST['token'] ?? '';
    if (!is_string($token) || empty($_SESSION['setup_token']) || !hash_equals($_SESSION['setup_token'], $token)) answer(false, 'The page is too old. Please refresh it.');
    foreach (server_checks() as [$text, $ok, $todo]) if (!$ok) answer(false, "$text: $todo");

    $t = fn(string $key): string => is_string($_POST[$key] ?? null) ? trim($_POST[$key]) : '';
    $db = ['host' => $t('db_host'), 'port' => (int)$t('db_port'), 'name' => $t('db_name'), 'user' => $t('db_user'), 'pass' => is_string($_POST['db_pass'] ?? null) ? $_POST['db_pass'] : ''];
    $in = ['school_name' => $t('school_name'), 'short_name' => $t('short_name'), 'address' => $t('address'), 'phone' => $t('phone'), 'email' => $t('email'),
           'year' => (int)$t('year'), 'class_first' => (int)$t('class_first'), 'class_last' => (int)$t('class_last'), 'group_from' => (int)$t('group_from'),
           'subjects' => $t('subjects') === '1', 'username' => $t('username'), 'password' => is_string($_POST['password'] ?? null) ? $_POST['password'] : ''];

    if (!preg_match('/^[A-Za-z0-9._\-]{1,255}$/', $db['host'])) answer(false, 'Please check the database server. Usually it is localhost.', 'db_host');
    if ($db['port'] < 1 || $db['port'] > 65535) answer(false, 'Please check the port. Usually it is 3306.', 'db_port');
    if (!preg_match('/^[A-Za-z0-9_\-]{1,64}$/', $db['name'])) answer(false, 'The database name can only have English letters, numbers, _ and -', 'db_name');
    if ($db['user'] === '') answer(false, 'Please write the database user.', 'db_user');

    if ($in['school_name'] === '' || mb_strlen($in['school_name']) > 150) answer(false, 'Please write the school name (150 letters at most).', 'school_name');
    if (mb_strlen($in['short_name']) > 12) answer(false, 'The short name is too long (12 letters at most).', 'short_name');
    if (mb_strlen($in['address']) > 300) answer(false, 'The address is too long.', 'address');
    if ($in['phone'] !== '' && !preg_match('/^[0-9+\-\s()]{6,20}$/', $in['phone'])) answer(false, 'Please check the phone number.', 'phone');
    if ($in['email'] !== '' && !filter_var($in['email'], FILTER_VALIDATE_EMAIL)) answer(false, 'Please check the email address.', 'email');
    if ($in['year'] < 2000 || $in['year'] > 2099) answer(false, 'Please check the session year.', 'year');

    if ($t('class_first') === '' || !isset(CLASS_NAMES[$in['class_first']])) answer(false, 'Please choose the first class.', 'class_first');
    if ($t('class_last') === '' || !isset(CLASS_NAMES[$in['class_last']]) || $in['class_last'] < $in['class_first']) answer(false, 'The last class must not be before the first class.', 'class_last');
    $in['groups'] = [];
    if ($t('has_groups') === '1' && $in['group_from'] <= $in['class_last']) {
        if ($in['group_from'] < $in['class_first']) answer(false, 'Groups must start in one of your classes.', 'group_from');
        foreach (explode(',', $t('groups')) as $name) {
            $name = trim($name);
            if ($name === '') continue;
            if ($problem = group_name_problem($name)) answer(false, $problem, 'groups');
            $in['groups'][mb_strtolower($name)] = $name; // the same name two times counts once
        }
        if (!$in['groups']) answer(false, 'Please write the group names, or switch groups off.', 'groups');
    }

    if (!preg_match('/^[A-Za-z0-9._\-]{3,30}$/', $in['username'])) answer(false, 'The admin username needs 3 to 30 English letters or numbers, without spaces.', 'username');
    if (strlen($in['password']) < 8 || !preg_match('/[A-Za-z]/', $in['password']) || !preg_match('/[0-9]/', $in['password'])) answer(false, 'The admin password needs at least 8 characters, with a letter and a number.', 'password');
    if ($in['password'] !== ($_POST['password2'] ?? '')) answer(false, 'The two admin passwords are not the same.', 'password2');

    // Connect. The database is made here when it does not exist and the user is allowed to do that.
    $options = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_TIMEOUT => 8];
    $server  = 'mysql:host=' . $db['host'] . ';port=' . $db['port'] . ';charset=utf8mb4';
    try {
        try {
            $pdo = new PDO($server . ';dbname=' . $db['name'], $db['user'], $db['pass'], $options);
        } catch (PDOException $e) {
            if ((int)($e->errorInfo[1] ?? 0) !== 1049) throw $e; // 1049 = no such database
            $pdo = new PDO($server, $db['user'], $db['pass'], $options);
            $pdo->exec('CREATE DATABASE `' . $db['name'] . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
            $pdo->exec('USE `' . $db['name'] . '`');
        }
    } catch (PDOException $e) {
        error_log('EMS setup connection: ' . $e->getMessage());
        [$msg, $field] = match ((int)($e->errorInfo[1] ?? $e->getCode())) {
            1045       => ['The database user or password is wrong.', 'db_user'],
            1044, 1227 => ['This user may not use the database "' . $db['name'] . '". Make the database in the hosting panel and give this user all rights to it.', 'db_name'],
            default    => ['The database server does not answer. Check that MySQL is running and the server name is right.', 'db_host'],
        };
        answer(false, $msg, $field);
    }
    if ($pdo->query('SHOW TABLES')->fetchColumn() !== false) {
        answer(false, 'The database "' . $db['name'] . '" is not empty. Please use a new, empty database. Nothing was changed.', 'db_name');
    }

    ignore_user_abort(true);
    set_time_limit(180);
    $made = [];
    try {
        protect_folders();
        build_school($pdo, $in, $made);

        $config = "<?php\n// Private settings of this school, written by the setup page. Do not share this file.\n";
        foreach (['DB_HOST' => $db['host'], 'DB_PORT' => $db['port'], 'DB_NAME' => $db['name'], 'DB_USER' => $db['user'], 'DB_PASS' => $db['pass'],
                  'RL_SECRET' => bin2hex(random_bytes(32))] as $name => $value) {
            $config .= "define('$name', " . var_export($value, true) . ");\n";
        }
        $file = @fopen(CONFIG_FILE, 'x'); // 'x' never overwrites settings that exist
        if (!$file || fwrite($file, $config) !== strlen($config)) {
            if ($file) { fclose($file); @unlink(CONFIG_FILE); }
            throw new RuntimeException('config.local.php could not be written');
        }
        fclose($file);
    } catch (Throwable $e) {
        error_log('EMS setup: ' . $e->getMessage());
        if ($pdo->inTransaction()) $pdo->rollBack();
        try { // only the tables this run made
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
            foreach ($made as $table) $pdo->exec("DROP TABLE IF EXISTS `$table`");
        } catch (Throwable $e2) { error_log('EMS setup clean-up: ' . $e2->getMessage()); }
        answer(false, 'The setup did not work, and nothing was kept. The reason is in the error log of the server. You can try again.');
    }
    unset($_SESSION['setup_token']);
    answer(true, 'Your school is ready.');
}

// ── Page ─────────────────────────────────────────────────────────────────────
if ($closed) http_response_code(403);
$_SESSION['setup_token'] ??= bin2hex(random_bytes(32));
$checks = $closed ? [] : server_checks();
$allOk  = !in_array(false, array_column($checks, 1), true);
$link   = fn(string $path): string => e(BASE_URL . '/' . $path . '?v=' . (@filemtime(__DIR__ . '/' . $path) ?: 1));
$classOptions = function (int $selected): string {
    $html = '';
    foreach (CLASS_NAMES as $num => $name) $html .= '<option value="' . $num . '"' . ($num === $selected ? ' selected' : '') . '>' . $name . '</option>';
    return $html;
};
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>EMS Setup</title>
  <link rel="icon" type="image/png" sizes="32x32" href="<?= e(BASE_URL) ?>/assets/images/favicon/favicon-32x32.png">
  <script src="<?= $link('assets/js/theme.js') ?>"></script>
  <link rel="stylesheet" href="<?= $link('assets/css/dark.css') ?>">
  <link rel="stylesheet" href="<?= $link('assets/css/install.css') ?>">
</head>
<body>
<main class="ins">
  <header class="ins-head">
    <img src="<?= e(BASE_URL) ?>/assets/images/ems-logo.jpg" alt="">
    <h1>EMS Setup</h1>
    <?php if (!$closed): ?><p>Fill in this page once to start the EMS for your school. Everything except the database can be changed later.</p><?php endif; ?>
  </header>

  <?php if ($closed): ?>
  <section class="ins-card ins-end">
    <h2>The setup is finished</h2>
    <p>This page is closed.</p>
    <a class="ins-btn" href="<?= e(BASE_URL) ?>/">Go to login</a>
  </section>
  <?php else: ?>

  <section class="ins-card">
    <h2><span>1</span> Server</h2>
    <ul class="ins-checks">
      <?php foreach ($checks as [$text, $ok, $todo]): ?>
      <li class="<?= $ok ? 'yes' : 'no' ?>"><?= e($text) ?><?php if (!$ok): ?><small><?= e($todo) ?></small><?php endif; ?></li>
      <?php endforeach; ?>
      <li id="cleanCheck">Clean addresses (mod_rewrite)<small hidden>Switch on mod_rewrite, and AllowOverride All for this folder. Also check that the file .htaccess was copied.</small></li>
    </ul>
  </section>

  <form id="setupForm" novalidate autocomplete="off">
    <input type="hidden" name="token" value="<?= e($_SESSION['setup_token']) ?>">

    <section class="ins-card">
      <h2><span>2</span> Database</h2>
      <p>On web hosting, first make an empty database and a user in the hosting panel. On XAMPP the database is made for you.</p>
      <div class="ins-grid">
        <label>Database name<input name="db_name" value="ems" required></label>
        <label>Database user<input name="db_user" value="root" required></label>
        <label>Database password<input name="db_pass" type="password" autocomplete="new-password"><small>Empty on a normal XAMPP</small></label>
        <label>Server<input name="db_host" value="<?= e(DB_HOST) ?>" required></label>
        <label>Port<input name="db_port" value="<?= (int)DB_PORT ?>" inputmode="numeric" required></label>
      </div>
    </section>

    <section class="ins-card">
      <h2><span>3</span> School</h2>
      <div class="ins-grid">
        <label class="wide">School name<input name="school_name" maxlength="150" required><small>Write the name and address in English. Bangla letters are not joined correctly in PDF files</small></label>
        <label class="wide">Address<input name="address" maxlength="300"></label>
        <label>Phone<input name="phone" maxlength="20" inputmode="tel"></label>
        <label>Email<input name="email" type="email" maxlength="120"></label>
        <label>Short name<input name="short_name" maxlength="12"><small>Shown in the menu before "EMS". Empty: the first letters of the school name</small></label>
        <label>Session (year)<select name="year"><?php for ($y = (int)date('Y') - 1; $y <= (int)date('Y') + 1; $y++): ?><option<?= $y === (int)date('Y') ? ' selected' : '' ?>><?= $y ?></option><?php endfor; ?></select></label>
      </div>
    </section>

    <section class="ins-card">
      <h2><span>4</span> Classes</h2>
      <div class="ins-grid">
        <label>First class<select name="class_first"><?= $classOptions(6) ?></select></label>
        <label>Last class<select name="class_last"><?= $classOptions(10) ?></select></label>
      </div>
      <div id="groupPart">
        <label class="ins-check"><input type="checkbox" name="has_groups" value="1" checked> Students choose a group</label>
        <div class="ins-grid" id="groupFields">
          <label>Groups start from<select name="group_from"><?= $classOptions(9) ?></select></label>
          <label>Groups<input name="groups" value="Science, Arts, Commerce"><small>With a comma between the names</small></label>
        </div>
      </div>
      <label class="ins-check"><input type="checkbox" name="subjects" value="1" checked> Add the usual subjects for Class 1 to 10 <small>You can change or delete them later</small></label>
    </section>

    <section class="ins-card">
      <h2><span>5</span> Admin login</h2>
      <div class="ins-grid">
        <label class="wide">Username<input name="username" value="admin" maxlength="30" required></label>
        <label>Password<input name="password" type="password" autocomplete="new-password" required><small>At least 8 characters, with a letter and a number</small></label>
        <label>Password again<input name="password2" type="password" autocomplete="new-password" required></label>
      </div>
      <p>Write the password down. Nobody can read it later.</p>
    </section>

    <div class="ins-msg" id="setupMsg" role="alert" hidden></div>
    <button class="ins-btn" id="setupBtn" type="submit"<?= $allOk ? '' : ' disabled' ?>><?= $allOk ? 'Start the EMS' : 'First repair the red points above' ?></button>
  </form>

  <section class="ins-card ins-end" id="setupDone" hidden>
    <h2>Your school is ready</h2>
    <p>Log in as <strong>Admin</strong>. The dashboard shows the next steps.</p>
    <a class="ins-btn" href="<?= e(BASE_URL) ?>/">Go to login</a>
  </section>
  <script src="<?= $link('assets/js/install.js') ?>"></script>
  <?php endif; ?>
</main>
</body>
</html>
