/* Bio-Crypt Vault: phone authenticator. Fully self-contained and offline: it shares no code
 * with the app (its own hex/Base32 parsing, HMAC and truncation), so the self-test proves two
 * independent implementations agree. It makes no network calls; codes are read and typed by hand.
 */
(function () {
  'use strict';

  /* ---------------- core (also used by the app's parity self-test) ---------------- */
  var B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function hexToBytes(h) {
    var out = new Uint8Array(h.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return out;
  }
  function b32ToBytes(s) {
    var bits = 0, val = 0, out = [];
    for (var i = 0; i < s.length; i++) {
      var x = B32.indexOf(s[i]);
      if (x < 0) throw new Error('Invalid character in Base32 secret');
      val = (val << 5) | x; bits += 5;
      if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
    }
    return new Uint8Array(out);
  }

  /* Accepts "BCPAIR1:<account>:<BASE32>", 64 hex characters, or raw Base32. */
  function parseSecret(text) {
    var s = String(text || '').trim();
    var account = null, bytes;
    var m = /^BCPAIR1:([^:]+):([A-Z2-7=\s-]+)$/i.exec(s);
    if (m) { account = m[1]; bytes = b32ToBytes(m[2].toUpperCase().replace(/[\s=-]/g, '')); }
    else if (/^[0-9a-f]{64}$/i.test(s.replace(/\s+/g, ''))) bytes = hexToBytes(s.replace(/\s+/g, '').toLowerCase());
    else bytes = b32ToBytes(s.toUpperCase().replace(/[\s=-]/g, ''));
    if (bytes.length !== 32) throw new Error('Secret must be 256 bits (got ' + bytes.length * 8 + ')');
    return { account: account, bytes: bytes };
  }

  async function hmac256(key, msg) {
    var k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, msg));
  }
  function dyn(h) {
    var o = h[31] & 15;
    var n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
    return ('000000' + (n % 1000000)).slice(-6);
  }
  function text(s) { return new TextEncoder().encode(s); }

  async function l1(sec, step) {
    var msg = new Uint8Array(6 + 8);
    msg.set(text('BC|L1|'), 0);
    var hi = Math.floor(step / 4294967296), lo = step >>> 0;
    for (var i = 0; i < 4; i++) { msg[6 + i] = (hi >>> (24 - 8 * i)) & 255; msg[10 + i] = (lo >>> (24 - 8 * i)) & 255; }
    return dyn(await hmac256(sec.bytes, msg));
  }
  async function l2(sec, req) { return dyn(await hmac256(sec.bytes, text('BC|L2|' + req))); }
  async function l3(sec, req, role) {
    return dyn(await hmac256(sec.bytes, text((role === 'approver' ? 'BC|L3A|' : 'BC|L3O|') + req)));
  }

  window.BCPhone = { parseSecret: parseSecret, l1: l1, l2: l2, l3: l3 };

  /* ---------------- UI (only on phone.html) ---------------- */
  var root = typeof document !== 'undefined' && document.getElementById('phone-app');
  if (!root) return;

  var params = new URLSearchParams(location.search);
  var slot = params.get('slot') || 'A';
  var KEY = function () { return 'bc.phone.' + slot; };
  var $ = function (id) { return document.getElementById(id); };
  var mode = 'L1', role = 'owner', sec = null, timer = null;

  function load() {
    sec = null;
    try {
      var raw = localStorage.getItem(KEY());
      if (raw) { var o = JSON.parse(raw); sec = parseSecret(o.pairing); sec.pairedAt = o.pairedAt; }
    } catch (e) { sec = null; }
  }

  function render() {
    $('slot').value = slot;
    document.title = 'BC Phone ' + slot;
    $('pair').hidden = !!sec;
    $('paired').hidden = !sec;
    if (sec) $('who').textContent = (sec.account ? sec.account : 'paired account') + ' · paired ' + new Date(sec.pairedAt).toLocaleString();
    else $('who').textContent = 'not paired';
    ['L1', 'L2', 'L3'].forEach(function (m) {
      $('tab-' + m).classList.toggle('on', m === mode);
      $('mode-' + m).hidden = m !== mode;
    });
    $('role-owner').classList.toggle('on', role === 'owner');
    $('role-approver').classList.toggle('on', role === 'approver');
    if (sec && mode === 'L1') tickL1(); else stopL1();
  }

  function stopL1() { if (timer) { clearInterval(timer); timer = null; } }
  function tickL1() {
    stopL1();
    var last = -1;
    async function upd() {
      var now = Date.now() / 1000, step = Math.floor(now / 30), left = 30 - (now % 30);
      var ring = $('ring');
      var C = 2 * Math.PI * 54;
      ring.style.strokeDasharray = C;
      ring.style.strokeDashoffset = C * (1 - left / 30);
      ring.classList.toggle('low', left < 6);
      $('secs').textContent = Math.ceil(left) + ' s';
      if (step !== last) { last = step; var c = await l1(sec, step); $('l1code').textContent = c.slice(0, 3) + ' ' + c.slice(3); }
    }
    upd(); timer = setInterval(upd, 250);
  }

  async function respond(inputId, outId, labelId, l3mode) {
    var req = $(inputId).value.replace(/\D/g, '');
    var out = $(outId);
    if (req.length !== 8) { out.textContent = '--- ---'; $(labelId).textContent = 'Type the 8-digit request number shown on the lock'; return; }
    var c = l3mode ? await l3(sec, req, role) : await l2(sec, req);
    out.textContent = c.slice(0, 3) + ' ' + c.slice(3);
    $(labelId).textContent = (l3mode ? (role === 'owner' ? 'Owner' : 'Approver') + ' response' : 'Response') + ' for request ' + req;
  }

  function wire() {
    $('slot').addEventListener('change', function () {
      slot = this.value; history.replaceState(null, '', '?slot=' + slot); load(); render();
    });
    $('pairBtn').addEventListener('click', function () {
      var v = $('pairText').value.trim();
      try {
        var p = parseSecret(v);
        localStorage.setItem(KEY(), JSON.stringify({ pairing: v, pairedAt: Date.now() }));
        $('pairText').value = '';
        $('pairErr').textContent = '';
        load(); render();
        if (!p.account) $('who').textContent = 'paired (raw secret)';
      } catch (e) { $('pairErr').textContent = e.message; }
    });
    $('forget').addEventListener('click', function () {
      localStorage.removeItem(KEY()); load(); render();
    });
    ['L1', 'L2', 'L3'].forEach(function (m) {
      $('tab-' + m).addEventListener('click', function () { mode = m; render(); });
    });
    $('role-owner').addEventListener('click', function () { role = 'owner'; render(); respond('req3', 'l3code', 'l3label', true); });
    $('role-approver').addEventListener('click', function () { role = 'approver'; render(); respond('req3', 'l3code', 'l3label', true); });
    $('req2').addEventListener('input', function () { respond('req2', 'l2code', 'l2label', false); });
    $('req3').addEventListener('input', function () { respond('req3', 'l3code', 'l3label', true); });
    $('selftest').addEventListener('click', selfTest);
    window.addEventListener('storage', function (e) { if (e.key === KEY()) { load(); render(); } });
    // Browsers slow down timers in background tabs: refresh the code as soon as the tab is visible again.
    document.addEventListener('visibilitychange', function () { if (!document.hidden && sec && mode === 'L1') tickL1(); });
  }

  async function selfTest() {
    var out = $('testOut');
    var v = window.BC_TEST_VECTORS;
    if (!v) { out.textContent = 'tests/test-vectors.js not found'; return; }
    var bad = [];
    for (var i = 0; i < v.length; i++) {
      var x = v[i], s = parseSecret(x.secret), got;
      if (x.kind === 'L1') got = await l1(s, x.step);
      else if (x.kind === 'L2') got = await l2(s, x.request);
      else got = await l3(s, x.request, x.role);
      if (got !== x.code) bad.push(i + ':' + got + '!=' + x.code);
    }
    out.className = bad.length ? 'bad' : 'good';
    out.textContent = bad.length ? 'FAIL ' + bad.join(', ')
      : 'PASS: all ' + v.length + ' test vectors match (the app runs the same vectors against BC.otp).';
  }

  load(); wire(); render();
})();
