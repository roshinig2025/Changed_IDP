/* Bio-Crypt Vault: Risk live view. Displays the pure risk function's output for the current
 * simulator reading and the Gate's last real decision. It decides nothing.
 */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h;
  var ARC = 251.3;
  var COLORS = { DIRECT: '#4ade80', L1: '#2dd4bf', L2: '#fbbf24', L3: '#f87171' };

  function rulesTable(active) {
    var c = BC.config, b = c.risk.bands, t = $('levelRules');
    BC.ui.clear(t);
    t.appendChild(h('thead', null, h('tr', null, h('th', null, 'Level'), h('th', null, 'Risk'), h('th', null, 'Mechanism'),
      h('th', null, 'Tries'), h('th', null, 'Window'))));
    var rows = [
      ['DIRECT', '0–' + b.directMax + (c.risk.directEnabled ? '' : ' (off → L1)'), 'Fingerprint only', '-', '-'],
      ['L1', (b.directMax + 1) + '–' + b.l1Max, 'Account TOTP', c.otp.L1.tries, c.otp.L1.windowSec + ' s'],
      ['L2', (b.l1Max + 1) + '–' + b.l2Max, 'Request-bound OTP', c.otp.L2.tries, c.otp.L2.windowSec + ' s'],
      ['L3', (b.l2Max + 1) + '–100', 'Owner + approver OTP', c.otp.L3.tries, c.otp.L3.windowSec + ' s']
    ];
    var tb = h('tbody');
    rows.forEach(function (r) {
      tb.appendChild(h('tr', { class: r[0] === active ? 'on' : '' }, r.map(function (x) { return h('td', null, String(x)); })));
    });
    t.appendChild(tb);
  }

  function init(app) {
    var P = app.provider, G = app.gate;
    var lastGate = null;

    function render() {
      var rd = P.getReading();
      var acc = G.accountByFingerprint(rd.fingerprintId);
      var lf = acc ? G.lockedFor(acc.id) : 0;
      var r = BC.risk.evaluate({ matchScore: rd.matchScore, rssi: rd.rssi, recentFails: acc ? acc.fails : 0,
        registered: !!(acc && acc.active), lockedOutFor: lf }, BC.config);
      var floor = app.vaultFloor ? app.vaultFloor() : 0;
      var lvlEl = $('riskLevel'), reasons = r.reasons.slice(), shown;

      if (r.status === 'ok') {
        shown = BC.risk.maxLevel(r.level, BC.risk.LEVELS[floor]);
        if (shown !== r.level) reasons.push('Vault floor ' + BC.risk.LEVELS[floor] + ' raises ' + r.level + ' to ' + shown);
        $('gaugeScore').textContent = r.score;
        $('gaugeArc').style.strokeDashoffset = ARC * (1 - Math.min(100, r.score) / 100);
        $('gaugeArc').style.stroke = COLORS[shown];
        lvlEl.textContent = shown === 'DIRECT' ? 'Direct' : shown;
        lvlEl.className = 'lvl ' + shown;
        $('riskMech').textContent = BC.risk.MECHANISM[shown];
        setBar('Bio', r.breakdown.biometric, 50); setBar('Prox', r.breakdown.proximity, 35); setBar('Hist', r.breakdown.history, 15);
      } else {
        shown = null;
        $('gaugeScore').textContent = '–';
        $('gaugeArc').style.strokeDashoffset = 0;
        $('gaugeArc').style.stroke = '#f87171';
        lvlEl.textContent = r.status === 'lockout' ? 'LOCKOUT' : 'DENIED';
        lvlEl.className = 'lvl ' + (r.status === 'lockout' ? 'LOCKOUT' : 'DENIED');
        $('riskMech').textContent = 'No OTP is offered';
        setBar('Bio', 0, 50); setBar('Prox', 0, 35); setBar('Hist', 0, 15);
      }
      $('riskLock').textContent = lf > 0 ? '⏱ ' + acc.name + ' locked: ' + BC.ui.fmtSecs(lf) : '';
      var ul = BC.ui.clear($('riskReasons'));
      reasons.forEach(function (x) { ul.appendChild(h('li', null, x)); });
      if (acc) ul.appendChild(h('li', { class: 'muted' }, acc.name + ': ' + acc.fails + ' recent failure(s) recorded by the Gate'));
      if (lastGate) ul.appendChild(h('li', { class: lastGate.cls }, 'Last Gate decision: ' + lastGate.text));
      rulesTable(shown);
    }

    function setBar(k, v, max) {
      $('b' + k).style.width = (100 * v / max) + '%';
      $('v' + k).textContent = v;
    }

    app.onGateResult = function (res) {
      var t;
      if (res.status === 'challenge') t = res.level + ' challenge (risk ' + res.risk.score + (res.level !== res.riskLevel ? ', floor applied' : '') + ')';
      else if (res.status === 'granted') t = 'granted ' + res.level + ' (risk ' + res.risk.score + ')';
      else t = res.status + ': ' + res.reason;
      lastGate = { text: t, cls: res.status === 'denied' || res.status === 'lockout' ? 'bad' : 'good' };
      render();
    };

    P.onChange(render);
    G.onChange(render);
    setInterval(render, 1000);
    app.renderRisk = render;
    render();
  }

  BC.panels = BC.panels || {};
  BC.panels.risk = { init: init };
})(window.BC = window.BC || {});
