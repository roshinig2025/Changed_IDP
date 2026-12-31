/* Bio-Crypt Vault: self-tests. Run from the Settings and Self-tests panel, or in Node via
 * tests/run-node.js. Every test uses its own in-memory Gate and audit log, so it never
 * touches the real simulation state.
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  var SECRETS = {
    roshini: 'a1'.repeat(32), sindhuja: 'b2'.repeat(32), aradhanaa: 'c3'.repeat(32)
  };

  function assert(cond, msg) { if (!cond) throw new Error(msg); }

  function testCfg(over) {
    var c = JSON.parse(JSON.stringify(BC.CONFIG_DEFAULTS));
    if (over) over(c);
    return c;
  }

  function rig(o) {
    o = o || {};
    var clock = { t: o.t || 1767225600000 };       // 2026-01-01T00:00:00Z, mid-step aligned
    var storage = o.storage || BC.memoryStorage();
    var audit = o.audit || BC.createAudit({ backend: 'memory' });
    var cfg = o.cfg || testCfg();
    var gate = BC.createGate({ storage: storage, config: function () { return cfg; }, now: function () { return clock.t; },
      audit: audit, seedSecrets: SECRETS });
    return { clock: clock, storage: storage, audit: audit, gate: gate, cfg: cfg };
  }

  var FP = { roshini: 1, sindhuja: 3, aradhanaa: 5 };
  function reading(acc, ms, rssi) { return { fingerprintId: acc === null ? null : FP[acc], matchScore: ms, rssi: rssi, source: 'simulated' }; }
  // readings that land on each level. L3 needs history: with 0 fails the maximum risk is
  // 30 + 35 = 65 (L2), so startAt() injects 2 failures first, like the Spoof scenario.
  async function startAt(r, acc, lvl, o) {
    if (lvl === 'L3') { await r.gate.injectFailure(FP[acc]); await r.gate.injectFailure(FP[acc]); }
    return r.gate.start(reading(acc, AT[lvl][0], AT[lvl][1]), o);
  }
  var AT = {
    DIRECT: [100, -40], L1: [100, -60], L2: [85, -75], L3: [45, null]
  };
  function l1Now(r, acc) { return BC.otp.l1(SECRETS[acc], BC.otp.stepAt(r.clock.t / 1000, 30)); }
  function ctxOf(ch, approverId) { return { sid: ch.sid, level: ch.level, accountId: ch.accountId, approverId: approverId || '' }; }

  var tests = [];
  function t(name, fn, opts) { tests.push({ name: name, fn: fn, heavy: !!(opts && opts.heavy), big: !!(opts && opts.big) }); }

  /* ---------------- Risk engine ---------------- */
  t('Risk table (spec section 4) matches exactly', async function () {
    var cfg = testCfg();
    var rows = [
      [100, -40, 0, 0, 'DIRECT'], [100, -60, 0, 14, 'L1'], [85, -75, 0, 32, 'L2'],
      [45, null, 2, 72.5, 'L3']
    ];
    var out = [];
    rows.forEach(function (r) {
      var e = BC.risk.evaluate({ matchScore: r[0], rssi: r[1], recentFails: r[2] }, cfg);
      assert(e.status === 'ok' && e.score === r[3] && e.level === r[4],
        r[0] + '%, ' + r[1] + ' dBm, ' + r[2] + ' fails: got ' + e.score + ' ' + e.level + ', want ' + r[3] + ' ' + r[4]);
      out.push(r[0] + '%/' + (r[1] === null ? 'none' : r[1]) + '/' + r[2] + 'f=' + e.score + ' ' + e.level);
    });
    [-90, -60, -30, null].forEach(function (rssi) {
      var d = BC.risk.evaluate({ matchScore: 30, rssi: rssi, recentFails: 0 }, cfg);
      assert(d.status === 'denied' && d.level === null, '30% must be denied');
    });
    out.push('30%/any=denied');
    return out.join('; ');
  });

  t('Direct disabled merges the Direct band into L1', async function () {
    var cfg = testCfg(function (c) { c.risk.directEnabled = false; });
    var e = BC.risk.evaluate({ matchScore: 100, rssi: -40, recentFails: 0 }, cfg);
    assert(e.level === 'L1', 'expected L1, got ' + e.level);
    return 'score 0 -> L1';
  });

  t('Each level shows the right mechanism, tries and window', async function () {
    var r = rig();
    var d = await r.gate.start(reading('roshini', AT.DIRECT[0], AT.DIRECT[1]));
    assert(d.status === 'granted' && d.level === 'DIRECT', 'Direct expected');
    var want = { L1: [3, 120, false], L2: [2, 60, true], L3: [1, 45, true] };
    var out = ['DIRECT granted, no OTP'];
    for (var lvl in want) {
      var ch = await startAt(rig(), 'sindhuja', lvl);
      assert(ch.status === 'challenge' && ch.level === lvl, lvl + ' challenge expected, got ' + ch.status + ' ' + ch.level);
      assert(ch.triesLeft === want[lvl][0] && ch.windowSec === want[lvl][1], lvl + ' tries/window wrong');
      assert(!!ch.requestNumber === want[lvl][2] && (!ch.requestNumber || /^\d{8}$/.test(ch.requestNumber)), lvl + ' request number wrong');
      out.push(lvl + ': ' + ch.triesLeft + ' tries, ' + ch.windowSec + ' s' + (ch.requestNumber ? ', request ' + ch.requestNumber : ''));
    }
    return out.join('; ');
  });

  /* ---------------- OTP ---------------- */
  t('App BC.otp matches the test vectors', async function () {
    var v = window.BC_TEST_VECTORS;
    assert(v && v.length, 'tests/test-vectors.js not loaded');
    for (var i = 0; i < v.length; i++) {
      var x = v[i], got;
      if (x.kind === 'L1') got = await BC.otp.l1(x.secret, x.step);
      else if (x.kind === 'L2') got = await BC.otp.l2(x.secret, x.request);
      else got = await BC.otp.l3(x.secret, x.request, x.role);
      assert(got === x.code, 'vector ' + i + ' (' + x.kind + '): got ' + got + ' want ' + x.code);
    }
    return v.length + ' vectors identical';
  });

  t('Phone page (phone.js) and app produce identical codes', async function () {
    var P = window.BCPhone;
    assert(P && P.l1, 'phone.js core not loaded');
    var v = window.BC_TEST_VECTORS;
    for (var i = 0; i < v.length; i++) {
      var x = v[i], a, b;
      if (x.kind === 'L1') { a = await BC.otp.l1(x.secret, x.step); b = await P.l1(P.parseSecret(x.secret), x.step); }
      else if (x.kind === 'L2') { a = await BC.otp.l2(x.secret, x.request); b = await P.l2(P.parseSecret(x.secret), x.request); }
      else { a = await BC.otp.l3(x.secret, x.request, x.role); b = await P.l3(P.parseSecret(x.secret), x.request, x.role); }
      assert(a === b && a === x.code, 'vector ' + i + ': app ' + a + ', phone ' + b + ', expected ' + x.code);
    }
    // pairing strings parse to the same secret
    var hex = SECRETS.sindhuja;
    var pairing = 'BCPAIR1:sindhuja:' + U.toBase32(U.fromHex(hex));
    assert(U.toHex(P.parseSecret(pairing).bytes) === hex, 'pairing string parse mismatch');
    return v.length + ' vectors: phone == app == Node reference';
  });

  /* ---------------- Gate: L1 ---------------- */
  t('Right finger + own phone code opens the vault at L1', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L1[0], AT.L1[1]));
    assert(ch.level === 'L1', 'expected L1');
    var code = await l1Now(r, 'roshini');
    var g = await r.gate.verify(ch.sid, [code]);
    assert(g.status === 'granted', 'expected grant, got ' + g.status + ' ' + g.reason);
    var key = await BC.release.unwrap(g.release, [code], ctxOf(ch));
    var blob = await BC.vault.seal([{ name: 'a.txt', type: 'text/plain', bytes: U.utf8('hello L1') }], key, '');
    var out = await BC.vault.unseal(blob, key, '');
    assert(U.fromUtf8(out.files[0].bytes) === 'hello L1', 'vault content mismatch');
    return 'granted, release unwrapped with typed code, vault sealed and opened';
  });

  t("Right finger + another account's code is rejected", async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L1[0], AT.L1[1]));
    var other = await l1Now(r, 'sindhuja');
    var v = await r.gate.verify(ch.sid, [other]);
    assert(v.status === 'retry', 'expected rejection, got ' + v.status);
    return 'rejected (' + v.reason + '), ' + v.triesLeft + ' tries left';
  });

  t('Same L1 code reused is rejected (replay)', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L1[0], AT.L1[1]));
    var code = await l1Now(r, 'roshini');
    assert((await r.gate.verify(ch.sid, [code])).status === 'granted', 'first use should pass');
    r.clock.t += 5000;
    var ch2 = await r.gate.start(reading('roshini', AT.L1[0], AT.L1[1]));
    var v = await r.gate.verify(ch2.sid, [code]);
    assert(v.status === 'retry', 'replay must be rejected, got ' + v.status);
    return 'second use rejected: ' + v.reason;
  });

  t('Previous L1 step accepted, older step rejected', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L1[0], AT.L1[1]));
    var step = BC.otp.stepAt(r.clock.t / 1000, 30);
    var prev = await BC.otp.l1(SECRETS.roshini, step - 1), old = await BC.otp.l1(SECRETS.roshini, step - 2);
    assert((await r.gate.verify(ch.sid, [old])).status === 'retry', 'step-2 must fail');
    assert((await r.gate.verify(ch.sid, [prev])).status === 'granted', 'step-1 must pass');
    return 'step-1 ok, step-2 rejected';
  });

  /* ---------------- Gate: L2 ---------------- */
  t('L2 code for a different request number is rejected', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L2[0], AT.L2[1]));
    assert(ch.level === 'L2', 'expected L2');
    var otherReq = ch.requestNumber === '12345678' ? '87654321' : '12345678';
    var v = await r.gate.verify(ch.sid, [await BC.otp.l2(SECRETS.roshini, otherReq)]);
    assert(v.status === 'retry', 'expected rejection');
    var g = await r.gate.verify(ch.sid, [await BC.otp.l2(SECRETS.roshini, ch.requestNumber)]);
    assert(g.status === 'granted', 'correct L2 code should pass');
    return 'other request rejected; correct response granted';
  });

  t('An L1 code typed at L2 is rejected (domain separation)', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L2[0], AT.L2[1]));
    var l1code = await l1Now(r, 'roshini');
    var l3code = await BC.otp.l3(SECRETS.roshini, ch.requestNumber, 'owner');
    var v1 = await r.gate.verify(ch.sid, [l1code]);
    assert(v1.status === 'retry', 'L1 code at L2 must fail');
    var v2 = await r.gate.verify(ch.sid, [l3code]);
    assert(v2.status === 'denied', 'L3 owner code at L2 must fail too');
    return 'L1 code rejected at L2; L3 code for the same request also rejected';
  });

  /* ---------------- Gate: L3 ---------------- */
  async function l3Attempt(owner, approverId, approverCodeFrom) {
    var r = rig();
    var ch = await startAt(r, owner, 'L3');
    assert(ch.level === 'L3', 'expected L3, got ' + ch.level);
    var oc = await BC.otp.l3(SECRETS[owner], ch.requestNumber, 'owner');
    var ac = approverCodeFrom === 'wrong' ? '000000'
      : await BC.otp.l3(SECRETS[approverCodeFrom], ch.requestNumber, 'approver');
    var v = await r.gate.verify(ch.sid, [oc, ac], approverId);
    return { r: r, ch: ch, v: v, oc: oc, ac: ac };
  }

  t('L3 with a valid owner + approver is granted', async function () {
    var x = await l3Attempt('roshini', 'sindhuja', 'sindhuja');
    assert(x.v.status === 'granted', 'expected grant, got ' + x.v.status + ' ' + x.v.reason);
    await BC.release.unwrap(x.v.release, [x.oc, x.ac], ctxOf(x.ch, 'sindhuja'));
    return 'Roshini + Sindhuja granted';
  });

  t('L3 wrong approver code / approver = owner / non-approver all rejected; ALERT + 10 min lockout', async function () {
    var cases = [
      ['wrong approver code', 'roshini', 'sindhuja', 'wrong'],
      ['approver = owner', 'roshini', 'roshini', 'roshini'],
      ['non-approver account', 'roshini', 'aradhanaa', 'aradhanaa']
    ];
    var out = [];
    for (var i = 0; i < cases.length; i++) {
      var c = cases[i];
      var x = await l3Attempt(c[1], c[2], c[3]);
      assert(x.v.status === 'denied' && x.v.alert, c[0] + ': expected denied + alert, got ' + x.v.status);
      var lf = x.r.gate.lockedFor(c[1]);
      assert(lf >= 599 && lf <= 600, c[0] + ': lockout ' + lf + ' s, expected 600');
      var rows = await x.r.audit.all();
      assert(rows.some(function (e) { return e.status === 'ALERT'; }), c[0] + ': no ALERT audit entry');
      out.push(c[0] + ' -> ALERT, locked ' + Math.round(lf) + ' s');
    }
    return out.join('; ');
  });

  /* ---------------- Gate: expiry, lockout, revocation ---------------- */
  t('Challenge expiry rejects late codes', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', AT.L2[0], AT.L2[1]));
    var code = await BC.otp.l2(SECRETS.roshini, ch.requestNumber);
    r.clock.t += 61000;
    var v = await r.gate.verify(ch.sid, [code]);
    assert(v.status === 'denied' && /expired/i.test(v.reason), 'expected expiry, got ' + v.status + ' ' + v.reason);
    var acc = r.gate.listAccounts().filter(function (a) { return a.id === 'roshini'; })[0];
    assert(acc.fails === 1, 'expiry must count as a failure');
    return 'correct code after 61 s rejected: ' + v.reason;
  });

  t('Escalating lockout 30 s, 60 s, 120 s; resets on success', async function () {
    var r = rig();
    var got = [];
    for (var i = 0; i < 5; i++) { await r.gate.injectFailure(1); got.push(Math.round(r.gate.lockedFor('roshini'))); }
    assert(got.join(',') === '0,0,30,60,120', 'got ' + got.join(','));
    var lo = await r.gate.start(reading('roshini', 100, -40));
    assert(lo.status === 'lockout' && lo.retry_in === 120, 'expected lockout 120, got ' + lo.status + ' ' + lo.retry_in);
    r.clock.t += 121000;
    var g = await r.gate.start(reading('roshini', 100, -40));
    // history risk 15 -> L1
    assert(g.status === 'challenge' && g.level === 'L1', 'after lockout: expected L1 (history +15), got ' + g.level);
    assert((await r.gate.verify(g.sid, [await l1Now(r, 'roshini')])).status === 'granted', 'grant expected');
    assert(r.gate.listAccounts()[0].fails === 0, 'fails must reset');
    return 'lock after fails 3,4,5 = ' + got.slice(2).join('/') + ' s; history pushed Direct to L1; reset after success';
  });

  t('Lockout and its countdown survive a page refresh', async function () {
    var r = rig();
    await r.gate.injectFailure(3); await r.gate.injectFailure(3); await r.gate.injectFailure(3);
    var before = r.gate.lockedFor('sindhuja');
    // "refresh": brand new Gate instance on the same persisted storage
    var g2 = BC.createGate({ storage: r.storage, config: function () { return r.cfg; }, now: function () { return r.clock.t; }, audit: r.audit });
    var after = g2.lockedFor('sindhuja');
    var res = await g2.start(reading('sindhuja', 100, -40));
    assert(before === 30 && after === 30 && res.status === 'lockout', 'lockout lost on reload');
    // abandoned challenge cannot be reset by refreshing either
    var r3 = rig();
    var ch = await r3.gate.start(reading('roshini', AT.L2[0], AT.L2[1]));
    var g3 = BC.createGate({ storage: r3.storage, config: function () { return r3.cfg; }, now: function () { return r3.clock.t; }, audit: r3.audit });
    r3.clock.t += 61000;
    await g3.sweep();
    assert(g3.listAccounts()[0].fails === 1, 'expired challenge after reload must count as failure');
    return 'reloaded Gate still locked (' + after + ' s) and refuses start; pending challenge expired after reload counted';
  });

  t('Revoked account is denied before any challenge', async function () {
    var r = rig();
    await r.gate.revoke('sindhuja');
    var res = await r.gate.start(reading('sindhuja', 100, -60));
    assert(res.status === 'denied', 'expected denied');
    var rows = await r.audit.all();
    assert(!rows.some(function (e) { return e.status === 'CHALLENGE'; }), 'a challenge was created');
    var unk = await r.gate.start(reading(null, 100, -40));
    assert(unk.status === 'denied', 'unknown finger must be denied');
    var low = await r.gate.start(reading('roshini', 30, -40));
    assert(low.status === 'denied' && r.gate.listAccounts()[0].fails === 1, '30% must be denied and counted');
    return 'revoked: ' + res.reason + '; unknown finger denied; 30% denied and counted';
  });

  t('A release blob from an earlier session cannot be unwrapped in a new one', async function () {
    var r = rig();
    var ch1 = await r.gate.start(reading('roshini', AT.L2[0], AT.L2[1]));
    var c1 = await BC.otp.l2(SECRETS.roshini, ch1.requestNumber);
    var g1 = await r.gate.verify(ch1.sid, [c1]);
    var ch2 = await r.gate.start(reading('roshini', AT.L2[0], AT.L2[1]));
    var c2 = await BC.otp.l2(SECRETS.roshini, ch2.requestNumber);
    await r.gate.verify(ch2.sid, [c2]);
    var fails = 0;
    async function mustFail(rel, codes, ctx) { try { await BC.release.unwrap(rel, codes, ctx); } catch (e) { fails++; } }
    await mustFail(g1.release, [c2], ctxOf(ch2));                         // old blob, new session
    await mustFail(g1.release, [c1], ctxOf(ch2));                         // old blob + old codes, new session
    await mustFail(g1.release, [c1], { sid: ch1.sid, level: 'L1', accountId: 'roshini', approverId: '' }); // other level
    await mustFail(g1.release, ['000000'], ctxOf(ch1));                   // wrong codes
    assert(fails === 4, 'only ' + fails + '/4 unwraps failed');
    await BC.release.unwrap(g1.release, [c1], ctxOf(ch1));                // control: its own session works
    return 'old blob refused in new session, at another level and with other codes (4/4); own session ok';
  });

  t('Vault floor raises the level and is enforced by the released key', async function () {
    var r = rig();
    var ch = await r.gate.start(reading('roshini', 100, -40), { floor: 2 });
    assert(ch.status === 'challenge' && ch.level === 'L2' && ch.riskLevel === 'DIRECT', 'floor L2 should force L2');
    var code = await BC.otp.l2(SECRETS.roshini, ch.requestNumber);
    var g = await r.gate.verify(ch.sid, [code]);
    var k2 = await BC.release.unwrap(g.release, [code], ctxOf(ch));
    var d = await r.gate.start(reading('roshini', 100, -40));            // Direct, floor 0
    var k0 = await BC.release.unwrap(d.release, [], { sid: d.sid, level: 'DIRECT', accountId: 'roshini', approverId: '' });
    assert(U.toHex(k0) !== U.toHex(k2), 'floor keys must differ');
    var blob = await BC.vault.seal([{ name: 'x', type: 'text/plain', bytes: U.utf8('floor') }], k2, '', { floor: 2 });
    assert(BC.vault.parseHeader(blob).floor === 2, 'floor not stored in header');
    var tampered = blob.slice(); tampered[8] = 0x01;                          // attacker lowers the floor
    var err = null;
    try { await BC.vault.unseal(tampered, k0, ''); } catch (e) { err = e; }
    assert(err && err.code === 'KEY', 'lowered floor + Direct key must not open the vault');
    return 'Direct-level risk forced to L2; floor in header; lowering it and using a Direct key fails';
  });

  /* ---------------- Vault ---------------- */
  t('Vault: wrong passphrase and wrong key give the key error', async function () {
    var key = U.randomBytes(32);
    var blob = await BC.vault.seal([{ name: 'n.txt', type: 'text/plain', bytes: U.utf8('secret') }], key, 'pass');
    var errs = [];
    try { await BC.vault.unseal(blob, key, 'nope'); } catch (e) { errs.push(e.message); }
    try { await BC.vault.unseal(blob, U.randomBytes(32), 'pass'); } catch (e) { errs.push(e.message); }
    assert(errs.length === 2 && errs.every(function (m) { return m === BC.vault.MSG_KEY; }), 'got ' + errs.join(' | '));
    var a = await BC.vault.seal([{ name: 'n.txt', type: 'text/plain', bytes: U.utf8('secret') }], key, 'pass');
    assert(U.toHex(a.slice(13, 29)) !== U.toHex(blob.slice(13, 29)) && U.toHex(a.slice(89, 101)) !== U.toHex(blob.slice(89, 101)),
      'salt/IV reused');
    return '"' + BC.vault.MSG_KEY + '"; fresh salt and IVs on every seal';
  });

  t('Flipping any single vault byte gives an integrity failure logged as TAMPER_DETECTED', async function (env) {
    var key = U.randomBytes(32);
    var audit = BC.createAudit({ backend: 'memory' });
    var blob = await BC.vault.seal([
      { name: 'note.txt', type: 'text/plain', bytes: U.utf8('confidential note') },
      { name: 'data.bin', type: 'application/octet-stream', bytes: U.randomBytes(4096) }
    ], key, '');
    var positions = [];
    if (env.full) for (var p = 0; p < BC.vault.HEADER_LEN; p++) positions.push(p);
    else positions = [0, 7, 8, 9, 12, 13, 28, 29, 40, 41, 88, 89, 100];
    var body = blob.length - BC.vault.HEADER_LEN;
    [0, 1, Math.floor(body / 2), body - 17, body - 16, body - 1].forEach(function (o) { positions.push(BC.vault.HEADER_LEN + o); });
    for (var j = 0; j < 4; j++) positions.push(BC.vault.HEADER_LEN + Math.floor(Math.random() * body));
    var kinds = {};
    for (var i = 0; i < positions.length; i++) {
      var tb = blob.slice();
      tb[positions[i]] ^= 1 << (i % 8);
      var err = null;
      try { await BC.vault.unseal(tb, key, ''); } catch (e) { err = e; }
      assert(err, 'flip at byte ' + positions[i] + ' was NOT detected');
      kinds[err.code] = (kinds[err.code] || 0) + 1;
      await audit.append({ status: 'TAMPER_DETECTED', reason: 'byte ' + positions[i] + ': ' + err.message });
      if (env.yield) await U.yieldUI();
    }
    var rows = await audit.all();
    assert(rows.length === positions.length && rows.every(function (e) { return e.status === 'TAMPER_DETECTED'; }), 'audit missing');
    return positions.length + ' flips (' + (env.full ? 'all 101 header bytes' : '13 header bytes') + ' + body/tag) all detected: ' +
      Object.keys(kinds).map(function (k) { return k + '=' + kinds[k]; }).join(', ');
  }, { heavy: true });

  /* ---------------- Audit ---------------- */
  t('Audit chain verifies, then fails after an edited CSV row is re-imported', async function () {
    var r = rig();
    await r.gate.start(reading('roshini', 100, -40));
    var ch = await r.gate.start(reading('sindhuja', 85, -75));
    await r.gate.verify(ch.sid, ['000000']);
    await r.audit.append({ status: 'SEAL', reason: 'commas, "quotes" and\nnewlines survive CSV' });
    var v1 = await r.audit.verify();
    assert(v1.ok, 'fresh chain should verify');
    var csv = await r.audit.exportCSV();
    await r.audit.importText(csv);
    var v2 = await r.audit.verify();
    assert(v2.ok, 'unedited CSV round trip should verify: ' + JSON.stringify(v2));
    var json = await r.audit.exportJSON();
    await r.audit.importText(json);
    assert((await r.audit.verify()).ok, 'JSON round trip should verify');
    // edit row 2: matchScore 85 -> 99
    var lines = csv.split('\n');
    var cols = BC.auditInternals.parseCSV(lines[0])[0];
    var row = BC.auditInternals.parseCSV(lines[2])[0];
    row[cols.indexOf('matchScore')] = '99';
    lines[2] = row.map(function (c) { return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',');
    await r.audit.importText(lines.join('\n'));
    var v3 = await r.audit.verify();
    assert(!v3.ok && v3.brokenAt === 2, 'edited chain should break at entry 2, got ' + JSON.stringify(v3));
    return v1.count + ' entries verify; CSV/JSON round trip verifies; edited row -> broken at entry #' + v3.brokenAt;
  });

  /* ---------------- Large file ---------------- */
  t('A 50 MB file seals and unseals without freezing the UI', async function (env) {
    var size = 50 * 1024 * 1024;
    var data = new Uint8Array(size);
    for (var i = 0; i < size; i += 65536) crypto.getRandomValues(data.subarray(i, Math.min(size, i + 65536)));
    var probe = U.toHex(data.subarray(size - 32));
    var key = U.randomBytes(32);
    var maxGap = 0, last = performance.now(), timer = setInterval(function () {
      var n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n;
    }, 20);
    var t0 = performance.now();
    var blob = await BC.vault.seal([{ name: 'big.bin', type: 'application/octet-stream', bytes: data }], key, '');
    var t1 = performance.now();
    var out = await BC.vault.unseal(blob, key, '');
    var t2 = performance.now();
    clearInterval(timer);
    assert(out.files[0].size === size && U.toHex(out.files[0].bytes.subarray(size - 32)) === probe, 'content mismatch');
    U.wipe(out.plaintext);
    var gapNote = 'longest main-thread stall ' + Math.round(maxGap) + ' ms';
    if (env.browser) assert(maxGap < 1500, 'UI froze: ' + gapNote);
    return 'seal ' + Math.round(t1 - t0) + ' ms, unseal ' + Math.round(t2 - t1) + ' ms, ' + gapNote;
  }, { big: true });

  async function run(env) {
    env = env || {};
    var results = [];
    for (var i = 0; i < tests.length; i++) {
      var x = tests[i];
      if (x.big && env.skipBig) { results.push({ name: x.name, pass: null, detail: 'skipped (run with the 50 MB option)' }); continue; }
      var t0 = Date.now();
      try {
        var d = await x.fn(env);
        results.push({ name: x.name, pass: true, detail: d || '', ms: Date.now() - t0 });
      } catch (e) {
        results.push({ name: x.name, pass: false, detail: e.message, ms: Date.now() - t0 });
      }
      if (env.onResult) env.onResult(results[results.length - 1], i, tests.length);
      await U.yieldUI();
    }
    return results;
  }

  BC.selfTests = { run: run, count: function () { return tests.length; }, SECRETS: SECRETS };
})(window.BC = window.BC || {});
