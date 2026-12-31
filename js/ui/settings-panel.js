/* Bio-Crypt Vault: Settings (editable copy of js/config.js) and Self-tests. */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h;

  var FIELDS = [
    ['Risk weights'],
    ['risk.weights.biometric', 'Biometric max'],
    ['risk.weights.proximity', 'Proximity max'],
    ['risk.weights.historyPerFail', 'History per failure'],
    ['risk.weights.historyCap', 'History cap'],
    ['risk.minMatchScore', 'Hard deny below match %'],
    ['risk.rssiNear', 'RSSI with zero proximity risk (dBm)'],
    ['risk.rssiSpan', 'RSSI span to max risk (dB)'],
    ['Level bands'],
    ['risk.bands.directMax', 'Direct up to'],
    ['risk.bands.l1Max', 'L1 up to'],
    ['risk.bands.l2Max', 'L2 up to (above: L3)'],
    ['risk.directEnabled', 'Direct level enabled', 'bool'],
    ['OTP'],
    ['otp.L1.tries', 'L1 tries'], ['otp.L1.windowSec', 'L1 window (s)'],
    ['otp.L2.tries', 'L2 tries'], ['otp.L2.windowSec', 'L2 window (s)'],
    ['otp.L3.tries', 'L3 tries'], ['otp.L3.windowSec', 'L3 window (s)'],
    ['otp.L3.alertLockoutSec', 'L3 failure lockout (s)'],
    ['Lockout'],
    ['lockout.afterFails', 'First lockout after N failures'],
    ['lockout.baseSec', 'First lockout (s), doubles'],
    ['lockout.capSec', 'Lockout cap (s)'],
    ['Vault and session'],
    ['vault.pbkdf2Iterations', 'PBKDF2 iterations (min 600000)'],
    ['session.timeoutSec', 'Auto-lock after inactivity (s)']
  ];

  function get(o, p) { return p.split('.').reduce(function (x, k) { return x[k]; }, o); }
  function set(o, p, v) { var ks = p.split('.'), last = ks.pop(); ks.reduce(function (x, k) { return x[k]; }, o)[last] = v; }

  function init(app) {
    function renderForm() {
      var f = BC.ui.clear($('setForm'));
      FIELDS.forEach(function (d) {
        if (d.length === 1) { f.appendChild(h('h4', null, d[0])); return; }
        var v = get(BC.config, d[0]);
        var inp = d[2] === 'bool' ? h('input', { type: 'checkbox', checked: !!v, 'data-path': d[0], 'data-kind': 'bool' })
          : h('input', { type: 'number', value: String(v), 'data-path': d[0], step: 'any' });
        f.appendChild(h('label', { for: 'set-' + d[0] }, d[1]));
        inp.id = 'set-' + d[0];
        f.appendChild(inp);
      });
    }

    $('setSave').addEventListener('click', function () {
      var cfg = BC.configStore.clone(BC.config);
      Array.prototype.forEach.call($('setForm').querySelectorAll('input'), function (i) {
        var p = i.getAttribute('data-path');
        set(cfg, p, i.getAttribute('data-kind') === 'bool' ? i.checked : Number(i.value));
      });
      var b = cfg.risk.bands;
      if (!(b.directMax < b.l1Max && b.l1Max < b.l2Max && b.l2Max < 100)) { BC.ui.toast('Bands must increase: Direct < L1 < L2 < 100', 'bad'); return; }
      BC.configStore.save(cfg);
      renderForm();
      if (app.renderRisk) app.renderRisk();
      BC.ui.toast('Settings saved (stored locally; js/config.js holds the defaults)', 'good');
    });
    $('setReset').addEventListener('click', function () {
      BC.configStore.reset(); renderForm(); if (app.renderRisk) app.renderRisk();
      BC.ui.toast('Defaults restored', 'info');
    });
    $('setFactory').addEventListener('click', async function () {
      var ok = await BC.ui.confirmModal('Factory reset the Gate?',
        'Creates a NEW gate secret and NEW account secrets. Every existing .biovault becomes permanently unopenable and every phone must be re-paired.',
        'Reset Gate', true);
      if (!ok) return;
      if (app.vault) app.vault.lock('factory reset');
      await app.gate.factoryReset();
      BC.ui.toast('Gate reset: new secrets. Re-pair the phones.', 'warn', 6000);
    });

    async function runTests(full) {
      var ol = BC.ui.clear($('stOut'));
      $('stRun').disabled = $('stRunFull').disabled = true;
      var pass = 0, fail = 0;
      try {
        await BC.selfTests.run({ full: full, skipBig: !full, browser: true, yield: true, onResult: function (r) {
          if (r.pass) pass++; else if (r.pass === false) fail++;
          ol.appendChild(h('li', { class: r.pass ? 'good' : r.pass === false ? 'bad' : 'muted' },
            (r.pass ? 'PASS ' : r.pass === false ? 'FAIL ' : 'SKIP ') + r.name + (r.ms !== undefined ? ' (' + r.ms + ' ms)' : ''),
            h('span', { class: 'd' }, r.detail)));
        } });
        ol.appendChild(h('li', { class: fail ? 'bad' : 'good' }, h('b', null, pass + ' passed, ' + fail + ' failed')));
      } finally { $('stRun').disabled = $('stRunFull').disabled = false; }
      window.BC_LAST_TEST_RESULT = { pass: pass, fail: fail, html: ol.innerText };
    }
    $('stRun').addEventListener('click', function () { runTests(false); });
    $('stRunFull').addEventListener('click', function () { runTests(true); });
    app.runTests = runTests;

    renderForm();
  }

  BC.panels = BC.panels || {};
  BC.panels.settings = { init: init };
})(window.BC = window.BC || {});
