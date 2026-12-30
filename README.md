<div align="center">

# School EMS

### Education Management System

A school management application connecting administration, teachers, and students through dedicated portals.

**PHP · MySQL / MariaDB · Vanilla JavaScript · TCPDF**

[Features](#features) · [Screenshots](docs/screenshots/README.md) · [Installation](#installation) · [Project structure](#project-structure)

</div>

---

## Overview

School EMS brings student admission, academic planning, attendance, examinations, results, and fee records into one application. It was first built for Khajura Kathaltala High School and can be installed for any school: each school chooses its own classes (Play to Class 12), groups, subjects, name, and logo. It includes academic sessions, subject choices, scholarships, and student promotion. One installation serves one school.

Administrators manage school operations, teachers work with their assigned classes and subjects, and students access their own academic and financial records. The application uses server-rendered PHP pages with AJAX interactions and separate responsive interfaces for each role.

School name, logo, classes, and groups are set in the browser. A setup page starts a new school, and every portal has a light and a dark theme.

**What is not in this repository:** the database file, real records, and the TCPDF and Matomo Device Detector libraries. [Installation](#installation) explains how to get them. To request the database file, contact **[habibur@eidhl.com](mailto:habibur@eidhl.com)**.

## Preview

![School EMS administrator dashboard](docs/screenshots/admin-dashboard.png)

Visit the **[screenshot gallery](docs/screenshots/README.md)** for the setup page, administrator tools, teacher portal, and student portal. All names in the pictures are invented.

## Contents

- [Overview](#overview)
- [Preview](#preview)
- [Features](#features)
- [User roles](#user-roles)
- [Typical school workflow](#typical-school-workflow)
- [Technology](#technology)
- [System requirements](#system-requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Architecture and database](#architecture-and-database)
- [Workflow limits](#workflow-limits)
- [Page and endpoint reference](#page-and-endpoint-reference)
- [PDF and printing](#pdf-and-printing)
- [Troubleshooting](#troubleshooting)
- [Development and verification](#development-and-verification)
- [Security considerations](#security-considerations)
- [Contributing](#contributing)
- [Project details](#project-details)
- [License and copyright](#license-and-copyright)

## Features

### Administrator portal

| Area | Capabilities |
| --- | --- |
| Dashboard | School overview, summary cards, charts, and navigation to operational tools. |
| Admission and students | Admit students, manage profiles and photos, maintain enrollment details, filter records, manage account status, and export student information. |
| Teachers | Manage teacher profiles, contact details, photos, account status, and passwords. |
| Academic sessions | Create and edit sessions and select the current academic session. |
| Subjects | Manage class/group subjects and subject configuration. |
| Classes and groups | Add, rename, or delete classes and groups, and choose the class where groups start. |
| Teacher assignments | Assign teaching responsibilities by academic context. |
| Class routine | Manage timetable periods and slots with teacher conflict checks. |
| Attendance | Record attendance, inspect date status, and review reports and summaries. |
| Examinations | Create exams, configure exam subjects and schedules, and manage exam states. |
| Marks | Enter and update marks, calculate grades, review subject progress, and maintain result summaries. |
| Results | Review results, publish or unpublish them, and download result sheets, marksheets, and admit cards. |
| Seat planning | Choose exams, choose rooms, and make the plan in three steps. Classes can be mixed, students can be moved, and notice, door, and attendance sheets can be downloaded. |
| Payments | Add fees for a student or a whole class, account for scholarships, record payments, and download receipts. |
| Class upgrade | Move students to the next class, keep them in the same class, or mark them as left, with group and subject choices. |
| Account administration | Find users, generate passwords, and reset account passwords. |
| Logs | Review login history and activity records, including administrative notifications. Login records are deleted after 90 days and activity records after 1 year. |
| Settings | Update school details and logo, change the administrator password, inspect system information, and manage maintenance mode. |

### Teacher portal

- Dashboard with teaching information and pending work.
- Today's classes and personal teaching routine.
- Student rosters for assigned classes.
- Attendance entry for authorized classes.
- Marks entry for assigned subjects.
- Profile, contact information, photo upload, and password changes.

### Student portal

- Personal dashboard and profile.
- Class routine and monthly attendance history.
- Published examination results.
- Exam room for each exam day.
- Admit card and marksheet downloads (PDF), subject to eligibility checks.
- Payment ledger with dues and recorded payments.
- Password changes.

### Every portal

- Light and black dark theme. The choice is saved with the account and used on every device.
- Works on phones, tablets, and computers.

Payment features track dues and receipts recorded by staff; no online payment gateway is included in the current application.

## User roles

| Role | Main responsibility | Entry page |
| --- | --- | --- |
| Administrator | School-wide records, configuration, and academic operations | `/admin/dashboard` |
| Teacher | Assigned teaching, attendance, and marks workflows | `/teacher/dashboard` |
| Student | Personal academic records and payment information | `/student/dashboard` |

All roles sign in through `index.php`. Authentication accepts a username or system UID; students can also use their student ID. Protected pages use role-specific session guards, and teacher/student handlers apply assignment or ownership checks where relevant.

Teacher class access is derived from `class_routine` assignments for the current session; subject access also checks the teacher, session, class, and subject. Student handlers resolve enrollments against the signed-in student's UID. These roles are fixed in the source; a configurable permission editor is not included.

## Typical school workflow

1. Fill in the setup page, then check the school profile, classes, groups, and current academic session.
2. Set up subjects, add teachers, and assign teaching responsibilities.
3. Admit students and verify class, group, roll, and subject choices.
4. Build class routines and record attendance.
5. Create exams and configure subject schedules and marks.
6. Select exam rooms, review participation and conflicts, and generate seat allocations.
7. Enter marks, review summaries, and publish results for students. Teachers enter marks while the exam is in `draft`.
8. Maintain fee dues and payments throughout the session.
9. Use Class Upgrade at the end of the year to enroll students for the next session.

## Technology

| Layer | Implementation |
| --- | --- |
| Backend | Plain PHP with procedural page scripts and shared helpers |
| Database | MySQL-compatible database using PDO, prepared statements, and InnoDB tables |
| Frontend | HTML, CSS, vanilla JavaScript, Fetch API, and FormData |
| Charts | Locally bundled Chart.js asset |
| Documents | Separately installed TCPDF with one shared school template |
| Device information | Composer dependency `matomo/device-detector` |
| Icons and fonts | Font Awesome and Google Fonts loaded from external services |
| Web server | Apache with clean URLs through `mod_rewrite` |

There is no Node.js build step or frontend package installation required for the current PHP application.

## System requirements

| Requirement | Notes |
| --- | --- |
| PHP | PHP 8.1 or newer. Developed on PHP 8.2; check the requirements of the dependency releases you install. |
| Database | MariaDB 10.4 or newer with InnoDB and `utf8mb4`. MySQL 8 is expected to work but has not been tested. |
| PHP extensions | `pdo_mysql`, `mbstring`, `gd`, and `fileinfo`. The setup page checks them. |
| Web server | Apache with `mod_rewrite` and appropriate `AllowOverride` settings for the supplied `.htaccess`. |
| Dependency setup | Composer for Device Detector, or a locally prepared Composer vendor directory transferred to the application host. |
| Browser | JavaScript enabled and Fetch API support. |
| Filesystem | Writable upload folders and `includes/maintenance-status.php` for their respective features. |
| Network | CDN access for fonts/icons; optional public-IP lookup uses PHP URL streams (`allow_url_fopen`). |

## Installation

The setup page checks the server and does most of the work. You need Apache, PHP, and MariaDB, for example [XAMPP](https://www.apachefriends.org/).

### 1. Copy the files

Download this repository (**Code → Download ZIP**) and copy its content to the web folder: `C:\xampp\htdocs` on XAMPP, usually `public_html` on web hosting. Copy the hidden file `.htaccess` too. The top of a domain or subdomain is best; a sub-folder also works.

### 2. Add the PDF library (TCPDF)

Download a classic **6.x** release from the [official TCPDF releases](https://github.com/tecnickcom/TCPDF/releases) and extract it so that this file exists:

```text
extensions/TCPDF/tcpdf.php
```

Version 7 has a different structure and has not been tested. The Bangla font is part of this repository and is added to TCPDF by itself; for that, PHP needs write permission for `extensions/TCPDF/fonts/`.

### 3. Add Device Detector (optional)

It shows more exact browser and device names in the login logs. Everything else works without it. With [Composer](https://getcomposer.org/) installed, run this in the project folder:

```sh
composer install --working-dir=extensions
```

On XAMPP, first switch on `extension=zip` in `C:\xampp\php\php.ini`, or Composer can not unpack the files. On hosting without Composer, run it on your computer and copy the folder `extensions/vendor/` to the server.

### 4. Add the database file

**Database files (`.sql`) are not provided on GitHub.** Email **[habibur@eidhl.com](mailto:habibur@eidhl.com)** to request `schema.sql` for this version. Make a folder named `database` in the project and put the file there:

```text
database/schema.sql
```

It holds only the empty tables. Do not import it yourself; the setup page does that.

On web hosting, also make an empty database and a database user in the hosting panel, and give the user all rights to the database. On XAMPP, only start Apache and MySQL; the setup page makes the database.

### 5. Fill in the setup page

Open the website. The setup page (`install.php`) opens by itself. It checks the server and asks for the database, the school, the classes and groups, and the admin login. Do this directly after copying the files, because until then anyone who knows the address can fill it in.

- It refuses a database that already has tables, and it never deletes existing data.
- When something goes wrong, the tables it made are removed again and you can retry.
- At the end it writes `includes/config.local.php`. From then on the setup page is closed.

After the first login, the dashboard shows the next steps. To move an existing school to another server, copy its files, import its database backup, and write `config.local.php` by hand from `includes/config.sample.php`.

### 6. Check writable locations

The setup page checks the upload folders and makes them when they are missing. The web-server account needs write access to:

```text
uploads/student/photos/
uploads/teacher/photos/
uploads/school/
```

Maintenance settings also write to `includes/maintenance-status.php`. Grant access to the required locations according to the hosting environment.

### 7. Forgotten administrator password

Generate a new hash with PHP's `password_hash()` and update only the intended administrator's `system_users.password_hash` through a trusted database tool.

## Configuration

| Setting | Location | Notes |
| --- | --- | --- |
| Database and login secret | `includes/config.local.php` | Private values for this server. Anything left out uses the default from `includes/db.php`. |
| School name, short name, address, and logo | Admin → Settings | Stored in `app_settings`. The menu shows the short name, or the first letters of the school name. |
| Classes and groups | Admin → Classes & Groups | Stored in `classes` and `groups`. |
| Time zone | `includes/config.local.php` | `define('EMS_TIMEZONE', 'Asia/Dhaka');` is the default. |
| Maintenance mode | Admin → Settings | Stored in `includes/maintenance-status.php`; can be switched off by hand with `active => false`. |
| Session cookies | Automatic | Marked secure when the site is opened with HTTPS. |
| Clean URLs and blocked files | `.htaccess` | Needs `mod_rewrite` and `AllowOverride`. The error page address assumes the site is at the web root. |

## Project structure

```text
.
├── index.php                 # Login for all roles
├── install.php               # Setup page of a new school, closed afterwards
├── logout.php, maintenance.php, error.php
├── .htaccess                 # Clean URLs and blocked files
├── admin/                    # teacher/ and student/ are built the same way
│   ├── students.php          # A page, opened as /admin/students
│   ├── ajax/students.php     # JSON answers for that page
│   ├── pdf/                  # PDF downloads
│   ├── includes/             # Sidebar and footer
│   └── assets/
│       ├── css/admin.css     # Shared styles
│       ├── css/pages/        # One file per page
│       ├── js/admin.js       # Shared scripts
│       └── js/pages/         # One file per page
├── teacher/
├── student/
├── includes/                 # Shared PHP: database, sessions, exam rules, seat planner
│   └── pdf/                  # The PDF template and exam documents
├── assets/                   # Images, fonts, and scripts used by every portal
├── ajax/theme.php            # Saves the light or dark theme
├── docs/screenshots/
├── extensions/               # Manifest; libraries installed separately
├── database/                 # Not on GitHub: add schema.sql here
└── uploads/                  # Photos and school logo, made by the setup page
```

## Architecture and database

```mermaid
flowchart LR
    Browser[Browser] --> Login[Shared login]
    Login --> Guard[Role-specific session guards]
    Guard --> Admin[Administrator portal]
    Guard --> Teacher[Teacher portal]
    Guard --> Student[Student portal]
    Admin --> Handlers[PHP pages and AJAX handlers]
    Teacher --> Handlers
    Student --> Handlers
    Handlers --> Shared[Shared helpers and PDO]
    Shared --> DB[(MySQL / MariaDB)]
    Handlers --> Files[Photo and logo uploads]
    Handlers --> PDF[TCPDF exports]
```

| Domain | Main tables |
| --- | --- |
| Accounts and profiles | `system_users`, `students`, `teachers` |
| Academic organization | `sessions`, `classes`, `groups`, `subjects`, `enrollments` |
| Teaching and attendance | `class_routine`, `attendance` |
| Exams and performance | `exams`, `exam_subjects`, `student_marks`, `exam_results_summary` |
| Shared room seat planning | `exam_rooms_global`, `exam_room_usage`, `seat_allocations_v2`, `seat_exclusions` |
| Earlier seat-plan structures | `exam_rooms`, `seat_allocations` |
| Fees | `payment_dues`, `payment_records` |
| Configuration and history | `app_settings`, `login_logs`, `activity_logs` |

`sys_uid` connects accounts with student or teacher profiles. Enrollments associate students with a session, class, and optional group and subject choices. Exam subjects connect schedules and mark configuration to an exam. Seat-plan room usage connects reusable rooms to exams, while allocations identify the student enrollment, exam subject, and seat.

The implementation includes password hashing/verification, prepared queries, CSRF helpers, role guards, output-escaping helpers, session ID renewal, and login/activity logging. Login attempts are limited by a signed browser cookie and by a check of recent failed logins for the account. Device detection uses the Composer package when available, and public-IP geolocation uses an external service. These describe implemented mechanisms, not an independent security audit.

### Workflow limits

- **Marks:** Teachers enter marks only while an exam is in draft. Administrators can correct marks at any time; the affected results and ranks are calculated again.
- **GPA:** The average of the compulsory subjects plus the 4th-subject bonus (points above 2), 5.00 at most. A failed subject counts 0 and fails the result; a failed 4th subject only gives no bonus. No board-compliance claim is made here.
- **Results already published:** Stored values stay unchanged until marks are edited or the exam is published again.
- **Admit cards:** Students can download them only for their own exams, without unpaid fees, and when they are not excluded from the exam.
- **Seat planning:** Rooms are shared across exams; allocation checks consider schedule overlap and capacity. 
- **Maintenance:** Active maintenance returns HTTP 503 to other visitors while an already signed-in administrator session bypasses it. Keep access to the maintenance state file for recovery if no administrator session remains.

## Page and endpoint reference

| Area | Main pages |
| --- | --- |
| Public | `index.php`, `logout.php`, `maintenance.php`, and `install.php` before the setup |
| Admin: people | `/admin/admission`, `/admin/students`, `/admin/teachers` |
| Admin: academics | `/admin/sessions`, `/admin/classes`, `/admin/subjects`, `/admin/assign-teacher`, `/admin/routine` |
| Admin: exams | `/admin/exams`, `/admin/marks`, `/admin/results`, `/admin/seat-plan` |
| Admin: operations | `/admin/attendance`, `/admin/payments`, `/admin/promote` |
| Admin: system | `/admin/settings`, `/admin/reset-password`, `/admin/login-logs`, `/admin/activity-log` |
| Teacher | `/teacher/dashboard`, `/teacher/today`, `/teacher/routine`, `/teacher/students`, `/teacher/attendance`, `/teacher/marks`, `/teacher/profile` |
| Student | `/student/dashboard`, `/student/profile`, `/student/routine`, `/student/attendance`, `/student/results`, `/student/seat-plan`, `/student/admit-card`, `/student/payments` |

Each page asks its own handler in the `ajax/` folder, for example `/admin/ajax/students`. These are internal endpoints, not a public API. Requests use POST with an `action` and `csrf_token`; JSON answers carry `ok`, data or a message, and `csrf`.

## PDF and printing

| Output | File |
| --- | --- |
| Admit cards and marksheets for a class | `admin/pdf/exam-documents.php` |
| Result list for the class and notice board: rank, roll, ID, name, total marks, GPA (one group, or all groups together) | `admin/pdf/results.php` |
| Seat plan: notice, door, and attendance sheets | `admin/pdf/seat-plan.php` |
| Student lists and profiles | `admin/pdf/students.php`, `admin/pdf/student-profile.php` |
| Payment receipts | `admin/pdf/payment-receipt.php` |
| A student's own admit card and marksheet | `student/pdf/admit-card.php`, `student/pdf/marksheet.php` |

All documents use the same template, `includes/pdf/school-pdf.php`. The school header appears on the first page of each document.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Database connection unavailable | Database service, PDO MySQL, and the values in `includes/config.local.php`. |
| The setup page has red points | Each red point says what to do. For a missing `database/schema.sql`, contact [habibur@eidhl.com](mailto:habibur@eidhl.com). |
| The setup page says the database is not empty | Use a new, empty database. |
| Login fails | Check the chosen role, the username, and that the account is active. |
| Login is blocked after wrong passwords | Wait 15 minutes, or reset the password from the administrator portal. |
| Pages open without styles | Check that the whole project folder was copied and that Apache reads `.htaccess`. |
| Pages return 404 or Apache returns errors | Check `mod_rewrite`, `AllowOverride`, and that the hidden file `.htaccess` was copied. |
| Photo/logo upload fails | Check directory permissions, PHP upload limits, and supported image type/size limits in the handler. |
| Maintenance changes cannot be saved | Check write access to `includes/maintenance-status.php`. |
| PDF export fails or text is missing | Verify `extensions/TCPDF/tcpdf.php`, write permission for `extensions/TCPDF/fonts/` (Bangla font), image paths, and the PHP error log. Bangla letters are shown but not joined correctly in PDF files, so use English for the school name and address. |
| A list is unexpectedly empty | Check the chosen session, class/group filters, assignments, enrollment status, and database errors in the server log. |

## Development and verification

Follow the existing page/handler pattern: load the appropriate role guard, validate inputs and ownership, verify CSRF for mutations, use parameterized queries, and log meaningful changes. Use transactions for operations that must update multiple records together. Keep shared portal UI in its role-specific includes and assets.

No application-level automated test suite or CI workflow is included in this workspace. The following are useful manual checks after setup or a change:

- Sign in and out as each role; confirm protected pages reject the wrong role.
- Create a fictional student and teacher, then check assignments and enrollment filters.
- Save a routine slot and attendance record and verify the relevant portal views.
- Create a sample exam, allocate seats, enter marks, publish results, and inspect student access.
- Record a due and payment and compare the administrator and student ledgers.
- Download the PDFs, including an admit card and a marksheet.
- Check the interfaces at desktop and mobile widths.

For a changed PHP file, run a syntax check, for example:

```sh
php -l admin/seat-plan.php
```

## Security considerations

- Keep `includes/config.local.php` private. Never publish it.
- Use HTTPS on the live site.
- Review proxy configuration: `get_client_ip()` accepts forwarded headers without checking a trusted proxy list. Logged IP values are not necessarily authoritative.
- Role guards attempt to recheck active accounts, but their query exception handlers retain cached session state. The notification actions do not check the CSRF token. Review these behaviors before deployment.
- Public-IP geolocation sends the IP to `ip-api.com` over HTTP. Logs store identity and connection information. Review the deployment's privacy and retention needs.
- Disabling directory indexes and adding `noindex` headers does not block direct downloads. Configure server access restrictions for internal files and keep database exports/backups outside the served directory.
- Review upload permissions and prevent execution of uploaded content on the host. Only distribute approved placeholder images; personal records and photos belong outside the public repository.

## Contributing

Contact the maintainer about proposed changes and license/permission questions before distributing modified versions. Describe the affected portal, workflow, expected behavior, and reproduction steps using fictional data. Include manual verification results and sanitized screenshots for interface changes. Never attach database exports, real student records, credentials, or excluded libraries to public issues or contributions.

## Project details

| Detail | Value |
| --- | --- |
| Project | School EMS — Education Management System |
| First school | Khajura Kathaltala High School |
| Author / maintainer | Habibur Rahman |
| Repository URL | https://github.com/habib-rmhn/school-management-system |
| Live demo | [KKHS EMS](https://ems.eidhl.com) |
| Contact | [habibur@eidhl.com](mailto:habibur@eidhl.com) |
| Database file | Available by contacting [habibur@eidhl.com](mailto:habibur@eidhl.com); not included on GitHub |
| Release notes | [GitHub Releases](../../releases) |
| Application license | Unspecified for now |

## License and copyright

The application distribution license is **currently unspecified**. No application `LICENSE` file has been assigned by this documentation update, and this README does not grant a particular open-source license. Contact [Habibur Rahman](mailto:habibur@eidhl.com) about intended use and distribution terms.

Third-party libraries, fonts, icons, and other assets retain their respective copyright notices and licenses. Obtain the excluded libraries from their official sources linked above and follow their terms. Review permission to publish school branding and any remaining bundled assets; the maintainer identity does not establish ownership of every third-party asset.
