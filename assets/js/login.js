// ── Role Tab Switching ────────────────────────────────────────────────────────
const tabs = document.querySelectorAll('.role-tab');
const roleInput = document.getElementById('roleInput');
const idLabel   = document.getElementById('idLabel');
const idInput   = document.getElementById('identifier');
const idHint    = document.getElementById('idHint').querySelector('span');
const idIcon    = document.getElementById('idIcon');

const roleConfig = {
    student: {
        label:       'Student ID',
        placeholder: 'Enter your Student ID',
        hint:        'Students: use your 7-digit Student ID',
        icon:        'fa-id-card',
        autocomplete:'username',
    },
    teacher: {
        label:       'Username',
        placeholder: 'Enter your username',
        hint:        'Teachers: use the username provided by admin',
        icon:        'fa-user',
        autocomplete:'username',
    },
    admin: {
        label:       'Username',
        placeholder: 'Enter admin username',
        hint:        'Administrators: use your admin credentials',
        icon:        'fa-user-shield',
        autocomplete:'username',
    },
};

tabs.forEach(tab => {
    tab.addEventListener('click', () => {
        tabs.forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected','false'); });
        tab.classList.add('active');
        tab.setAttribute('aria-selected','true');

        const role = tab.dataset.role;
        localStorage.setItem('ems_login_role', role);
        roleInput.value = role;
        const cfg = roleConfig[role];
        idLabel.textContent       = cfg.label;
        idInput.placeholder       = cfg.placeholder;
        idHint.textContent        = cfg.hint;
        idInput.setAttribute('autocomplete', cfg.autocomplete);
        idIcon.className          = 'fas ' + cfg.icon + ' input-icon';
        idInput.value             = '';
        //idInput.focus();
    });
});

// Pre-select role if POST failed
// Pre-select role: POST failure takes priority, then localStorage, then default 'student'
(function() {
    const postRole  = window.EMS_LOGIN_ROLE;
    const savedRole = postRole || localStorage.getItem('ems_login_role') || 'student';
    const tab = document.querySelector('[data-role="' + savedRole + '"]');
    if (tab && savedRole !== 'student') tab.click();
})();

// ── Password Toggle ───────────────────────────────────────────────────────────
const pwdInput  = document.getElementById('password');
const pwdToggle = document.getElementById('pwdToggle');
const pwdIcon   = document.getElementById('pwdIcon');

pwdToggle.addEventListener('click', () => {
    const isText = pwdInput.type === 'text';
    pwdInput.type     = isText ? 'password' : 'text';
    pwdIcon.className = isText ? 'fas fa-eye' : 'fas fa-eye-slash';
    pwdToggle.setAttribute('aria-label', isText ? 'Show password' : 'Hide password');
});

// ── AJAX Form Submit (no page reload = no resubmit dialog) ────────────────────
const loginForm = document.getElementById('loginForm');
const loginBtn  = document.getElementById('loginBtn');
const alertBox  = document.getElementById('alertBox');

function showAlert(type, message) {
    alertBox.className = 'alert alert-' + type;
    alertBox.innerHTML = (type === 'danger'
        ? '<i class="fas fa-circle-exclamation"></i>'
        : '<i class="fas fa-circle-check"></i>')
        + ' <span>' + message + '</span>';
    alertBox.style.display = 'flex';
}

function hideAlert() {
    alertBox.style.display = 'none';
}

loginForm.addEventListener('submit', async function(e) {
    e.preventDefault(); // ← always stop normal POST

    const id  = document.getElementById('identifier').value.trim();
    const pwd = document.getElementById('password').value;
    if (!id || !pwd) {
        showAlert('danger', 'Enter your user ID and password.');
        return;
    }

    hideAlert();
    loginBtn.classList.add('loading');
    loginBtn.disabled = true;

    try {
        const formData = new FormData(loginForm);
        const res = await fetch(loginForm.action || '/', {
            method: 'POST',
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
            body: formData,
        });

        const data = await res.json();

        if (data.csrf_token) {
            const csrfField = loginForm.querySelector('input[name="csrf_token"]');
            if (csrfField) csrfField.value = data.csrf_token;
        }

        if (data.ok && data.redirect) {
            window.location.href = data.redirect;
            return;
        }

        // Show error — nothing gets disabled, user can still type and switch tabs
        showAlert('danger', data.message || 'Login failed. Try again.');
        document.getElementById('password').value = '';
        document.getElementById('password').focus();
    } catch (err) {
        showAlert('danger', 'Network error. Please try again.');
    } finally {
        loginBtn.classList.remove('loading');
        loginBtn.disabled = false;
    }
});
