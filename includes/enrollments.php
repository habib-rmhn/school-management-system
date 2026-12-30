<?php
/**
 * EMS — Enrollment rules shared by admission, class upgrade and class edit.
 */

/** Next free roll number: highest used + 1 (a gap left by a student who left is not reused). */
function enrollment_next_roll(int $classId, int $sessionId): int {
    return (int)dbQuery("SELECT COALESCE(MAX(roll_number), 0) + 1 FROM enrollments WHERE class_id = ? AND session_id = ?",
        [$classId, $sessionId])->fetchColumn();
}

/**
 * Choice subjects (main / 4th) of a class, for one group.
 * They are marked "choice" on the Subjects page. When a class has none marked,
 * the subjects with the same name and group as in the other class are used
 * (Biology is a choice in Class 9, so it is one in Class 10 too).
 * A group may have none at all: Commerce students often take all their group subjects.
 */
function enrollment_choice_subjects(int $classId, int $groupId): array {
    $all = dbQuery(
        "SELECT s.subject_id, s.subject_name, s.subject_code, s.group_id, g.group_name
         FROM subjects s JOIN `groups` g ON g.group_id = s.group_id
         WHERE s.class_id = ? AND s.is_active = 1
           AND (s.is_choice = 1
                OR (NOT EXISTS (SELECT 1 FROM subjects x WHERE x.class_id = s.class_id AND x.is_choice = 1 AND x.is_active = 1)
                    AND EXISTS (SELECT 1 FROM subjects y WHERE y.subject_name = s.subject_name AND y.group_id = s.group_id AND y.is_choice = 1 AND y.is_active = 1)))
         ORDER BY g.group_name, s.subject_name", [$classId]
    )->fetchAll();
    return ['own_group'    => array_values(array_filter($all, fn($s) => (int)$s['group_id'] === $groupId)),
            'other_groups' => array_values(array_filter($all, fn($s) => (int)$s['group_id'] !== $groupId))];
}

/**
 * Checks group and subject choices against the database.
 * Returns ['group_id','main','fourth','elim'], or a text saying what is wrong.
 */
function enrollment_check_choices(int $classId, int $classNum, int $groupId, int $main, int $fourth, int $elim): array|string {
    if ($classNum < group_from_class()) return ['group_id' => null, 'main' => null, 'fourth' => null, 'elim' => null];
    if (!$groupId) return 'choose a group.';

    $list  = enrollment_choice_subjects($classId, $groupId);
    $own   = array_map('intval', array_column($list['own_group'], 'subject_id'));
    $other = array_map('intval', array_column($list['other_groups'], 'subject_id'));
    if (!$own) {
        // Nothing to choose: the first subject of the group is the main subject, no 4th subject.
        $first = dbQuery("SELECT MIN(subject_id) FROM subjects WHERE class_id = ? AND group_id = ? AND is_active = 1", [$classId, $groupId])->fetchColumn();
        return ['group_id' => $groupId, 'main' => $first ? (int)$first : null, 'fourth' => null, 'elim' => null];
    }

    if (!$main)            return 'choose the main subject.';
    if (!$fourth)          return 'choose the 4th subject.';
    if ($main === $fourth) return 'choose two different subjects: the main subject and the 4th subject are the same.';
    if (!in_array($main, $own, true)) return 'choose a main subject from this group.';
    if (in_array($fourth, $own, true)) {
        $elim = 0; // both choices are from the own group, nothing is dropped
    } elseif (!in_array($fourth, $other, true)) {
        return 'choose the 4th subject again, it is not valid.';
    } elseif (!in_array($elim, $own, true) || $elim === $main) {
        return 'choose the subject this student does not take (the 4th subject is from another group).';
    }
    return ['group_id' => $groupId, 'main' => $main, 'fourth' => $fourth, 'elim' => $elim ?: null];
}
