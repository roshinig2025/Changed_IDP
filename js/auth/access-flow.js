/* Bio-Crypt Vault: access flow.
 *   reading -> Gate.start -> (challenge -> user codes -> Gate.verify)* -> release -> unwrap with typed codes
 * The flow only moves messages between the provider, the Gate and the UI. It never decides:
 * every grant, retry, denial and lockout comes from the Gate.
 */
(function (BC) {
  'use strict';

  function createAccessFlow(deps) {
    var gate = deps.gate, provider = deps.provider, audit = deps.audit, ui = deps.ui;

    /* purpose: 'unlock' | 'seal'; floor: 0..3 (vault minimum level) */
    function run(o) {
      o = o || {};
      return new Promise(async function (resolve) {
        var reading = provider.getReading();
        ui.status('Reading inputs: finger ' + (reading.fingerprintId === null ? 'unknown' : '#' + reading.fingerprintId) +
          ', match ' + reading.matchScore + '%, RSSI ' + (reading.rssi === null ? 'not found' : reading.rssi + ' dBm'), 'info');
        var res;
        try { res = await gate.start(reading, { floor: o.floor | 0 }); }
        catch (e) { ui.status('Gate error: ' + e.message, 'bad'); return resolve({ ok: false, result: { status: 'error', reason: e.message } }); }
        ui.onGateResult(res);

        if (res.status === 'denied' || res.status === 'lockout') {
          ui.status((res.status === 'lockout' ? 'LOCKED OUT: ' : 'DENIED: ') + res.reason +
            (res.retry_in ? ' (retry in ' + res.retry_in + ' s)' : ''), 'bad');
          return resolve({ ok: false, result: res });
        }

        if (res.status === 'granted') {
          return finish(res, [], { sid: res.sid, level: res.level, accountId: res.accountId, approverId: '' }, resolve);
        }

        // Challenge: L1 / L2 / L3
        var closed = false;
        var timer = setInterval(async function () {
          if (closed) return;
          if (Date.now() > res.expiresAt) {
            await gate.sweep();
            ui.challengeExpired(res);
          }
        }, 500);

        ui.showChallenge(res, {
          submit: async function (codes, approverId) {
            if (closed) return;
            var v = await gate.verify(res.sid, codes, approverId);
            if (v.status === 'retry') { ui.challengeRetry(v); return; }
            closed = true; clearInterval(timer);
            if (v.status === 'denied') {
              ui.closeChallenge(v);
              ui.status((v.alert ? 'ALERT: ' : 'DENIED: ') + v.reason, 'bad');
              return resolve({ ok: false, result: v });
            }
            ui.closeChallenge(v);
            finish(v, codes.map(BC.otp.normalize),
              { sid: res.sid, level: res.level, accountId: res.accountId, approverId: res.level === 'L3' ? (approverId || '') : '' },
              resolve);
          },
          cancel: function () {
            if (closed) return;
            closed = true; clearInterval(timer);
            ui.closeChallenge({ status: 'cancelled' });
            ui.status('Challenge cancelled. If it expires unanswered it counts as a failure.', 'warn');
            resolve({ ok: false, result: { status: 'cancelled' } });
          }
        });
      });
    }

    /* Unwrap the release with the codes the USER typed and the context of OUR session. */
    async function finish(grant, codes, ctx, resolve) {
      try {
        var key = await BC.release.unwrap(grant.release, codes, ctx);
        ui.status('GRANTED at ' + grant.level + ' for ' + grant.accountName + '. Key released by the Gate.', 'good');
        resolve({ ok: true, key: key, grant: grant, floor: grant.floor });
      } catch (e) {
        await audit.append({ sessionId: ctx.sid, accountId: ctx.accountId, level: ctx.level, status: 'DENIED',
          reason: 'Release could not be unwrapped by the app: ' + e.message, source: 'app' });
        ui.status('Release unwrap failed: ' + e.message, 'bad');
        resolve({ ok: false, result: { status: 'denied', reason: e.message } });
      }
    }

    return { run: run };
  }

  BC.createAccessFlow = createAccessFlow;
})(window.BC = window.BC || {});
