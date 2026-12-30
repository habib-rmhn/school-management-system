<?php
/**
 * EMS Admin — Classes & Groups AJAX Handler
 * Actions: fetch, add_class, rename_class, delete_class,
 *          add_group, rename_group, delete_group, save_group_start
 * Something that students, exams or the routine already use is never deleted.
 */
require_once __DIR__ . '/../../includes/admin-session.php';
require_once __DIR__ . '/../../includes/school-setup.php';

header('Content-Type: application/json; charset=utf-8');

function ok(array $data = []): never {
    echo json_encode(array_merge(['ok' => true, 'csrf' => csrf_token()], $data)); exit;
}
function fail(string $msg): never {
    echo json_encode(['ok' => false, 'msg' => $msg, 'csrf' => csrf_token()]); exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Method not allowed.');
if (!csrf_verify()) fail('Your page is too old. Please refresh the page.');

$action = trim($_POST['action'] ?? '');

/** Everything the page shows. 'used' says why something can not be deleted ('' = it can). */
function state(): array {
    $classes = dbQuery(
        "SELECT c.class_id, c.class_num, c.label,
                (SELECT COUNT(*) FROM enrollments e JOIN sessions s ON s.session_id = e.session_id AND s.is_current = 1
                 WHERE e.class_id = c.class_id AND e.status = 'active') AS students,
                (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.class_id) AS records,
                (SELECT COUNT(*) FROM exams x WHERE x.class_id = c.class_id) AS exams,
                (SELECT COUNT(*) FROM class_routine r WHERE r.class_id = c.class_id) AS slots,
                (SELECT COUNT(*) FROM subjects b WHERE b.class_id = c.class_id) AS subjects
         FROM classes c ORDER BY c.class_num"
    )->fetchAll();
    $groups = dbQuery(
        "SELECT g.group_id, g.group_name,
                (SELECT COUNT(*) FROM enrollments e WHERE e.group_id = g.group_id) AS records,
                (SELECT COUNT(*) FROM exams x WHERE x.group_id = g.group_id) AS exams,
                (SELECT COUNT(*) FROM class_routine r WHERE r.group_id = g.group_id) AS slots,
                (SELECT COUNT(*) FROM subjects b WHERE b.group_id = g.group_id) AS subjects,
                (SELECT COUNT(*) FROM exam_subjects es JOIN subjects b ON b.subject_id = es.subject_id WHERE b.group_id = g.group_id)
              + (SELECT COUNT(*) FROM class_routine r JOIN subjects b ON b.subject_id = r.subject_id WHERE b.group_id = g.group_id)
              + (SELECT COUNT(*) FROM enrollments e JOIN subjects b ON b.subject_id IN (e.main_subject_id, e.fourth_subject_id, e.eliminated_subject_id)
                 WHERE b.group_id = g.group_id) AS subject_use
         FROM `groups` g ORDER BY g.group_id"
    )->fetchAll();
    foreach ([&$classes, &$groups] as &$list) {
        foreach ($list as &$row) {
            $why = [];
            if ((int)$row['records']) $why[] = 'students';
            if ((int)$row['exams'])   $why[] = 'exams';
            if ((int)$row['slots'])   $why[] = 'a class routine';
            if (!$why && (int)($row['subject_use'] ?? 0)) $why[] = 'subjects in use';
            $row['used'] = implode(', ', $why);
        }
        unset($row);
    }
    unset($list);
    return ['classes' => $classes, 'groups' => $groups, 'group_from' => group_from_class(true)];
}

/** Why groups can not start at class $new when they start at $old now. '' = they can. */
function group_start_problem(int $old, int $new): string {
    if ($new < $old) { // more classes get groups: their students would be without one
        $bad = dbQuery("SELECT c.label FROM classes c JOIN enrollments e ON e.class_id = c.class_id AND e.status = 'active' AND e.group_id IS NULL
                        WHERE c.class_num >= ? AND c.class_num < ? ORDER BY c.class_num LIMIT 1", [$new, $old])->fetchColumn();
        if ($bad) return "$bad already has students without a group. Groups can start there only while the class is empty.";
    } elseif ($new > $old) { // fewer classes have groups
        $bad = dbQuery(
            "SELECT c.label FROM classes c WHERE c.class_num >= ? AND c.class_num < ?
             AND (EXISTS (SELECT 1 FROM enrollments e WHERE e.class_id = c.class_id AND e.group_id IS NOT NULL)
               OR EXISTS (SELECT 1 FROM exams x WHERE x.class_id = c.class_id AND x.group_id IS NOT NULL)
               OR EXISTS (SELECT 1 FROM class_routine r WHERE r.class_id = c.class_id AND r.group_id > 0)
               OR EXISTS (SELECT 1 FROM subjects b WHERE b.class_id = c.class_id AND b.group_id IS NOT NULL))
             ORDER BY c.class_num LIMIT 1", [$old, $new])->fetchColumn();
        if ($bad) return "$bad already uses groups (students, subjects, exams or routine).";
    }
    return '';
}

function class_row(): array {
    return dbQuery("SELECT class_id, class_num, label FROM classes WHERE class_id = ?", [(int)($_POST['class_id'] ?? 0)])->fetch() ?: fail('This class was not found. Please refresh the page.');
}
function group_row(): array {
    return dbQuery("SELECT group_id, group_name FROM `groups` WHERE group_id = ?", [(int)($_POST['group_id'] ?? 0)])->fetch() ?: fail('This group was not found. Please refresh the page.');
}
/** The class name that was typed, checked. */
function typed_label(int $exceptId = 0): string {
    $label = trim($_POST['label'] ?? '');
    if ($label === '') fail('Please write the class name.');
    if (mb_strlen($label) > 20) fail('The class name is too long (20 letters at most).');
    if (dbQuery("SELECT COUNT(*) FROM classes WHERE label = ? AND class_id <> ?", [$label, $exceptId])->fetchColumn()) fail("There is already a class named \"$label\".");
    return $label;
}
function typed_group(int $exceptId = 0): string {
    $name = trim($_POST['group_name'] ?? '');
    if ($problem = group_name_problem($name)) fail($problem);
    if (dbQuery("SELECT COUNT(*) FROM `groups` WHERE group_name = ? AND group_id <> ?", [$name, $exceptId])->fetchColumn()) fail("There is already a group named \"$name\".");
    return $name;
}
/** Why this class or group can not be deleted. */
function used_by(string $list, string $key, int $id): string {
    foreach (state()[$list] as $row) if ((int)$row[$key] === $id) return $row['used'];
    return '';
}
function done(string $type, string $target, int $id, string $name, string $msg): never {
    log_activity($_SESSION['ems_uid'], $type, $target, (string)$id, ['name' => $name]);
    ok(['msg' => $msg] + state());
}

try {
    if ($action === 'fetch') ok(state());

    if ($action === 'add_class') {
        $num = filter_var($_POST['class_num'] ?? '', FILTER_VALIDATE_INT);
        if ($num === false || !isset(CLASS_NAMES[$num])) fail('Please choose the class.');
        if (dbQuery("SELECT COUNT(*) FROM classes WHERE class_num = ?", [$num])->fetchColumn()) fail(CLASS_NAMES[$num] . ' exists already.');
        $label = typed_label();
        dbQuery("INSERT INTO classes (class_num, label) VALUES (?, ?)", [$num, $label]);
        done('add_class', 'classes', (int)db()->lastInsertId(), $label, "$label was added. Now add its subjects on the Subjects page.");
    }

    if ($action === 'rename_class') {
        $class = class_row();
        $label = typed_label((int)$class['class_id']);
        dbQuery("UPDATE classes SET label = ? WHERE class_id = ?", [$label, $class['class_id']]);
        done('rename_class', 'classes', (int)$class['class_id'], $class['label'] . ' → ' . $label, 'The name was saved.');
    }

    if ($action === 'delete_class') {
        $class = class_row();
        if ($used = used_by('classes', 'class_id', (int)$class['class_id'])) fail($class['label'] . " can not be deleted. It has $used.");
        db()->beginTransaction();
        dbQuery("DELETE FROM subjects WHERE class_id = ?", [$class['class_id']]);
        dbQuery("DELETE FROM classes WHERE class_id = ?", [$class['class_id']]);
        db()->commit();
        done('delete_class', 'classes', (int)$class['class_id'], $class['label'], $class['label'] . ' was deleted.');
    }

    if ($action === 'add_group') {
        $name = typed_group();
        $from = group_from_class();
        if ($from === 999) { // the first group: the admin also chose where groups start
            $from = filter_var($_POST['group_from'] ?? '', FILTER_VALIDATE_INT);
            if ($from === false || !isset(CLASS_NAMES[$from])) fail('Please choose the class where groups start.');
            if ($problem = group_start_problem(999, $from)) fail($problem);
        }
        dbQuery("INSERT INTO `groups` (group_name, applies_from_class) VALUES (?, ?)", [$name, $from]);
        done('add_group', 'groups', (int)db()->lastInsertId(), $name, "$name was added.");
    }

    if ($action === 'rename_group') {
        $group = group_row();
        $name  = typed_group((int)$group['group_id']);
        dbQuery("UPDATE `groups` SET group_name = ? WHERE group_id = ?", [$name, $group['group_id']]);
        done('rename_group', 'groups', (int)$group['group_id'], $group['group_name'] . ' → ' . $name, 'The name was saved.');
    }

    if ($action === 'delete_group') {
        $group = group_row();
        if ($used = used_by('groups', 'group_id', (int)$group['group_id'])) fail($group['group_name'] . " can not be deleted. It has $used.");
        db()->beginTransaction();
        dbQuery("DELETE FROM subjects WHERE group_id = ?", [$group['group_id']]);
        dbQuery("DELETE FROM `groups` WHERE group_id = ?", [$group['group_id']]);
        db()->commit();
        done('delete_group', 'groups', (int)$group['group_id'], $group['group_name'], $group['group_name'] . ' was deleted.');
    }

    if ($action === 'save_group_start') {
        $from = filter_var($_POST['group_from'] ?? '', FILTER_VALIDATE_INT);
        if ($from === false || !isset(CLASS_NAMES[$from])) fail('Please choose the class where groups start.');
        if (group_from_class() === 999) fail('Add a group first.');
        if ($problem = group_start_problem(group_from_class(), $from)) fail($problem);
        dbQuery("UPDATE `groups` SET applies_from_class = ?", [$from]);
        done('group_start', 'groups', 0, 'from ' . CLASS_NAMES[$from], 'Groups start from ' . CLASS_NAMES[$from] . ' now.');
    }
} catch (Throwable $e) {
    if (db()->inTransaction()) db()->rollBack();
    error_log('EMS classes: ' . $e->getMessage());
    fail('Nothing was changed because of a server problem. Please refresh the page and try again.');
}

fail('Unknown action.');
