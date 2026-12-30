<?php
/**
 * Copy this file to config.local.php and fill in the server's real values.
 * Anything you leave out keeps its default from db.php.
 */
define('DB_HOST', 'localhost');
define('DB_NAME', 'ems');
define('DB_USER', 'ems_user');
define('DB_PASS', 'change-me');

// Signs the login-limit cookie. Use a long random string of your own.
define('RL_SECRET', 'change-me-to-a-long-random-string');
