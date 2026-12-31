/* Bio-Crypt Vault: Audit log panel. */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h;

  function init(app) {
    var A = app.audit, showAll = false;

    async function verify(silent) {
      var v = await A.verify();
      var badge = $('chainBadge'), out = $('auVerifyOut');
      if (v.ok) {
        badge.textContent = 'Chain OK · ' + v.count;
        badge.className = 'badge ok';
        if (!silent) { BC.ui.clear(out).appendChild(h('div', { class: 'good' }, 'Chain verified: ' + v.count + ' entries, head ' + (v.head || '').slice(0, 16) + '…')); }
      } else {
        badge.textContent = 'Chain BROKEN at #' + v.brokenAt;
        badge.className = 'badge broken';
        BC.ui.clear(out).appendChild(h('div', { class: 'bad' }, 'Chain BROKEN: first bad entry is #' + v.brokenAt + ' (' + v.reason + '). Every later entry is unverifiable.'));
      }
      return v;
    }

    async function render() {
      var s = await A.summary();
      var sum = BC.ui.clear($('auSummary'));
      function kpi(label, val) { sum.appendChild(h('div', { class: 'kpi' }, h('b', null, String(val)), h('span', null, label))); }
      kpi('entries', s.total);
      kpi('Direct grants', s.grantedPerLevel.DIRECT);
      kpi('L1 grants', s.grantedPerLevel.L1);
      kpi('L2 grants', s.grantedPerLevel.L2);
      kpi('L3 grants', s.grantedPerLevel.L3);
      kpi('denied / lockout / alert', s.denied);
      kpi('tamper detected', s.byStatus.TAMPER_DETECTED || 0);
      var rows = showAll ? (await A.all()).reverse() : s.last10;
      var tb = BC.ui.clear($('auRows'));
      rows.forEach(function (r) {
        tb.appendChild(h('tr', null,
          h('td', null, String(r.seq)),
          h('td', { class: 'muted' }, BC.ui.fmtTime(r.timestamp)),
          h('td', null, h('span', { class: 'st ' + r.status }, r.status || '')),
          h('td', null, (r.accountId || '–') + (r.approverId ? ' + ' + r.approverId : '')),
          h('td', null, r.level || ''),
          h('td', null, r.riskScore === null ? '' : String(r.riskScore)),
          h('td', null, r.otpResult || ''),
          h('td', { class: 'reason' }, r.reason || '')));
      });
      $('auAll').textContent = showAll ? 'Show last 10' : 'Show all';
      verify(true);
    }

    $('auVerify').addEventListener('click', function () { verify(false); });
    $('auCsv').addEventListener('click', async function () {
      BC.ui.download(new TextEncoder().encode(await A.exportCSV()), 'biocrypt-audit.csv', 'text/csv');
    });
    $('auJson').addEventListener('click', async function () {
      BC.ui.download(new TextEncoder().encode(await A.exportJSON()), 'biocrypt-audit.json', 'application/json');
    });
    $('auImport').addEventListener('change', async function () {
      var f = this.files[0]; this.value = '';
      if (!f) return;
      var ok = await BC.ui.confirmModal('Import audit log?', 'This REPLACES the stored log with ' + f.name +
        ' and then verifies the chain. Use it to show that an edited row breaks verification.', 'Replace and verify', true);
      if (!ok) return;
      try {
        var n = await A.importText(await f.text());
        BC.ui.toast('Imported ' + n + ' entries', 'info');
        await verify(false);
      } catch (e) { BC.ui.toast('Import failed: ' + e.message, 'bad'); }
    });
    $('auAll').addEventListener('click', function () { showAll = !showAll; render(); });
    $('auClear').addEventListener('click', async function () {
      var ok = await BC.ui.confirmModal('Clear the audit log?', 'All entries are deleted and a new chain starts. Export first if you need them.', 'Clear log', true);
      if (ok) { await A.clear(); BC.ui.toast('Audit log cleared', 'warn'); }
    });

    $('auditBackend').textContent = 'audit: ' + A.backendKind();
    var pending = null;
    A.onChange(function () { clearTimeout(pending); pending = setTimeout(render, 120); });
    render();
  }

  BC.panels = BC.panels || {};
  BC.panels.audit = { init: init };
})(window.BC = window.BC || {});
