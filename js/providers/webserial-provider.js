/* Bio-Crypt Vault: Web Serial input provider. STUB, NOT ACTIVE.
 *
 * Same interface as simulated-provider.js:
 *   getReading() -> { fingerprintId: number|null, matchScore: 0..100, rssi: -90..-30|null, source: "esp32" }
 *
 * Planned ESP32-S2 protocol: newline-delimited JSON at 115200 baud, e.g.
 *   {"type":"reading","fp":3,"confidence":142,"rssi":[-58,-61,-57,-60,-59]}
 *
 * See docs/hardware-integration.md.
 */
(function (BC) {
  'use strict';

  function createWebSerialProvider() {
    var last = { fingerprintId: null, matchScore: 0, rssi: null, source: 'esp32' };
    var port = null, listeners = [];

    // TODO(hardware): map R307S confidence (the sensor's match score; typically 0..~300,
    // with the configured security level as threshold) to a 0..100 percent.
    // Calibrate with real enrolled fingers; keep it monotonic and clamp to 0..100.
    function confidenceToPercent(conf) {
      var CONF_FULL = 200; // TODO(hardware): calibrate
      return Math.max(0, Math.min(100, Math.round(100 * conf / CONF_FULL)));
    }

    // TODO(hardware): the ESP32 scans for the account's own hotspot SSID several times.
    // Use a smoothed value (median or trimmed mean) so one noisy scan cannot move the level.
    function smoothRssi(samples) {
      if (!samples || !samples.length) return null;
      var s = samples.slice().sort(function (a, b) { return a - b; });
      return s[Math.floor(s.length / 2)];
    }

    function handleLine(line) {
      var msg;
      try { msg = JSON.parse(line); } catch (e) { return; }
      if (msg.type !== 'reading') return;
      last = {
        fingerprintId: msg.fp === undefined || msg.fp < 0 ? null : msg.fp,
        matchScore: confidenceToPercent(msg.confidence || 0),
        rssi: smoothRssi(msg.rssi),
        source: 'esp32'
      };
      listeners.forEach(function (fn) { fn(last); });
    }

    return {
      kind: 'esp32',
      active: false,
      // TODO(hardware): call from a user gesture (Web Serial needs one).
      connect: async function () {
        if (!('serial' in navigator)) throw new Error('Web Serial not available (use Chrome or Edge)');
        port = await navigator.serial.requestPort();
        await port.open({ baudRate: 115200 });
        // TODO(hardware): read loop with TextDecoderStream, split on "\n", call handleLine(line).
        // TODO(hardware): add a "request reading" command so the reading is taken when the user
        //                 presses "Run access attempt", not whatever was cached earlier.
        throw new Error('webserial-provider is a stub; not active in the software-only phase');
      },
      getReading: function () { return Object.assign({}, last); },
      onChange: function (fn) { listeners.push(fn); },
      _handleLine: handleLine
    };
  }

  BC.createWebSerialProvider = createWebSerialProvider;
})(window.BC = window.BC || {});
