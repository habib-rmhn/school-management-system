<?php
/**
 * EMS — Class names, usual subjects and the rules for changing classes and groups.
 * Used by the setup page (install.php) and by Admin → Classes & Groups.
 */

/** Class number => usual name. The number puts the classes in order; the name can be changed. */
const CLASS_NAMES = [
    -2 => 'Play', -1 => 'Nursery', 0 => 'KG',
    1 => 'Class 1', 2 => 'Class 2', 3 => 'Class 3', 4 => 'Class 4', 5 => 'Class 5', 6 => 'Class 6',
    7 => 'Class 7', 8 => 'Class 8', 9 => 'Class 9', 10 => 'Class 10', 11 => 'Class 11', 12 => 'Class 12',
];

/**
 * The usual subjects of a class in Bangladesh: [name, code, group kind, is_choice].
 * Group kind: null = everybody, or 'science', 'arts', 'commerce'. Classes 11, 12 and those before Class 1 have none.
 */
function usual_subjects(int $classNum, bool $withGroups): array {
    if ($classNum < 1 || $classNum > 10) return [];
    if ($classNum <= 5) {
        $list = [['Bangla', null, null, null], ['English', null, null, null], ['Mathematics', null, null, null]];
        if ($classNum >= 3) {
            foreach (['Science', 'Bangladesh & Global Studies', 'Religion & Moral Education'] as $name) $list[] = [$name, null, null, null];
        }
        return $list;
    }
    $list = [
        ['Bangla First Paper', '101', null, null], ['Bangla Second Paper', '102', null, null],
        ['English First Paper', '107', null, null], ['English Second Paper', '108', null, null],
        ['Mathematics', '109', null, null], ['Bangladesh & Global Studies', '150', null, null],
        ['Religion & Moral Education', '111', null, null], ['ICT', '154', null, null],
        ['Agriculture Studies', '134', null, null],
    ];
    if (!$withGroups) {
        $list[] = ['Science', '127', null, null];
        return $list;
    }
    return array_merge($list, [
        ['Physics', '136', 'science', null], ['Chemistry', '137', 'science', null],
        ['Biology', '138', 'science', 1], ['Higher Mathematics', '126', 'science', 1],
        ['History', '153', 'arts', null], ['Geography & Environment', '140', 'arts', null],
        ['Economics', '141', 'arts', 1], ['Science', '127', 'arts', 1],
        ['Accounting', '253', 'commerce', null], ['Finance & Banking', '292', 'commerce', null],
        ['Business Entrepreneurship', '286', 'commerce', null],
    ]);
}

/** 'science', 'arts' or 'commerce' for a group name, '' when it is something else. */
function group_kind(string $name): string {
    $name = strtolower($name);
    if (str_contains($name, 'scien')) return 'science';
    if (str_contains($name, 'art') || str_contains($name, 'humanit')) return 'arts';
    if (str_contains($name, 'commerce') || str_contains($name, 'business')) return 'commerce';
    return '';
}

/** Says what is wrong with a group name, or '' when it is fine. */
function group_name_problem(string $name): string {
    if ($name === '') return 'Please write the group name.';
    if (mb_strlen($name) > 30) return 'The group name is too long (30 letters at most).';
    if (!preg_match('/^[\p{L}\p{M}\p{N} &.\-]+$/u', $name)) return 'A group name can only have letters, numbers, spaces, & . and -';
    return '';
}
