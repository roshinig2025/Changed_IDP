/* Bio-Crypt Vault: the Gate.
 *
 * SIMULATION ONLY; becomes ESP32 firmware later.
 *
 * The Gate is the only component that decides. It owns the accounts and their
 * OTP secrets, the challenge sessions (tries, windows), failure counters,
 * lockouts and the 256-bit gate secret. Its state is persisted (localStorage in
 * the browser) so lockouts survive refreshes and vaults can be reopened later.
 *
 * API (same messages the ESP32 will implement):
 *   start(readings, {floor})            -> challenge | denied | lockout | granted
 *   verify(sessionId, codes, approverId)-> granted | retry | denied
 */
(function (BC) {
  'use strict';
  var U = BC.util, R = BC.risk, O = BC.otp;

  var STATE_KEY = 'bc.gate.state.v1';
  var SESSION_KEEP_MS = 10 * 60 * 1000;

  function memoryStorage() {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }
    };
  }

  var DEMO_ACCOUNTS = [
    { id: 'roshini', name: 'Roshini', fingerprintIds: [1, 2], canApprove: true },
    { id: 'sindhuja', name: 'Sindhuja', fingerprintIds: [3, 4], canApprove: true },
    { id: 'aradhanaa', name: 'Aradhanaa', fingerprintIds: [5, 6], canApprove: false }
  ];

  function createGate(opts) {
    opts = opts || {};
    var storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : memoryStorage());
    var cfgOf = opts.config || function () { return BC.config; };
    var now = opts.now || function () { return Date.now(); };
    var audit = opts.audit || { append: function () { return Promise.resolve(); } };
    var source = opts.source || 'simulated';
    var listeners = [];
    var queue = Promise.resolve();
    var state;

    /* ---------- persistence ---------- */
    function load() {
      var raw = storage.getItem(STATE_KEY);
      if (raw) {
        try { state = JSON.parse(raw); } catch (e) { state = null; }
      }
      if (!state || state.version !== 1) {
        state = {
          version: 1,
          note: 'SIMULATION ONLY; becomes ESP32 firmware later',
          gateSecret: U.randomHex(32),
          accounts: {},
          sessions: {},
          nextFingerprintId: 7,
          createdAt: new Date(now()).toISOString()
        };
        DEMO_ACCOUNTS.forEach(function (a) {
          var seeded = opts.seedSecrets && opts.seedSecrets[a.id];
          state.accounts[a.id] = newAccount(a.id, a.name, a.fingerprintIds, a.canApprove, seeded);
        });
        save();
      }
    }
    function save() {
      storage.setItem(STATE_KEY, JSON.stringify(state));
      listeners.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    }
    function newAccount(id, name, fps, canApprove, secret) {
      return {
        id: id, name: name, fingerprintIds: fps.slice(), secret: secret || U.randomHex(32),
        canApprove: !!canApprove, active: true, fails: 0, lockUntil: 0, usedSteps: [],
        pairingShownAt: null, createdAt: new Date(now()).toISOString()
      };
    }

    /* Serialise every state-changing operation. */
    function serial(fn) {
      var p = queue.then(fn, fn);
      queue = p.catch(function () {});
      return p;
    }

    /* ---------- helpers ---------- */
    function cfg() { return cfgOf(); }
    function pub(a) {
      if (!a) return null;
      return { id: a.id, name: a.name, fingerprintIds: a.fingerprintIds.slice(), canApprove: a.canApprove,
        active: a.active, fails: a.fails, lockUntil: a.lockUntil, pairingShownAt: a.pairingShownAt };
    }
    function byFingerprint(fp) {
      if (fp === null || fp === undefined) return null;
      var ids = Object.keys(state.accounts);
      for (var i = 0; i < ids.length; i++) {
        if (state.accounts[ids[i]].fingerprintIds.indexOf(Number(fp)) >= 0) return state.accounts[ids[i]];
      }
      return null;
    }
    function lockedForSec(a) { return Math.max(0, (a.lockUntil - now()) / 1000); }

    function registerFailure(a, hardSec) {
      var c = cfg().lockout;
      a.fails += 1;
      var dur = 0;
      if (a.fails >= c.afterFails) dur = Math.min(c.capSec, c.baseSec * Math.pow(2, a.fails - c.afterFails));
      if (hardSec) dur = Math.max(dur, hardSec);
      if (dur > 0) a.lockUntil = Math.max(a.lockUntil, now() + dur * 1000);
      return dur;
    }
    function registerSuccess(a) { a.fails = 0; a.lockUntil = 0; }

    function entry(base, extra) {
      var e = {
        sessionId: null, timestamp: new Date(now()).toISOString(), source: source,
        accountId: null, approverId: null, fingerprintId: null, matchScore: null, rssi: null,
        riskScore: null, breakdown: null, level: null, mechanism: null, triesUsed: null,
        otpResult: null, status: null, reason: null
      };
      [base, extra].forEach(function (o) { if (o) Object.keys(o).forEach(function (k) { e[k] = o[k]; }); });
      return e;
    }
    function sessionBase(s) {
      return { sessionId: s.sid, accountId: s.accountId, fingerprintId: s.readings.fingerprintId,
        matchScore: s.readings.matchScore, rssi: s.readings.rssi, riskScore: s.risk.score,
        breakdown: s.risk.breakdown, level: s.level, mechanism: R.MECHANISM[s.level], triesUsed: s.triesUsed,
        source: s.readings.source || source };
    }
    function lockText(a) {
      var l = lockedForSec(a);
      return l > 0 ? '; account locked for ' + Math.ceil(l) + ' s' : '';
    }

    async function makeRelease(s, codes, approverId) {
      var fk = await BC.release.floorKey(U.fromHex(state.gateSecret), s.floor);
      var rel = await BC.release.wrap(fk, codes, { sid: s.sid, level: s.level, accountId: s.accountId, approverId: approverId || '' });
      U.wipe(fk);
      return rel;
    }

    async function failSession(s, a, why) {
      s.status = why === 'expired' ? 'expired' : 'failed';
      s.closedAt = now();
      var alert = s.level === 'L3';
      registerFailure(a, alert ? cfg().otp.L3.alertLockoutSec : 0);
      save();
      var reason = (why === 'expired' ? 'Challenge expired (counted as failure)'
        : why === 'abandoned' ? 'Challenge abandoned by a new attempt (counted as failure)'
        : 'No tries left') + (alert ? '; dual-control failure, hard lockout' : '') + lockText(a);
      await audit.append(entry(sessionBase(s), { otpResult: why === 'expired' ? 'EXPIRED' : 'FAIL',
        status: alert ? 'ALERT' : 'DENIED', reason: reason }));
      return reason;
    }

    async function sweepInner() {
      var t = now(), changed = false;
      var sids = Object.keys(state.sessions);
      for (var i = 0; i < sids.length; i++) {
        var s = state.sessions[sids[i]];
        if (s.status === 'pending' && t > s.expiresAt) {
          await failSession(s, state.accounts[s.accountId], 'expired');
          changed = true;
        } else if (s.status !== 'pending' && t - (s.closedAt || s.createdAt) > SESSION_KEEP_MS) {
          delete state.sessions[sids[i]];
          changed = true;
        }
      }
      if (changed) save();
    }

    function challengeView(s) {
      var a = state.accounts[s.accountId];
      var c = {
        status: 'challenge', sid: s.sid, accountId: s.accountId, accountName: a.name,
        level: s.level, riskLevel: s.riskLevel, floor: s.floor, mechanism: R.MECHANISM[s.level],
        requestNumber: s.requestNumber || null, triesLeft: s.maxTries - s.triesUsed, maxTries: s.maxTries,
        windowSec: s.windowSec, expiresAt: s.expiresAt, risk: s.risk
      };
      if (s.level === 'L3') {
        c.approvers = Object.keys(state.accounts).map(function (id) {
          var x = state.accounts[id];
          return { id: x.id, name: x.name, canApprove: x.canApprove, active: x.active, isOwner: x.id === a.id };
        });
      }
      return c;
    }

    /* ---------- start ---------- */
    async function startInner(readings, o) {
      o = o || {};
      readings = {
        fingerprintId: readings.fingerprintId === undefined ? null : readings.fingerprintId,
        matchScore: Number(readings.matchScore), rssi: readings.rssi === undefined ? null : readings.rssi,
        source: readings.source || source
      };
      var floor = Math.max(0, Math.min(3, o.floor | 0));
      await sweepInner();
      var rbase = { fingerprintId: readings.fingerprintId, matchScore: readings.matchScore, rssi: readings.rssi, source: readings.source };

      var a = byFingerprint(readings.fingerprintId);
      if (!a || !a.active) {
        var why = !a ? 'Unknown or unregistered fingerprint' : 'Account ' + a.name + ' is revoked';
        await audit.append(entry(rbase, { accountId: a ? a.id : null, status: 'DENIED', otpResult: 'NONE',
          reason: why + ': denied before any challenge' }));
        return { status: 'denied', reason: why + ': denied before any challenge' };
      }
      rbase.accountId = a.id;

      // A still-pending challenge for this account is abandoned: counts as a failure.
      var sids = Object.keys(state.sessions);
      for (var i = 0; i < sids.length; i++) {
        var p = state.sessions[sids[i]];
        if (p.accountId === a.id && p.status === 'pending') await failSession(p, a, 'abandoned');
      }

      var lf = lockedForSec(a);
      if (lf > 0) {
        await audit.append(entry(rbase, { status: 'LOCKOUT', otpResult: 'NONE',
          reason: 'Account locked out; retry in ' + Math.ceil(lf) + ' s' }));
        return { status: 'lockout', accountId: a.id, accountName: a.name, retry_in: Math.ceil(lf), lockUntil: a.lockUntil,
          reason: 'Account ' + a.name + ' is locked out' };
      }

      var risk = R.evaluate({ matchScore: readings.matchScore, rssi: readings.rssi, recentFails: a.fails,
        registered: true, lockedOutFor: 0 }, cfg());
      if (risk.status === 'denied') {
        registerFailure(a, 0);
        save();
        var r = risk.reasons[0] + lockText(a);
        await audit.append(entry(rbase, { status: 'DENIED', otpResult: 'NONE', reason: r }));
        return { status: 'denied', reason: r, accountId: a.id, risk: risk };
      }

      var level = R.maxLevel(risk.level, R.LEVELS[floor]);
      var reasons = risk.reasons.slice();
      if (level !== risk.level) reasons.push('Vault floor ' + R.LEVELS[floor] + ' raised the level from ' + risk.level);
      risk = { status: risk.status, score: risk.score, level: risk.level, breakdown: risk.breakdown, reasons: reasons };

      var sid = U.randomHex(8);
      var s = { sid: sid, accountId: a.id, readings: readings, risk: risk, riskLevel: risk.level, level: level,
        floor: floor, createdAt: now(), triesUsed: 0, status: 'pending' };

      if (level === 'DIRECT') {
        registerSuccess(a);
        s.status = 'granted'; s.closedAt = now(); s.maxTries = 0; s.windowSec = 0; s.expiresAt = now();
        state.sessions[sid] = s;
        save();
        var rel = await makeRelease(s, [], '');
        await audit.append(entry(sessionBase(s), { otpResult: 'NOT_REQUIRED', status: 'GRANTED',
          reason: 'Direct: fingerprint only (risk ' + risk.score + ')' }));
        return { status: 'granted', sid: sid, level: level, accountId: a.id, accountName: a.name, approverId: '',
          floor: floor, risk: risk, release: rel, mechanism: R.MECHANISM.DIRECT };
      }

      var lc = cfg().otp[level];
      s.maxTries = lc.tries; s.windowSec = lc.windowSec; s.expiresAt = now() + lc.windowSec * 1000;
      if (level === 'L2' || level === 'L3') s.requestNumber = U.randomDigits(8);
      state.sessions[sid] = s;
      save();
      await audit.append(entry(sessionBase(s), { status: 'CHALLENGE', otpResult: 'PENDING',
        reason: level + ' challenge issued (' + lc.tries + ' tries, ' + lc.windowSec + ' s window)' }));
      return challengeView(s);
    }

    /* ---------- verify ---------- */
    async function verifyInner(sid, codes, approverId) {
      await sweepInner();
      var s = state.sessions[sid];
      if (!s) return { status: 'denied', reason: 'Unknown or finished session' };
      if (s.status === 'expired') return { status: 'denied', reason: 'Challenge expired (counted as failure)' };
      if (s.status !== 'pending') return { status: 'denied', reason: 'Session already closed' };
      var a = state.accounts[s.accountId];
      if (!a.active) {
        var rr = await failSession(s, a, 'failed');
        return { status: 'denied', reason: 'Account revoked during challenge; ' + rr };
      }
      if (now() > s.expiresAt) {
        var re = await failSession(s, a, 'expired');
        return { status: 'denied', reason: re, lockUntil: a.lockUntil, alert: s.level === 'L3' };
      }

      codes = (codes || []).map(O.normalize);
      var ok = false, matchedStep = null, detail = 'Wrong code';
      approverId = s.level === 'L3' ? (approverId || '') : '';

      if (s.level === 'L1') {
        var step = O.stepAt(now() / 1000, cfg().otp.stepSeconds);
        var cands = [step, step - 1];
        var hits = [];
        for (var i = 0; i < cands.length; i++) {
          var exp = await O.l1(a.secret, cands[i]);
          var eq = U.ctEqual(codes[0] || '', exp);
          var used = a.usedSteps.indexOf(cands[i]) >= 0;
          hits.push(eq && !used);
          if (eq && used) detail = 'Code already used (replay rejected)';
        }
        if (hits[0]) matchedStep = cands[0]; else if (hits[1]) matchedStep = cands[1];
        ok = matchedStep !== null;
      } else if (s.level === 'L2') {
        var exp2 = await O.l2(a.secret, s.requestNumber);
        ok = U.ctEqual(codes[0] || '', exp2);
      } else if (s.level === 'L3') {
        var ap = state.accounts[approverId];
        var validAp = !!(ap && ap.active && ap.canApprove && ap.id !== a.id);
        if (!ap) detail = 'Approver not selected or unknown';
        else if (ap.id === a.id) detail = 'Approver cannot be the owner';
        else if (!ap.canApprove) detail = 'Approver ' + ap.name + ' is not allowed to approve';
        else if (!ap.active) detail = 'Approver ' + ap.name + ' is revoked';
        else detail = 'Owner or approver code wrong';
        var apSecret = validAp ? ap.secret : U.randomHex(32);   // dummy keeps timing uniform
        var eo = await O.l3(a.secret, s.requestNumber, 'owner');
        var ea = await O.l3(apSecret, s.requestNumber, 'approver');
        var okO = U.ctEqual(codes[0] || '', eo);
        var okA = U.ctEqual(codes[1] || '', ea);
        ok = !!((okO ? 1 : 0) & (okA ? 1 : 0) & (validAp ? 1 : 0));   // no early exit
      }

      s.triesUsed += 1;
      if (ok) {
        registerSuccess(a);
        if (matchedStep !== null) {
          a.usedSteps.push(matchedStep);
          if (a.usedSteps.length > 20) a.usedSteps = a.usedSteps.slice(-20);
        }
        s.status = 'granted'; s.closedAt = now();
        save();
        var rel = await makeRelease(s, codes, approverId);
        await audit.append(entry(sessionBase(s), { approverId: approverId || null, otpResult: 'PASS',
          status: 'GRANTED', reason: s.level + ' verified' + (approverId ? ' with approver ' + state.accounts[approverId].name : '') }));
        return { status: 'granted', sid: s.sid, level: s.level, accountId: a.id, accountName: a.name,
          approverId: approverId, floor: s.floor, risk: s.risk, release: rel };
      }

      var left = s.maxTries - s.triesUsed;
      if (left > 0) {
        save();
        await audit.append(entry(sessionBase(s), { approverId: approverId || null, otpResult: 'FAIL', status: 'RETRY',
          reason: detail + '; ' + left + ' tr' + (left === 1 ? 'y' : 'ies') + ' left' }));
        return { status: 'retry', triesLeft: left, reason: detail };
      }
      s.status = 'failed'; s.closedAt = now();
      var alert = s.level === 'L3';
      registerFailure(a, alert ? cfg().otp.L3.alertLockoutSec : 0);
      save();
      var reason = detail + '; no tries left' + (alert ? '; dual-control failure, hard lockout' : '') + lockText(a);
      await audit.append(entry(sessionBase(s), { approverId: approverId || null, otpResult: 'FAIL',
        status: alert ? 'ALERT' : 'DENIED', reason: reason }));
      return { status: 'denied', reason: reason, lockUntil: a.lockUntil, alert: alert };
    }

    /* ---------- account management (simulation admin) ---------- */
    function slug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'user'; }
    function pairingString(a) { return 'BCPAIR1:' + a.id + ':' + U.toBase32(U.fromHex(a.secret)); }

    async function enrollInner(name, canApprove) {
      name = String(name || '').trim();
      if (!name) throw new Error('Name required');
      var id = slug(name), n = 2;
      while (state.accounts[id]) id = slug(name) + (n++);
      var fps = [state.nextFingerprintId++, state.nextFingerprintId++];
      var a = newAccount(id, name, fps, canApprove);
      a.pairingShownAt = new Date(now()).toISOString();
      state.accounts[id] = a;
      save();
      await audit.append(entry({ accountId: id }, { status: 'ADMIN', reason: 'Account enrolled (fingerprints ' + fps.join(', ') + ', approver: ' + !!canApprove + ')' }));
      return { account: pub(a), pairing: pairingString(a), hex: a.secret };
    }

    async function setActiveInner(id, active) {
      var a = state.accounts[id];
      if (!a) throw new Error('No such account');
      a.active = !!active;
      save();
      await audit.append(entry({ accountId: id }, { status: 'ADMIN', reason: active ? 'Account re-activated' : 'Account revoked' }));
      return pub(a);
    }

    async function revealPairingInner(id, force) {
      var a = state.accounts[id];
      if (!a) throw new Error('No such account');
      var already = a.pairingShownAt;
      if (already && !force) return { alreadyShownAt: already };
      a.pairingShownAt = new Date(now()).toISOString();
      save();
      await audit.append(entry({ accountId: id }, { status: 'ADMIN',
        reason: already ? 'Pairing string re-displayed (simulation override)' : 'Pairing string displayed' }));
      return { pairing: pairingString(a), hex: a.secret };
    }

    async function injectFailureInner(fp) {
      var a = byFingerprint(fp);
      if (!a) {
        await audit.append(entry({ fingerprintId: fp }, { status: 'DENIED', reason: 'Injected failed attempt for unknown finger' }));
        return null;
      }
      registerFailure(a, 0);
      save();
      await audit.append(entry({ accountId: a.id, fingerprintId: fp, source: 'simulated' }, { status: 'DENIED', otpResult: 'NONE',
        reason: 'Injected failed attempt (simulator)' + lockText(a) }));
      return pub(a);
    }

    async function adminUnlockInner(id) {
      var a = state.accounts[id];
      if (!a) throw new Error('No such account');
      a.fails = 0; a.lockUntil = 0;
      save();
      await audit.append(entry({ accountId: id }, { status: 'ADMIN', reason: 'Lockout and failure count cleared by admin (simulation)' }));
      return pub(a);
    }

    load();

    var api = {
      start: function (readings, o) { return serial(function () { return startInner(readings, o); }); },
      verify: function (sid, codes, approverId) { return serial(function () { return verifyInner(sid, codes, approverId); }); },
      sweep: function () { return serial(sweepInner); },
      session: function (sid) { var s = state.sessions[sid]; return s && s.status === 'pending' ? challengeView(s) : null; },
      listAccounts: function () { return Object.keys(state.accounts).map(function (k) { return pub(state.accounts[k]); }); },
      accountByFingerprint: function (fp) { return pub(byFingerprint(fp)); },
      lockedFor: function (id) { var a = state.accounts[id]; return a ? lockedForSec(a) : 0; },
      enroll: function (name, canApprove) { return serial(function () { return enrollInner(name, canApprove); }); },
      revoke: function (id) { return serial(function () { return setActiveInner(id, false); }); },
      reactivate: function (id) { return serial(function () { return setActiveInner(id, true); }); },
      revealPairing: function (id, force) { return serial(function () { return revealPairingInner(id, force); }); },
      injectFailure: function (fp) { return serial(function () { return injectFailureInner(fp); }); },
      adminUnlock: function (id) { return serial(function () { return adminUnlockInner(id); }); },
      factoryReset: function () {
        return serial(async function () {
          storage.removeItem(STATE_KEY); state = null; load();
          await audit.append(entry({}, { status: 'ADMIN', reason: 'Gate factory reset: new gate secret and account secrets' }));
        });
      },
      onChange: function (fn) { listeners.push(fn); },
      reload: function () { load(); },
      STATE_KEY: STATE_KEY
    };
    if (opts.autoSweepMs) setInterval(function () { api.sweep(); }, opts.autoSweepMs);
    return api;
  }

  BC.createGate = createGate;
  BC.memoryStorage = memoryStorage;
  BC.DEMO_ACCOUNTS = DEMO_ACCOUNTS;
})(window.BC = window.BC || {});
