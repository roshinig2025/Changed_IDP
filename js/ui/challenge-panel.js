/* Bio-Crypt Vault: Authentication challenge panel. Collects codes, shows the Gate's answers. */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h;

  function init(app) {
    var timer = null, handlers = null, current = null, busy = false;

    function status(msg, kind) {
      var box = $('authStatus');
      box.insertBefore(h('div', { class: kind || 'info' }, new Date().toLocaleTimeString() + '  ' + msg), box.firstChild);
      while (box.childNodes.length > 6) box.removeChild(box.lastChild);
    }

    function tick() {
      if (!current) return;
      var left = (current.expiresAt - Date.now()) / 1000;
      $('chTime').textContent = left > 0 ? BC.ui.fmtSecs(left) : 'expired';
      var bar = $('chTimebar');
      bar.style.width = Math.max(0, 100 * left / current.windowSec) + '%';
      bar.classList.toggle('low', left < 10);
    }

    function hint(ch) {
      if (ch.level === 'L1') return 'Phone paired as ' + ch.accountName + ': open the L1 tab and type the current 6-digit code.';
      if (ch.level === 'L2') return 'Phone paired as ' + ch.accountName + ': open the L2 tab, type the request number, then type the response here. Only a code for THIS request number is valid.';
      return 'Owner (' + ch.accountName + '): L3 tab, Owner role. Approver: a different account\'s phone, L3 tab, Approver role. Both type the request number. One try only; a failure is an ALERT with a 10-minute lockout.';
    }

    function showChallenge(ch, hs) {
      current = ch; handlers = hs; busy = false;
      $('authIdle').hidden = true; $('authBox').hidden = false;
      $('chLevel').textContent = ch.level; $('chLevel').className = 'lvl small ' + ch.level;
      $('chAccount').textContent = ch.accountName + (ch.level !== ch.riskLevel ? ' · risk ' + ch.riskLevel + ', raised by vault floor' : ' · risk ' + ch.risk.score);
      $('chMech').textContent = ch.mechanism;
      $('chReqWrap').hidden = !ch.requestNumber;
      $('chReq').textContent = ch.requestNumber ? ch.requestNumber.slice(0, 4) + ' ' + ch.requestNumber.slice(4) : '';
      $('chTries').textContent = ch.triesLeft + ' / ' + ch.maxTries;
      $('chHint').textContent = hint(ch);
      $('chHint').className = 'hint';
      $('chOwnerLabel').textContent = ch.level === 'L3' ? 'Owner code (' + ch.accountName + ', Owner role)' : 'Code from ' + ch.accountName + '\'s phone';
      $('chL3').hidden = ch.level !== 'L3';
      $('chCode1').value = ''; $('chCode2').value = '';
      if (ch.level === 'L3') {
        var sel = BC.ui.clear($('chApprover'));
        sel.appendChild(h('option', { value: '' }, 'Choose approver…'));
        var list = ch.approvers.slice().sort(function (a, b) {
          var ea = a.canApprove && a.active && !a.isOwner, eb = b.canApprove && b.active && !b.isOwner;
          return (eb ? 1 : 0) - (ea ? 1 : 0);
        });
        list.forEach(function (a) {
          var note = a.isOwner ? ' (owner)' : !a.active ? ' (revoked)' : !a.canApprove ? ' (not an approver)' : '';
          sel.appendChild(h('option', { value: a.id }, a.name + note));
        });
        var firstOk = list.filter(function (a) { return a.canApprove && a.active && !a.isOwner; })[0];
        if (firstOk) sel.value = firstOk.id;
      }
      $('chSubmit').disabled = false;
      clearInterval(timer); timer = setInterval(tick, 250); tick();
      $('chCode1').focus();
      $('p-auth').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      status(ch.level + ' challenge from the Gate: ' + ch.triesLeft + ' tr' + (ch.triesLeft === 1 ? 'y' : 'ies') + ', ' + ch.windowSec + ' s window', 'warn');
    }

    async function submit() {
      if (!handlers || busy) return;
      busy = true; $('chSubmit').disabled = true;
      var codes = [$('chCode1').value];
      var approver = null;
      if (current.level === 'L3') { codes.push($('chCode2').value); approver = $('chApprover').value; }
      try { await handlers.submit(codes, approver); }
      finally { busy = false; if (current) $('chSubmit').disabled = false; }
    }

    function challengeRetry(v) {
      $('chTries').textContent = v.triesLeft + ' / ' + current.maxTries;
      $('chCode1').value = ''; $('chCode2').value = '';
      status('Rejected by the Gate: ' + v.reason + ' (' + v.triesLeft + ' left)', 'bad');
      $('chCode1').focus();
    }

    function challengeExpired() {
      $('chHint').textContent = 'Window expired. The Gate has counted this as a failure and will reject any late code.';
      $('chHint').className = 'hint bad';
    }

    function closeChallenge() {
      clearInterval(timer); timer = null; current = null; handlers = null;
      $('authBox').hidden = true; $('authIdle').hidden = false;
      $('chCode1').value = ''; $('chCode2').value = '';
    }

    $('chSubmit').addEventListener('click', submit);
    $('chCancel').addEventListener('click', function () { if (handlers) handlers.cancel(); });
    ['chCode1', 'chCode2'].forEach(function (id) {
      $(id).addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        if (id === 'chCode1' && current && current.level === 'L3') { $('chCode2').focus(); return; }
        submit();
      });
    });

    app.flowUI = {
      status: status,
      onGateResult: function (r) { if (app.onGateResult) app.onGateResult(r); },
      showChallenge: showChallenge, challengeRetry: challengeRetry,
      challengeExpired: challengeExpired, closeChallenge: closeChallenge
    };
    app.authStatus = status;
  }

  BC.panels = BC.panels || {};
  BC.panels.challenge = { init: init };
})(window.BC = window.BC || {});
