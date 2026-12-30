/**
 * EMS Universal Time Picker
 * ─────────────────────────────────────────────────────────────────
 * Converts every <input type="time"> in the admin panel into a
 * custom-styled picker that matches datepicker.js/css exactly.
 * Fully automatic:
 *
 *   - Runs on DOMContentLoaded for inputs already in the page.
 *   - Watches the DOM (MutationObserver) so inputs injected later
 *     (modals, AJAX-rendered forms, etc.) are picked up too, and
 *     cleans up if that markup is later removed.
 *   - The real <input type="time"> stays in the form (screen-reader-
 *     only styled, not display:none) so `required`, `name`, and
 *     native form submission all keep working untouched.
 *   - Programmatic `input.value = '09:30'` (e.g. from an AJAX
 *     "edit" handler pre-filling a form) is intercepted and the
 *     visible picker display is kept in sync automatically — no
 *     page-specific glue code needed.
 *   - `min` / `max` attributes on the native input are respected;
 *     out-of-range hours/minutes are shown disabled.
 *   - The visible field is directly typeable as hh:mm AM/PM (auto
 *     formatted as you type), as well as pickable from the popup.
 *   - The popup is appended to <body> and positioned with
 *     position:fixed, so it is never clipped by an ancestor card,
 *     modal, or scroll container with overflow:hidden.
 *
 * No manual wiring required on a page — just make sure this file
 * and timepicker.css are loaded (already included globally via
 * admin-sidebar.php / admin-footer.php).
 *
 * Manual re-scan is still exposed for edge cases:
 *   window.initTimePickers()               // whole document
 *   window.initTimePickers(someContainer)  // just a subtree
 * ─────────────────────────────────────────────────────────────────
 */
(function () {
  'use strict';

  const MINUTE_STEP = 5; // minute column granularity (typing still allows any 0-59)

  const ICON_SVG = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
         stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9"/>
      <polyline points="12 7 12 12 15.5 14"/>
    </svg>`;

  function pad2(n) { return String(n).padStart(2, '0'); }

  // 'HH:MM' (24hr) — what the native <input type="time"> stores
  function formatISOTime(h24, m) {
    return pad2(h24) + ':' + pad2(m);
  }

  // Parses 'HH:MM' or 'HH:MM:SS' (24hr) as stored by the native input
  function parseNative(str) {
    const m = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(str || '');
    if (!m) return null;
    const h24 = parseInt(m[1], 10), min = parseInt(m[2], 10);
    if (h24 > 23 || min > 59) return null;
    return to12(h24, min);
  }

  // Converts 24hr {h24,m} -> {h12,m,meridiem,h24}
  function to12(h24, m) {
    const meridiem = h24 >= 12 ? 'PM' : 'AM';
    let h12 = h24 % 12;
    if (h12 === 0) h12 = 12;
    return { h12: h12, m: m, meridiem: meridiem, h24: h24 };
  }

  // Converts {h12,m,meridiem} -> 24hr hour
  function to24Hour(h12, meridiem) {
    let h = h12 % 12;
    if (meridiem === 'PM') h += 12;
    return h;
  }

  // hh:mm AM/PM — what the visible field shows and accepts while typing
  function formatDisplay(t) {
    return pad2(t.h12) + ':' + pad2(t.m) + ' ' + t.meridiem;
  }

  // Parses a complete 'hh:mm AM/PM' string, rejecting invalid times
  function parseDisplay(str) {
    const m = /^(\d{2}):(\d{2}) (AM|PM)$/.exec(str);
    if (!m) return null;
    const h12 = parseInt(m[1], 10), min = parseInt(m[2], 10), meridiem = m[3];
    if (h12 < 1 || h12 > 12 || min < 0 || min > 59) return null;
    return { h12: h12, m: min, meridiem: meridiem, h24: to24Hour(h12 === 12 ? 0 : h12, meridiem) };
  }

  // Digit + A/P mask -> hh:mm AM/PM, inserting the colon and meridiem
  // as the user types (matches maskDateInput's incremental feel)
  function maskTimeInput(raw) {
    const upper = raw.toUpperCase();
    const hasP = /P/.test(upper);
    const hasA = !hasP && /A/.test(upper);
    const digits = upper.replace(/[^0-9]/g, '').slice(0, 4);
    let out = digits.slice(0, 2);
    if (digits.length > 2) out += ':' + digits.slice(2, 4);
    if (hasA || hasP) out += (out.length ? ' ' : '') + (hasP ? 'PM' : 'AM');
    return out;
  }

  function sameTime(a, b) {
    return !!a && !!b && a.h24 === b.h24 && a.m === b.m;
  }

  function totalMinutes(t) { return t.h24 * 60 + t.m; }

  function TimePicker(nativeInput) {
    const now = new Date();
    let selectedTime = null;         // committed {h12,m,meridiem,h24} or null
    let pending = to12(now.getHours(), 0); // in-popup working selection
    let lastValidDisplay = '';

    function getMin() { return parseNative(nativeInput.getAttribute('min')); }
    function getMax() { return parseNative(nativeInput.getAttribute('max')); }
    function isDisabledTime(t) {
      const min = getMin(), max = getMax();
      if (min && totalMinutes(t) < totalMinutes(min)) return true;
      if (max && totalMinutes(t) > totalMinutes(max)) return true;
      return false;
    }

    const isFieldDisabled = () => nativeInput.disabled;

    /* ── Build wrapper ─────────────────────────────── */
    const wrap = document.createElement('div');
    wrap.className = 'tp-input-wrap';
    nativeInput.parentNode.insertBefore(wrap, nativeInput);
    nativeInput.classList.add('tp-native-input');
    nativeInput.setAttribute('tabindex', '-1');
    nativeInput.setAttribute('aria-hidden', 'true');
    wrap.appendChild(nativeInput);

    const fakeInput = document.createElement('input');
    fakeInput.type = 'text';
    fakeInput.className = 'tp-input';
    fakeInput.placeholder = 'HH:MM AM/PM';
    fakeInput.autocomplete = 'off';
    fakeInput.setAttribute('maxlength', '8');
    if (isFieldDisabled()) { fakeInput.classList.add('tp-disabled'); fakeInput.disabled = true; }
    wrap.insertBefore(fakeInput, nativeInput);

    const iconSpan = document.createElement('span');
    iconSpan.className = 'tp-icon';
    iconSpan.innerHTML = ICON_SVG;
    wrap.insertBefore(iconSpan, nativeInput);

    // Popup is a body-level layer (position:fixed), not nested inside
    // wrap — this is what keeps it from ever being clipped by an
    // ancestor card/modal with overflow:hidden.
    const popup = document.createElement('div');
    popup.className = 'tp-popup';
    document.body.appendChild(popup);
    wrap.__tpPopup = popup; // referenced by the cleanup observer below

    /* ── Sync display FROM the native input's current value ── */
    function syncFromNative() {
      const raw = rawGet.call(nativeInput);
      const t = parseNative(raw);
      selectedTime = t;
      if (t) {
        pending = t;
        lastValidDisplay = formatDisplay(t);
        fakeInput.value = lastValidDisplay;
      } else {
        lastValidDisplay = '';
        fakeInput.value = '';
      }
      fakeInput.classList.remove('tp-invalid');
      if (popup.classList.contains('tp-open')) render();
    }

    /* ── Intercept programmatic `.value =` sets so any existing
       AJAX "populate the edit form" code stays in sync automatically ── */
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const rawGet = desc.get;
    const rawSet = desc.set;
    try {
      Object.defineProperty(nativeInput, 'value', {
        configurable: true,
        get() { return rawGet.call(nativeInput); },
        set(v) { rawSet.call(nativeInput, v); syncFromNative(); }
      });
    } catch (e) { /* older browser fallback: no live sync on programmatic set */ }

    // Initial sync (handles server-rendered value="...")
    syncFromNative();

    // Resync after a native form reset
    const ownerForm = nativeInput.form;
    if (ownerForm) {
      ownerForm.addEventListener('reset', function () {
        setTimeout(syncFromNative, 0);
      });
    }

    function fireNativeEvents() {
      nativeInput.dispatchEvent(new Event('input',  { bubbles: true }));
      nativeInput.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Commits a concrete time: updates native value + display.
    // Does not close the popup — callers decide that.
    function selectTime(t) {
      selectedTime = t;
      pending = t;
      lastValidDisplay = formatDisplay(t);
      fakeInput.value = lastValidDisplay;
      fakeInput.classList.remove('tp-invalid');
      rawSet.call(nativeInput, formatISOTime(t.h24, t.m));
      fireNativeEvents();
    }

    function clearTime() {
      selectedTime = null;
      pending = to12(now.getHours(), 0);
      lastValidDisplay = '';
      fakeInput.value = '';
      fakeInput.classList.remove('tp-invalid');
      rawSet.call(nativeInput, '');
      fireNativeEvents();
    }

    /* ── Render ─────────────────────────────────────── */
    function render() {
      const active = selectedTime || pending;

      let hoursHtml = '';
      for (let h = 1; h <= 12; h++) {
        const isActive = h === active.h12;
        const candidate = { h12: h, m: active.m, meridiem: active.meridiem, h24: to24Hour(h === 12 ? 0 : h, active.meridiem) };
        const disabled = isDisabledTime(candidate);
        hoursHtml += `<div class="tp-cell${isActive ? ' tp-cell-active' : ''}${disabled ? ' tp-disabled' : ''}" data-act="${disabled ? 'noop' : 'pickHour'}" data-h="${h}">${pad2(h)}</div>`;
      }

      let minsHtml = '';
      for (let m = 0; m < 60; m += MINUTE_STEP) {
        const isActive = m === active.m;
        const candidate = { h12: active.h12, m: m, meridiem: active.meridiem, h24: to24Hour(active.h12 === 12 ? 0 : active.h12, active.meridiem) };
        const disabled = isDisabledTime(candidate);
        minsHtml += `<div class="tp-cell${isActive ? ' tp-cell-active' : ''}${disabled ? ' tp-disabled' : ''}" data-act="${disabled ? 'noop' : 'pickMin'}" data-m="${m}">${pad2(m)}</div>`;
      }

      const meridiems = ['AM', 'PM'];
      let merHtml = '';
      meridiems.forEach(function (mer) {
        const isActive = mer === active.meridiem;
        const candidate = { h12: active.h12, m: active.m, meridiem: mer, h24: to24Hour(active.h12 === 12 ? 0 : active.h12, mer) };
        const disabled = isDisabledTime(candidate);
        merHtml += `<div class="tp-cell${isActive ? ' tp-cell-active' : ''}${disabled ? ' tp-disabled' : ''}" data-act="${disabled ? 'noop' : 'pickMeridiem'}" data-mer="${mer}">${mer}</div>`;
      });

      const nowDisabled = isDisabledTime(to12(now.getHours(), now.getMinutes()));

      popup.innerHTML = `
        <div class="tp-columns">
          <div class="tp-col tp-col-hour" data-col="hour">${hoursHtml}</div>
          <div class="tp-col tp-col-min" data-col="min">${minsHtml}</div>
          <div class="tp-col tp-col-meridiem" data-col="meridiem">${merHtml}</div>
        </div>
        <div class="tp-footer">
          <button type="button" class="tp-now-btn" data-act="now" ${nowDisabled ? 'disabled' : ''}>Now</button>
          <button type="button" class="tp-clear-btn" data-act="clear">Clear</button>
          <button type="button" class="tp-done-btn" data-act="done">Done</button>
        </div>`;

      scrollActiveIntoView();
    }

    // Keeps the active hour/minute cell visible when the popup opens
    // or a column's active cell changes, without jumpy full-page scroll.
    function scrollActiveIntoView() {
      popup.querySelectorAll('.tp-col').forEach(function (col) {
        const activeCell = col.querySelector('.tp-cell-active');
        if (activeCell) {
          const target = activeCell.offsetTop - (col.clientHeight / 2) + (activeCell.offsetHeight / 2);
          col.scrollTop = Math.max(0, target);
        }
      });
    }

    /* ── Positioning (popup lives in <body>, so it must track the
       field's on-screen position manually) ─────────────────────── */
    function reposition() {
      const rect = fakeInput.getBoundingClientRect();
      const pw = popup.offsetWidth  || 220;
      const ph = popup.offsetHeight || 230;

      let left = rect.left;
      if (left + pw > window.innerWidth - 8)  left = rect.right - pw;
      if (left < 8) left = 8;

      let top = rect.bottom + 6;
      if (top + ph > window.innerHeight - 8 && rect.top - ph - 6 > 0) {
        top = rect.top - ph - 6; // flip above the field if no room below
      }

      popup.style.left = left + 'px';
      popup.style.top  = top  + 'px';
    }

    const onScrollOrResize = () => reposition();

    /* ── Open / Close ──────────────────────────────── */
    function closeAllOthers() {
      document.querySelectorAll('.tp-popup.tp-open').forEach(function (p) {
        if (p !== popup) p.classList.remove('tp-open');
      });
      document.querySelectorAll('.tp-input.tp-active').forEach(function (i) {
        if (i !== fakeInput) i.classList.remove('tp-active');
      });
      // Also close any open date picker popup so only one popup shows at a time
      document.querySelectorAll('.dp-popup.dp-open').forEach(function (p) {
        p.classList.remove('dp-open');
      });
      document.querySelectorAll('.dp-input.dp-active').forEach(function (i) {
        i.classList.remove('dp-active');
      });
    }

    function open() {
      if (isFieldDisabled()) return;
      if (popup.classList.contains('tp-open')) return;
      closeAllOthers();
      pending = selectedTime || pending;
      popup.classList.add('tp-open');
      fakeInput.classList.add('tp-active');
      render();
      reposition();
      // capture:true catches scroll on any scrollable ancestor, not just window
      window.addEventListener('scroll', onScrollOrResize, true);
      window.addEventListener('resize', onScrollOrResize);
    }

    function close() {
      popup.classList.remove('tp-open');
      fakeInput.classList.remove('tp-active');
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    }

    // Validates whatever is currently typed and either commits it or
    // reverts to the last valid value. Used on blur / Enter / Escape.
    function finalizeTyped(revertOnly) {
      const val = fakeInput.value.trim();

      if (revertOnly) {
        fakeInput.value = lastValidDisplay;
        fakeInput.classList.remove('tp-invalid');
        return;
      }
      if (val === '') {
        if (selectedTime !== null) clearTime();
        return;
      }
      if (val.length === 8) {
        const t = parseDisplay(val);
        if (t && !isDisabledTime(t)) { selectTime(t); return; }
      }
      // Incomplete or invalid — revert to the last good value
      fakeInput.value = lastValidDisplay;
      fakeInput.classList.remove('tp-invalid');
    }

    /* ── Events ────────────────────────────────────── */
    // Clicking anywhere on the field opens the picker (the icon sits
    // on top with pointer-events:none, so this fires for the whole box).
    fakeInput.addEventListener('click', function (e) {
      e.stopPropagation();
      open();
    });

    fakeInput.addEventListener('focus', function () {
      open();
      setTimeout(() => fakeInput.select(), 0);
    });

    fakeInput.addEventListener('input', function () {
      const masked = maskTimeInput(fakeInput.value);
      fakeInput.value = masked;
      fakeInput.classList.remove('tp-invalid');

      if (masked.length === 8) {
        const t = parseDisplay(masked);
        if (t && !isDisabledTime(t)) {
          selectTime(t);
        } else {
          fakeInput.classList.add('tp-invalid');
        }
      }
      if (popup.classList.contains('tp-open')) render();
    });

    fakeInput.addEventListener('keydown', function (e) {
      if (isFieldDisabled()) return;
      if (e.key === 'Enter') {
        e.preventDefault(); // stop the surrounding <form> from submitting
        finalizeTyped(false);
        close();
      } else if (e.key === 'Escape') {
        finalizeTyped(true);
        close();
      }
    });

    fakeInput.addEventListener('blur', function () {
      // Let a click on the popup register first (mousedown fires before blur)
      setTimeout(function () {
        if (!popup.contains(document.activeElement)) {
          finalizeTyped(false);
          close();
        }
      }, 0);
    });

    popup.addEventListener('mousedown', function (e) {
      // Prevent the field from blurring when interacting with the popup
      e.preventDefault();
    });

    popup.addEventListener('click', function (e) {
      e.stopPropagation();
      const t = e.target.closest('[data-act]');
      if (!t || t.dataset.act === 'noop') return;
      const act = t.dataset.act;

      if (act === 'pickHour') {
        const h12 = parseInt(t.dataset.h, 10);
        const candidate = { h12: h12, m: pending.m, meridiem: pending.meridiem, h24: to24Hour(h12 === 12 ? 0 : h12, pending.meridiem) };
        pending = candidate;
        selectTime(candidate);
        render();
      } else if (act === 'pickMin') {
        const m = parseInt(t.dataset.m, 10);
        const candidate = { h12: pending.h12, m: m, meridiem: pending.meridiem, h24: to24Hour(pending.h12 === 12 ? 0 : pending.h12, pending.meridiem) };
        pending = candidate;
        selectTime(candidate);
        render();
      } else if (act === 'pickMeridiem') {
        const mer = t.dataset.mer;
        const candidate = { h12: pending.h12, m: pending.m, meridiem: mer, h24: to24Hour(pending.h12 === 12 ? 0 : pending.h12, mer) };
        pending = candidate;
        selectTime(candidate);
        render();
      } else if (act === 'now') {
        const t = to12(now.getHours(), now.getMinutes());
        selectTime(t);
        close();
        fakeInput.blur();
      } else if (act === 'clear') {
        clearTime();
        render();
      } else if (act === 'done') {
        close();
        fakeInput.blur();
      }
    });
  }

  /* ── Global outside-click closes all pickers ──────── */
  document.addEventListener('click', function () {
    document.querySelectorAll('.tp-popup.tp-open').forEach(function (p) {
      p.classList.remove('tp-open');
    });
    document.querySelectorAll('.tp-input.tp-active').forEach(function (i) {
      i.classList.remove('tp-active');
    });
  });

  /* ── Init / scan ───────────────────────────────────── */
  function scan(root) {
    const scope = root || document;
    const inputs = scope.matches && scope.matches('input[type="time"]')
      ? [scope]
      : Array.from(scope.querySelectorAll('input[type="time"]'));
    inputs.forEach(function (el) {
      if (el.dataset.tpInit) return;
      el.dataset.tpInit = '1';
      new TimePicker(el);
    });
  }

  window.initTimePickers = function (root) {
    scan(root);
  };

  // Legacy helper kept for compatibility — no longer required since
  // programmatic `.value =` sets sync automatically, but harmless if
  // older page code still calls it.
  window.tpSetValue = function (idOrEl, timeStr) {
    const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
    if (el) el.value = timeStr || '';
  };

  function ready(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
    } else {
      fn();
    }
  }

  ready(function () {
    scan(document);

    // Auto-detect time inputs injected later (modals, AJAX-rendered
    // forms, etc.) and clean up popups whose field markup was removed
    // (e.g. a modal rebuilt from scratch on next open), so no page
    // ever needs to remember to call initTimePickers() manually.
    const observer = new MutationObserver(function (mutations) {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches && node.matches('input[type="time"]')) {
            scan(node);
          } else if (node.querySelectorAll) {
            if (node.querySelectorAll('input[type="time"]').length) scan(node);
          }
        }
        for (const node of m.removedNodes) {
          if (node.nodeType !== 1) continue;
          const wraps = node.matches && node.matches('.tp-input-wrap')
            ? [node]
            : (node.querySelectorAll ? Array.from(node.querySelectorAll('.tp-input-wrap')) : []);
          wraps.forEach(function (w) {
            if (w.__tpPopup) w.__tpPopup.remove();
          });
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

})();
