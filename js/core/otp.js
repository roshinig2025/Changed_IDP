/* Bio-Crypt Vault: OTP primitive and the three level-specific codes.
 * code = Truncate(HMAC-SHA-256(accountSecret, message)) mod 10^6, RFC 4226 style.
 * The domain label inside the message ("BC|L1|", "BC|L2|", "BC|L3O|", "BC|L3A|")
 * makes a code valid at one level useless at another.
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  var LABELS = { L1: 'BC|L1|', L2: 'BC|L2|', L3O: 'BC|L3O|', L3A: 'BC|L3A|' };

  async function hmac(keyBytes, msgBytes) {
    var key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, msgBytes));
  }

  function truncate(h, digits) {
    var off = h[h.length - 1] & 0x0f;
    var bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
    return String(bin % Math.pow(10, digits || 6)).padStart(digits || 6, '0');
  }

  function keyOf(secret) { return secret instanceof Uint8Array ? secret : U.fromHex(secret); }

  async function code(secret, message) {
    return truncate(await hmac(keyOf(secret), message), 6);
  }

  function stepAt(unixSeconds, stepSeconds) { return Math.floor(unixSeconds / (stepSeconds || 30)); }

  function l1(secret, step) {
    return code(secret, U.concat(U.utf8(LABELS.L1), U.u64be(step)));
  }
  function l2(secret, requestNumber) {
    return code(secret, U.utf8(LABELS.L2 + requestNumber));
  }
  /* role: 'owner' or 'approver' */
  function l3(secret, requestNumber, role) {
    return code(secret, U.utf8((role === 'approver' ? LABELS.L3A : LABELS.L3O) + requestNumber));
  }

  function normalize(c) { return String(c == null ? '' : c).replace(/\s+/g, ''); }
  function wellFormed(c) { return /^\d{6}$/.test(c); }

  BC.otp = {
    LABELS: LABELS, hmac: hmac, truncate: truncate, code: code, stepAt: stepAt,
    l1: l1, l2: l2, l3: l3, normalize: normalize, wellFormed: wellFormed,
    /* Probability that one random guess hits, per the level's rules. */
    guessProbability: { L1: 2 / 1e6 * 3, L2: 1 / 1e6 * 2, L3: 1 / 1e12 }
  };
})(window.BC = window.BC || {});
