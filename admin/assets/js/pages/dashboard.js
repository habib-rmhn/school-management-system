/* EMS admin - dashboard page */
(function () {
  'use strict';

  var STORAGE_KEY      = 'ems_att_chart_period';
  var AJAX_URL          = EMS.base + '/admin/ajax/attendance-summary';
  var ALLOWED_PERIODS   = [7, 30, 90];

  var wrap    = document.getElementById('attChartWrap');
  var canvas  = document.getElementById('attSummaryChart');
  var loading = document.getElementById('attChartLoading');
  var emptyEl = document.getElementById('attChartEmpty');
  var emptyP  = emptyEl ? emptyEl.querySelector('p') : null;
  var emptyIcon = emptyEl ? emptyEl.querySelector('i') : null;
  var group   = document.getElementById('attChartPeriod');

  if (!wrap || !canvas || !loading || !emptyEl || !group) {
    console.error('[Attendance Chart] Required DOM elements missing — markup did not render as expected.');
    return;
  }

  // ── Surface a real error instead of spinning forever ─────────────
  function showState(kind, message) {
    // kind: 'loading' | 'empty' | 'error'
    loading.style.display = kind === 'loading' ? 'flex' : 'none';
    canvas.style.display  = 'none';
    emptyEl.style.display = (kind === 'empty' || kind === 'error') ? 'flex' : 'none';
    if (emptyP) emptyP.textContent = message || 'No attendance has been taken this period for the current session.';
    if (emptyIcon) {
      emptyIcon.className = kind === 'error' ? 'fas fa-triangle-exclamation' : 'fas fa-chart-simple';
    }
    if (kind === 'error') console.error('[Attendance Chart] ' + message);
  }

  // ── Load Chart.js: local copy first (works fully offline), then a
  //    few different CDN hosts in case only one domain is blocked ───
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload  = function () { resolve(src); };
      s.onerror = function () { reject(new Error('failed: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function ensureChartLib() {
    if (typeof Chart !== 'undefined') return Promise.resolve('already loaded');

    // Drop chart.umd.min.js into admin/assets/js/ to load fully
    // offline — that path is tried first and, if present, none of the
    // CDN fallbacks below are ever contacted.
    var sources = [
      EMS.base + '/admin/assets/js/chart.umd.min.js',
      'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.4/chart.umd.min.js',
      'https://unpkg.com/chart.js@4.4.4/dist/chart.umd.min.js'
    ];

    var i = 0;
    function tryNext() {
      if (i >= sources.length) {
        return Promise.reject(new Error(
          'Chart.js could not be loaded — no local copy at ' + sources[0] +
          ' and all CDN fallbacks failed (offline machine?). ' +
          'Fix: download chart.umd.min.js from a machine with internet and save it to that local path.'
        ));
      }
      var src = sources[i++];
      return loadScript(src).catch(tryNext);
    }
    return tryNext();
  }

  showState('loading');
  ensureChartLib()
    .then(init)
    .catch(function (err) {
      showState('error', err && err.message ? err.message : 'Chart library failed to load.');
    });

  function init() {

  var chart = null;
  var lateData = [];
  var shown = null; // what the chart shows now
  var currentRequestId = 0;
  var LOAD_TIMEOUT_MS = 12000;

  function getStoredPeriod() {
    var v = parseInt(localStorage.getItem(STORAGE_KEY), 10);
    return ALLOWED_PERIODS.indexOf(v) !== -1 ? v : 30;
  }

  function setActiveButton(days) {
    var btns = group.querySelectorAll('.chart-period-btn');
    for (var i = 0; i < btns.length; i++) {
      var d = parseInt(btns[i].dataset.days, 10);
      btns[i].classList.toggle('active', d === days);
    }
  }

  function hexToRgba(hex, alpha) {
    hex = (hex || '#2563eb').trim().replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    var r = parseInt(hex.substring(0, 2), 16);
    var g = parseInt(hex.substring(2, 4), 16);
    var b = parseInt(hex.substring(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function tickLimit() {
    var w = window.innerWidth;
    if (w < 480) return 5;
    if (w < 768) return 7;
    return 12;
  }

  function renderChart(labels, data, late) {
    var hasData = data && data.length > 0;
    lateData = late || [];
    shown = [labels, data, late];

    if (!hasData) {
      if (chart) { chart.destroy(); chart = null; }
      showState('empty', 'No attendance has been taken this period for the current session.');
      return;
    }

    loading.style.display = 'none';
    emptyEl.style.display = 'none';
    canvas.style.display  = 'block';

    var ctx     = canvas.getContext('2d');
    var css     = getComputedStyle(document.documentElement);
    var colour  = function (name) { return css.getPropertyValue(name).trim(); };
    var primary = colour('--primary') || '#2563eb';
    var h       = wrap.clientHeight || 260;

    var gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, hexToRgba(primary, 0.28));
    gradient.addColorStop(1, hexToRgba(primary, 0.02));

    if (chart) chart.destroy();
    chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Students Present',
          data: data,
          borderColor: primary,
          backgroundColor: gradient,
          borderWidth: 2,
          pointRadius: labels.length > 45 ? 0 : 3,
          pointHoverRadius: 5,
          pointBackgroundColor: primary,
          pointBorderColor: colour('--bg-card'),
          pointBorderWidth: 1.5,
          fill: true,
          tension: 0.35
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: colour('--tip') || '#101828',
            padding: 10,
            titleFont: { size: 12, weight: '600' },
            bodyFont: { size: 12 },
            cornerRadius: 8,
            callbacks: {
              label: function (ctx) {
                var lateCount = lateData[ctx.dataIndex] || 0;
                var line = ' ' + ctx.parsed.y.toLocaleString() + ' present';
                if (lateCount > 0) line += ' (' + lateCount.toLocaleString() + ' late)';
                return line;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              autoSkip: true,
              maxRotation: 0,
              maxTicksLimit: tickLimit(),
              font: { size: 11 },
              color: colour('--text-muted')
            }
          },
          y: {
            beginAtZero: true,
            grid: { color: colour('--border-light') },
            ticks: { font: { size: 11 }, color: colour('--text-muted'), precision: 0 }
          }
        }
      }
    });
  }

  function loadPeriod(days) {
    setActiveButton(days);
    showState('loading');

    var reqId = ++currentRequestId;
    var url = AJAX_URL + '?days=' + encodeURIComponent(days);

    var timedOut = false;
    var timer = setTimeout(function () {
      timedOut = true;
      if (reqId === currentRequestId) {
        showState('error', 'The chart took too long to load. Please check the internet and refresh the page.');
      }
    }, LOAD_TIMEOUT_MS);

    fetch(url, { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + url);
        return r.text(); // read as text first so a non-JSON (e.g. login-page HTML) response is diagnosable
      })
      .then(function (text) {
        var res;
        try {
          res = JSON.parse(text);
        } catch (parseErr) {
          throw new Error('Response was not valid JSON (got HTML/other — likely a login redirect or a PHP warning before the JSON). First 200 chars: ' + text.slice(0, 200));
        }
        return res;
      })
      .then(function (res) {
        clearTimeout(timer);
        if (timedOut || reqId !== currentRequestId) return; // superseded or already timed out
        if (!res || !res.ok) {
          showState('error', 'The chart could not be loaded. Please refresh the page.');
          return;
        }
        if (res.has_session === false) {
          if (chart) { chart.destroy(); chart = null; }
          showState('empty', 'No active session is set — go to Settings → Sessions to set one, then attendance data will appear here.');
          return;
        }
        renderChart(res.labels || [], res.data || [], res.late || []);
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (timedOut || reqId !== currentRequestId) return;
        showState('error', err && err.message ? err.message : 'Could not load attendance data.');
      });
  }

  group.addEventListener('click', function (e) {
    var btn = e.target.closest('.chart-period-btn');
    if (!btn) return;
    var days = parseInt(btn.dataset.days, 10);
    if (ALLOWED_PERIODS.indexOf(days) === -1) return;
    localStorage.setItem(STORAGE_KEY, days);
    loadPeriod(days);
  });

  // Draw again in the colours of the new theme
  document.addEventListener('ems:theme', function () { if (chart && shown) renderChart(shown[0], shown[1], shown[2]); });

  // Keep tick density sensible across breakpoints without refetching data
  var resizeTO;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTO);
    resizeTO = setTimeout(function () {
      if (chart) {
        chart.options.scales.x.ticks.maxTicksLimit = tickLimit();
        chart.update();
      }
    }, 200);
  });

  loadPeriod(getStoredPeriod());

  } // end init()
})();
