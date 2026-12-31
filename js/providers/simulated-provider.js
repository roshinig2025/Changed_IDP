/* Bio-Crypt Vault: simulated input provider (TEMPORARY; replaced by the ESP32 later).
 *   getReading() -> { fingerprintId: number|null, matchScore: 0..100, rssi: -90..-30|null, source: "simulated" }
 * The Simulator panel writes into this object. Nothing here decides anything.
 */
(function (BC) {
  'use strict';

  function createSimulatedProvider() {
    var s = { fingerprintId: 1, matchScore: 100, rssi: -45, hotspotFound: true };
    var listeners = [];
    function emit() { listeners.forEach(function (fn) { fn(api.getReading()); }); }
    var api = {
      kind: 'simulated',
      getReading: function () {
        return {
          fingerprintId: s.fingerprintId === null ? null : Number(s.fingerprintId),
          matchScore: Math.max(0, Math.min(100, Number(s.matchScore))),
          rssi: s.hotspotFound ? Math.max(-90, Math.min(-30, Number(s.rssi))) : null,
          source: 'simulated'
        };
      },
      set: function (patch) { Object.keys(patch).forEach(function (k) { s[k] = patch[k]; }); emit(); },
      state: function () { return Object.assign({}, s); },
      reset: function () { s = { fingerprintId: 1, matchScore: 100, rssi: -45, hotspotFound: true }; emit(); },
      onChange: function (fn) { listeners.push(fn); }
    };
    return api;
  }

  BC.createSimulatedProvider = createSimulatedProvider;
})(window.BC = window.BC || {});
