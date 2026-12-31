/* Bio-Crypt Vault: configuration.
 * Every tunable number lives here. The Settings panel edits a copy and
 * stores overrides in localStorage ("bc.config.overrides.v1").
 */
(function (BC) {
  'use strict';

  var DEFAULTS = {
    risk: {
      weights: { biometric: 50, proximity: 35, historyPerFail: 5, historyCap: 15 },
      minMatchScore: 40,          // below this: hard deny, no OTP
      rssiNear: -40,              // proximity risk = 0 at or above this
      rssiSpan: 50,               // proximity risk maxes out at rssiNear - rssiSpan (-90)
      bands: { directMax: 5, l1Max: 30, l2Max: 70 },  // 0-5 Direct, 6-30 L1, 31-70 L2, 71-100 L3
      directEnabled: true,        // if false the Direct band merges into L1
      rssiLabels: { near: -55, far: -75 } // display only: near > -55, moderate -55..-75, far < -75
    },
    otp: {
      digits: 6,
      stepSeconds: 30,
      L1: { tries: 3, windowSec: 120 },
      L2: { tries: 2, windowSec: 60 },
      L3: { tries: 1, windowSec: 45, alertLockoutSec: 600 }
    },
    lockout: {
      afterFails: 3,              // first lockout after this many consecutive failures
      baseSec: 30,                // 30, 60, 120 ... doubling
      capSec: 3600
    },
    vault: {
      pbkdf2Iterations: 600000,   // minimum accepted when opening is also 600000
      maxIterations: 5000000,     // headers claiming more are rejected as modified
      maxFileBytes: 110 * 1024 * 1024
    },
    session: {
      timeoutSec: 300             // inactivity auto-lock of decrypted data
    }
  };

  var KEY = 'bc.config.overrides.v1';

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function deepMerge(base, over) {
    if (!over || typeof over !== 'object') return base;
    Object.keys(over).forEach(function (k) {
      if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) &&
          base[k] && typeof base[k] === 'object') {
        deepMerge(base[k], over[k]);
      } else if (k in base) {
        base[k] = over[k];
      }
    });
    return base;
  }

  function load() {
    var cfg = clone(DEFAULTS);
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(KEY);
        if (raw) deepMerge(cfg, JSON.parse(raw));
      }
    } catch (e) { /* ignore broken overrides */ }
    if (cfg.vault.pbkdf2Iterations < 600000) cfg.vault.pbkdf2Iterations = 600000;
    return cfg;
  }

  BC.CONFIG_DEFAULTS = DEFAULTS;
  BC.config = load();
  BC.configStore = {
    save: function (cfg) {
      if (cfg.vault.pbkdf2Iterations < 600000) cfg.vault.pbkdf2Iterations = 600000;
      localStorage.setItem(KEY, JSON.stringify(cfg));
      BC.config = load();
      return BC.config;
    },
    reset: function () {
      localStorage.removeItem(KEY);
      BC.config = load();
      return BC.config;
    },
    clone: clone
  };
})(window.BC = window.BC || {});
