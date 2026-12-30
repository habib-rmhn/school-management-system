<?php
/**
 * EMS Admin — Footer Include
 * Closes .main-inner, .ems-main, .ems-shell opened by admin-sidebar.php
 */
?>
</div><!-- /.main-inner -->
</main><!-- /.ems-main -->
</div><!-- /.ems-shell -->

<?php ems_page_script('admin', $pageData ?? null); ?>

<!-- Universal Admin JS -->
<script src="<?= asset('admin/assets/js/admin.js') ?>"></script>
<script src="<?= asset('assets/js/datepicker.js') ?>"></script>
<script src="<?= asset('assets/js/timepicker.js') ?>"></script>


</body>
</html>