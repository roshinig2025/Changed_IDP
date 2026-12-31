/* Bio-Crypt Vault: Account manager. Every change goes through the Gate's admin API. */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h;

  function pairingModal(name, res, enrolled) {
    return BC.ui.modal(function (box, close) {
      var p = res.pairing;
      box.appendChild(h('h3', null, (enrolled ? 'Enrolled ' : 'Pairing string for ') + name));
      box.appendChild(h('p', null, 'Paste this into the account owner\'s phone page (phone.html → Pair once). ' +
        'It is the account\'s 256-bit OTP secret: anyone holding it can make that account\'s codes.'));
      box.appendChild(h('div', { class: 'muted small' }, 'Pairing string (Base32):'));
      box.appendChild(h('div', { class: 'secretbox' }, p));
      box.appendChild(h('div', { class: 'muted small' }, 'Same secret as hex:'));
      box.appendChild(h('div', { class: 'secretbox' }, res.hex));
      box.appendChild(h('div', { class: 'btns' },
        h('button', { class: 'primary', onclick: function () { BC.ui.copy(p); } }, 'Copy pairing string'),
        h('button', { onclick: function () { BC.ui.copy(res.hex); } }, 'Copy hex'),
        h('a', { href: 'phone.html?slot=A', target: '_blank', rel: 'noopener', class: 'filebtn' }, 'Open phone A'),
        h('a', { href: 'phone.html?slot=B', target: '_blank', rel: 'noopener', class: 'filebtn' }, 'Open phone B'),
        h('button', { onclick: function () { close(); } }, 'Done')));
      box.appendChild(h('p', { class: 'muted small' }, 'On the ESP32 the secret is shown once at enrollment. This simulation lets you re-display it, and logs every display.'));
    });
  }

  function init(app) {
    var G = app.gate;

    function render() {
      var tb = BC.ui.clear($('accRows'));
      G.listAccounts().forEach(function (a) {
        var lf = G.lockedFor(a.id);
        var st = !a.active ? h('span', { class: 'pill off' }, 'revoked')
          : lf > 0 ? h('span', { class: 'pill lock' }, 'locked ' + BC.ui.fmtSecs(lf))
          : h('span', { class: 'pill on' }, 'active');
        tb.appendChild(h('tr', null,
          h('td', null, h('b', null, a.name), h('div', { class: 'muted small' }, a.id + ' · fails ' + a.fails)),
          h('td', null, a.fingerprintIds.map(function (f) { return '#' + f; }).join(' ')),
          h('td', null, a.canApprove ? 'yes' : 'no'),
          h('td', null, st),
          h('td', null, h('div', { class: 'btns' },
            h('button', { class: 'tiny', onclick: function () { showPairing(a); } }, 'Show pairing string'),
            a.active ? h('button', { class: 'tiny warnbtn', onclick: function () { revoke(a); } }, 'Revoke')
              : h('button', { class: 'tiny', onclick: function () { G.reactivate(a.id); } }, 'Re-activate'),
            (a.fails || lf > 0) ? h('button', { class: 'tiny', title: 'Simulation admin: clears fails and lockout (audited)',
              onclick: function () { G.adminUnlock(a.id); } }, 'Admin unlock') : null))));
      });
    }

    async function showPairing(a) {
      var r = await G.revealPairing(a.id, false);
      if (r.alreadyShownAt) {
        var ok = await BC.ui.confirmModal('Already shown',
          'The pairing string for ' + a.name + ' was already displayed at ' + BC.ui.fmtTime(r.alreadyShownAt) +
          '. On the ESP32 it is shown only once. Re-display it in simulation mode? (This is logged.)', 'Re-display');
        if (!ok) return;
        r = await G.revealPairing(a.id, true);
      }
      pairingModal(a.name, r, false);
    }

    async function revoke(a) {
      var ok = await BC.ui.confirmModal('Revoke ' + a.name + '?',
        'A revoked account is denied before any challenge is created. Its fingerprints and OTP codes stop working.', 'Revoke', true);
      if (ok) { await G.revoke(a.id); BC.ui.toast(a.name + ' revoked', 'warn'); }
    }

    $('accEnroll').addEventListener('click', async function () {
      var name = $('accName').value.trim();
      if (!name) { BC.ui.toast('Enter a name', 'warn'); return; }
      try {
        var r = await G.enroll(name, $('accApprover').checked);
        $('accName').value = ''; $('accApprover').checked = false;
        pairingModal(r.account.name + ' (fingers #' + r.account.fingerprintIds.join(', #') + ')', r, true);
      } catch (e) { BC.ui.toast(e.message, 'bad'); }
    });

    G.onChange(render);
    setInterval(render, 1000);
    render();
  }

  BC.panels = BC.panels || {};
  BC.panels.accounts = { init: init };
})(window.BC = window.BC || {});
