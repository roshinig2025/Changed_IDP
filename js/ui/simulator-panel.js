/* Bio-Crypt Vault: Input Simulator panel (temporary; the ESP32 replaces it). */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h;

  var SCENARIOS = {
    trusted: { matchScore: 100, rssi: -45, hotspotFound: true },
    moderate: { matchScore: 85, rssi: -72, hotspotFound: true },
    spoof: { matchScore: 45, hotspotFound: false, fails: 2 },
    wrong: { matchScore: 30 }
  };

  function init(app) {
    var P = app.provider, G = app.gate;

    function fillAccounts() {
      var sel = $('simAccount'), cur = sel.value;
      BC.ui.clear(sel);
      G.listAccounts().forEach(function (a) {
        sel.appendChild(h('option', { value: String(a.fingerprintIds[0]) },
          a.name + ' · finger #' + a.fingerprintIds[0] + (a.active ? '' : ' (revoked)')));
      });
      sel.appendChild(h('option', { value: 'none' }, 'Unknown finger'));
      var st = P.state();
      sel.value = cur || (st.fingerprintId === null ? 'none' : String(st.fingerprintId));
      if (!sel.value) sel.value = sel.options[0].value;
    }

    function sync() {
      var s = P.state();
      $('simAccount').value = s.fingerprintId === null ? 'none' : String(s.fingerprintId);
      $('simMatch').value = s.matchScore;
      $('simMatchOut').textContent = s.matchScore + '%';
      $('simRssi').value = s.rssi;
      $('simRssi').disabled = !s.hotspotFound;
      $('simNoHotspot').checked = !s.hotspotFound;
      $('simRssiOut').textContent = s.hotspotFound ? s.rssi + ' dBm (' + BC.risk.rssiBand(Number(s.rssi), BC.config) + ')' : 'not found';
    }

    $('simAccount').addEventListener('change', function () {
      P.set({ fingerprintId: this.value === 'none' ? null : Number(this.value) });
    });
    $('simMatch').addEventListener('input', function () { P.set({ matchScore: Number(this.value) }); });
    $('simRssi').addEventListener('input', function () { P.set({ rssi: Number(this.value) }); });
    $('simNoHotspot').addEventListener('change', function () { P.set({ hotspotFound: !this.checked }); });
    $('simReset').addEventListener('click', function () { P.reset(); });

    async function inject() {
      var fp = P.getReading().fingerprintId;
      var a = await G.injectFailure(fp);
      if (!a) { BC.ui.toast('Failure logged for unknown finger (no account to count against)', 'warn'); return; }
      var lf = G.lockedFor(a.id);
      BC.ui.toast(a.name + ': ' + a.fails + ' recent failure' + (a.fails === 1 ? '' : 's') +
        (lf > 0 ? ', locked for ' + BC.ui.fmtSecs(lf) : ''), lf > 0 ? 'bad' : 'warn');
      return a;
    }
    $('simInject').addEventListener('click', inject);

    Array.prototype.forEach.call(document.querySelectorAll('[data-scenario]'), function (btn) {
      btn.addEventListener('click', async function () {
        var sc = SCENARIOS[btn.getAttribute('data-scenario')];
        var patch = {};
        ['matchScore', 'rssi', 'hotspotFound'].forEach(function (k) { if (k in sc) patch[k] = sc[k]; });
        if (P.state().fingerprintId === null) patch.fingerprintId = G.listAccounts()[0].fingerprintIds[0];
        P.set(patch);
        if (sc.fails) {
          var acc = G.accountByFingerprint(P.getReading().fingerprintId);
          // failures come from the Gate's own failure path, not a UI counter
          for (var i = acc ? acc.fails : 0; i < sc.fails; i++) await G.injectFailure(P.getReading().fingerprintId);
        }
        BC.ui.toast('Scenario: ' + btn.firstChild.textContent.trim(), 'info', 1800);
      });
    });

    P.onChange(sync);
    G.onChange(fillAccounts);
    fillAccounts(); sync();
  }

  BC.panels = BC.panels || {};
  BC.panels.simulator = { init: init };
})(window.BC = window.BC || {});
