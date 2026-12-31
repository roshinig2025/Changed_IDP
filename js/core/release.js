/* Bio-Crypt Vault: key release format shared by the Gate (wrap) and the app (unwrap).
 *
 *   releaseKey = HKDF-SHA-256(ikm  = codes.join("|"),
 *                             salt = 16-byte session nonce,
 *                             info = "bc|" + sid + "|" + level + "|" + accountId + "|" + approverId)
 *   blob       = AES-256-GCM(releaseKey, iv, floorKey, AAD = sid + "|" + level)
 *
 * The app unwraps using ITS OWN session context (sid, level, account, approver
 * from the challenge it is answering) and the codes the user typed. An old
 * release, one from another level, or one for other codes fails the GCM tag.
 *
 * floorKey: the Gate never hands out the raw gate secret. It releases
 *   floorKey(F) = HKDF(gateSecret, salt = 0^32, info = "bc|floor|" + F)
 * where F is the vault's minimum level (0 none .. 3 L3). A vault sealed with
 * floor L2 needs floorKey(2), which the Gate only releases when the effective
 * level is at least L2, so editing the floor in a vault header cannot help.
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  async function hkdf(ikmBytes, saltBytes, infoStr, usages) {
    var base = await crypto.subtle.importKey('raw', ikmBytes, 'HKDF', false, ['deriveKey', 'deriveBits']);
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: saltBytes, info: U.utf8(infoStr) },
      base, { name: 'AES-GCM', length: 256 }, false, usages);
  }

  async function floorKey(gateSecret, floorNum) {
    var base = await crypto.subtle.importKey('raw', gateSecret, 'HKDF', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: U.utf8('bc|floor|' + (floorNum | 0)) },
      base, 256);
    return new Uint8Array(bits);
  }

  function infoOf(ctx) {
    return 'bc|' + ctx.sid + '|' + ctx.level + '|' + ctx.accountId + '|' + (ctx.approverId || '');
  }
  function aadOf(ctx) { return U.utf8(ctx.sid + '|' + ctx.level); }
  function ikmOf(codes) { return U.utf8((codes || []).join('|')); }

  async function wrap(secretBytes, codes, ctx) {
    var nonce = U.randomBytes(16);
    var iv = U.randomBytes(12);
    var key = await hkdf(ikmOf(codes), nonce, infoOf(ctx), ['encrypt']);
    var ct = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv, additionalData: aadOf(ctx) }, key, secretBytes));
    return { v: 1, nonce: U.toHex(nonce), iv: U.toHex(iv), ct: U.toHex(ct) };
  }

  /* ctx must come from the caller's own session, never from the blob. */
  async function unwrap(release, codes, ctx) {
    try {
      var key = await hkdf(ikmOf(codes), U.fromHex(release.nonce), infoOf(ctx), ['decrypt']);
      var pt = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: U.fromHex(release.iv), additionalData: aadOf(ctx) }, key, U.fromHex(release.ct));
      return new Uint8Array(pt);
    } catch (e) {
      throw new Error('Key release could not be unwrapped (wrong codes, old session or wrong level)');
    }
  }

  BC.release = { wrap: wrap, unwrap: unwrap, floorKey: floorKey };
})(window.BC = window.BC || {});
