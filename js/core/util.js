/* Bio-Crypt Vault: byte, encoding and comparison helpers. */
(function (BC) {
  'use strict';

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  function utf8(s) { return enc.encode(String(s)); }
  function fromUtf8(b) { return dec.decode(b); }

  function toHex(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var s = '';
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return s;
  }

  function fromHex(hex) {
    hex = String(hex).replace(/\s+/g, '').toLowerCase();
    if (hex.length % 2 || /[^0-9a-f]/.test(hex)) throw new Error('Invalid hex');
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  var B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function toBase32(bytes) {
    var bits = 0, value = 0, out = '';
    for (var i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i]; bits += 8;
      while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
  }
  function fromBase32(s) {
    s = String(s).toUpperCase().replace(/[\s=-]/g, '');
    var bits = 0, value = 0, out = [];
    for (var i = 0; i < s.length; i++) {
      var idx = B32.indexOf(s[i]);
      if (idx < 0) throw new Error('Invalid Base32');
      value = (value << 5) | idx; bits += 5;
      if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return new Uint8Array(out);
  }

  function concat() {
    var parts = Array.prototype.slice.call(arguments), len = 0, off = 0;
    parts.forEach(function (p) { len += p.length; });
    var out = new Uint8Array(len);
    parts.forEach(function (p) { out.set(p, off); off += p.length; });
    return out;
  }

  function randomBytes(n) {
    var b = new Uint8Array(n);
    // getRandomValues is limited to 65536 bytes per call
    for (var i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(n, i + 65536)));
    return b;
  }

  function randomHex(n) { return toHex(randomBytes(n)); }

  /* Uniform random decimal string of `digits` digits (rejection sampling). */
  function randomDigits(digits) {
    var max = Math.pow(10, digits);
    var limit = Math.floor(4294967296 / max) * max;
    var buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return String(buf[0] % max).padStart(digits, '0');
  }

  /* Constant-time comparison of two strings (length leak only). */
  function ctEqual(a, b) {
    a = String(a); b = String(b);
    var diff = a.length ^ b.length;
    var n = Math.max(a.length, b.length);
    for (var i = 0; i < n; i++) diff |= (a.charCodeAt(i) | 0) ^ (b.charCodeAt(i) | 0);
    return diff === 0;
  }

  function wipe() {
    for (var i = 0; i < arguments.length; i++) {
      var b = arguments[i];
      if (b && typeof b.fill === 'function') b.fill(0);
    }
  }

  function u32be(n) {
    var b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n >>> 0, false);
    return b;
  }
  function u64be(n) {
    var b = new Uint8Array(8);
    var dv = new DataView(b.buffer);
    dv.setUint32(0, Math.floor(n / 4294967296), false);
    dv.setUint32(4, n >>> 0, false);
    return b;
  }

  /* Deterministic JSON: object keys sorted recursively. */
  function canonicalJSON(v) {
    if (v === undefined) return 'null';
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canonicalJSON).join(',') + ']';
    return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
      .map(function (k) { return JSON.stringify(k) + ':' + canonicalJSON(v[k]); }).join(',') + '}';
  }

  async function sha256Hex(strOrBytes) {
    var data = typeof strOrBytes === 'string' ? utf8(strOrBytes) : strOrBytes;
    return toHex(await crypto.subtle.digest('SHA-256', data));
  }

  function round2(x) { return Math.round(x * 100) / 100; }
  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
  function yieldUI() { return new Promise(function (r) { setTimeout(r, 0); }); }

  BC.util = {
    utf8: utf8, fromUtf8: fromUtf8, toHex: toHex, fromHex: fromHex,
    toBase32: toBase32, fromBase32: fromBase32, concat: concat,
    randomBytes: randomBytes, randomHex: randomHex, randomDigits: randomDigits,
    ctEqual: ctEqual, wipe: wipe, u32be: u32be, u64be: u64be,
    canonicalJSON: canonicalJSON, sha256Hex: sha256Hex,
    round2: round2, clamp: clamp, yieldUI: yieldUI
  };
})(window.BC = window.BC || {});
