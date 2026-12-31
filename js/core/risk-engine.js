/* Bio-Crypt Vault: Risk engine. A pure function: same inputs, same output, no state.
 *   evaluate({ matchScore, rssi, recentFails, registered, lockedOutFor }, cfg)
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  var LEVELS = ['DIRECT', 'L1', 'L2', 'L3'];
  var LEVEL_NUM = { DIRECT: 0, L1: 1, L2: 2, L3: 3 };
  var MECHANISM = {
    DIRECT: 'Fingerprint only (no OTP)',
    L1: 'Account TOTP: 30 s time step, current or previous step accepted',
    L2: 'Challenge-bound OTP: response to an 8-digit request number',
    L3: 'Dual-control OTP: owner and approver each answer the request number'
  };

  function rssiBand(rssi, cfg) {
    if (rssi === null || rssi === undefined) return 'not found';
    if (rssi > cfg.risk.rssiLabels.near) return 'near';
    if (rssi >= cfg.risk.rssiLabels.far) return 'moderate';
    return 'far';
  }

  function levelFor(score, cfg) {
    var b = cfg.risk.bands;
    var lvl;
    if (score <= b.directMax) lvl = 'DIRECT';
    else if (score <= b.l1Max) lvl = 'L1';
    else if (score <= b.l2Max) lvl = 'L2';
    else lvl = 'L3';
    if (lvl === 'DIRECT' && !cfg.risk.directEnabled) lvl = 'L1';
    return lvl;
  }

  function evaluate(input, cfg) {
    cfg = cfg || BC.config;
    var w = cfg.risk.weights;
    var reasons = [];

    if (input.registered === false) {
      return { status: 'denied', score: null, level: null, breakdown: null,
        reasons: ['Unknown or unregistered fingerprint: denied before any challenge'] };
    }
    if (input.lockedOutFor > 0) {
      return { status: 'lockout', score: null, level: null, breakdown: null,
        retry_in: Math.ceil(input.lockedOutFor),
        reasons: ['Account locked out: retry in ' + Math.ceil(input.lockedOutFor) + ' s'] };
    }
    var ms = Number(input.matchScore);
    if (!(ms >= cfg.risk.minMatchScore)) {
      return { status: 'denied', score: null, level: null, breakdown: null,
        reasons: ['Match ' + ms + '% is below the ' + cfg.risk.minMatchScore + '% minimum: denied, counted as a failure'] };
    }

    var biometric = U.round2(w.biometric * (1 - ms / 100));
    var rssi = input.rssi;
    var proximity = (rssi === null || rssi === undefined)
      ? w.proximity
      : U.round2(w.proximity * U.clamp((cfg.risk.rssiNear - rssi) / cfg.risk.rssiSpan, 0, 1));
    var fails = Math.max(0, input.recentFails | 0);
    var history = Math.min(w.historyCap, w.historyPerFail * fails);
    var score = U.round2(biometric + proximity + history);

    reasons.push('Match ' + ms + '% (+' + biometric + ' risk)');
    if (rssi === null || rssi === undefined) reasons.push('Hotspot not found (+' + proximity + ' risk)');
    else reasons.push('Hotspot ' + rssi + ' dBm, ' + rssiBand(rssi, cfg) + ' (+' + proximity + ' risk)');
    reasons.push(fails === 0 ? 'No recent failures (+0 risk)'
      : fails + ' recent failure' + (fails > 1 ? 's' : '') + ' (+' + history + ' risk)');

    var level = levelFor(score, cfg);
    if (level === 'L1' && score <= cfg.risk.bands.directMax) reasons.push('Direct access disabled in settings: Direct band merged into L1');
    return {
      status: 'ok', score: score, level: level,
      breakdown: { biometric: biometric, proximity: proximity, history: history },
      reasons: reasons
    };
  }

  function maxLevel(a, b) { return LEVEL_NUM[a] >= LEVEL_NUM[b] ? a : b; }

  BC.risk = {
    LEVELS: LEVELS, LEVEL_NUM: LEVEL_NUM, MECHANISM: MECHANISM,
    evaluate: evaluate, levelFor: levelFor, rssiBand: rssiBand, maxLevel: maxLevel
  };
})(window.BC = window.BC || {});
