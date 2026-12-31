/* Bio-Crypt Vault: the .biovault container.
 *
 * Byte layout (big-endian):
 *   0   8   magic "BCVAULT1"
 *   8   1   version byte: low 4 bits = format version (1), high 4 bits = vault floor
 *           (0 none, 1 L1, 2 L2, 3 L3). A vault without a floor has byte 0x01.
 *   9   4   PBKDF2 iterations
 *   13  16  salt
 *   29  12  wrap IV
 *   41  48  wrapped VMK (32 + 16-byte tag)
 *   89  12  data IV
 *   101 n+16 ciphertext + GCM tag of the payload
 * Wrap AAD = bytes 0..28. Payload AAD = the entire 101-byte header.
 * Payload plaintext = u32 manifest length || manifest JSON [{name,size,type,offset}] || file bytes.
 *
 * The vault never knows about risk or OTP. It needs only the key the Gate released.
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  var MAGIC = 'BCVAULT1';
  var HEADER_LEN = 101;
  var VERSION = 1;
  var MSG_KEY = 'Wrong key material or header modified';
  var MSG_INTEGRITY = 'Integrity check failed: vault was modified';

  function VaultError(code, message) {
    var e = new Error(message);
    e.name = 'VaultError'; e.code = code;
    return e;
  }

  function parseHeader(blob) {
    if (!(blob instanceof Uint8Array)) blob = new Uint8Array(blob);
    if (blob.length < HEADER_LEN + 16) throw VaultError('HEADER', 'File too short to be a .biovault: ' + MSG_KEY);
    var magic = U.fromUtf8(blob.subarray(0, 8));
    if (magic !== MAGIC) throw VaultError('HEADER', 'Bad magic (not a .biovault file): ' + MSG_KEY);
    var vb = blob[8];
    var version = vb & 0x0f, floor = vb >> 4;
    if (version !== VERSION) throw VaultError('HEADER', 'Unsupported version ' + version + ': ' + MSG_KEY);
    if (floor > 3) throw VaultError('HEADER', 'Invalid floor value: ' + MSG_KEY);
    var dv = new DataView(blob.buffer, blob.byteOffset, HEADER_LEN);
    var iterations = dv.getUint32(9, false);
    var maxIt = (BC.config && BC.config.vault.maxIterations) || 5000000;
    if (iterations < 600000 || iterations > maxIt) throw VaultError('HEADER', 'Iteration count ' + iterations + ' out of range: ' + MSG_KEY);
    return {
      version: version, floor: floor, iterations: iterations,
      salt: blob.slice(13, 29), wrapIV: blob.slice(29, 41), wrappedVMK: blob.slice(41, 89),
      dataIV: blob.slice(89, 101), wrapAAD: blob.slice(0, 29), payloadAAD: blob.slice(0, HEADER_LEN),
      bodyLength: blob.length - HEADER_LEN
    };
  }

  async function deriveKEK(gateKey, passphrase, salt, iterations) {
    var pw = U.concat(gateKey, U.utf8(passphrase || ''));
    var base = await crypto.subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']);
    U.wipe(pw);
    var bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: iterations }, base, 256));
    var kek = await crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    U.wipe(bits);
    return kek;
  }

  async function readItem(it) {
    if (it.bytes) return it.bytes instanceof Uint8Array ? it.bytes : new Uint8Array(it.bytes);
    return new Uint8Array(await it.file.arrayBuffer());
  }

  /* items: [{name, type, bytes} | {name, type, file}] */
  async function seal(items, gateKey, passphrase, opts) {
    opts = opts || {};
    var progress = opts.onProgress || function () {};
    var iterations = Math.max(600000, opts.iterations || (BC.config && BC.config.vault.pbkdf2Iterations) || 600000);
    var floor = Math.max(0, Math.min(3, opts.floor | 0));
    if (!gateKey || gateKey.length !== 32) throw new Error('Gate key missing');

    // 1. manifest
    var offset = 0;
    var manifest = items.map(function (it) {
      var size = it.bytes ? it.bytes.length : it.file.size;
      var m = { name: it.name, size: size, type: it.type || 'application/octet-stream', offset: offset };
      offset += size;
      return m;
    });
    var total = offset;
    var mbytes = U.utf8(JSON.stringify(manifest));
    var plain = new Uint8Array(4 + mbytes.length + total);
    plain.set(U.u32be(mbytes.length), 0);
    plain.set(mbytes, 4);

    // 2. copy files in sequentially, yielding so the UI keeps painting
    var base = 4 + mbytes.length, done = 0;
    for (var i = 0; i < items.length; i++) {
      progress({ phase: 'Reading ' + items[i].name, fraction: total ? 0.6 * done / total : 0.3 });
      var bytes = await readItem(items[i]);
      plain.set(bytes, base + manifest[i].offset);
      done += bytes.length;
      if (items[i].file) U.wipe(bytes);
      await U.yieldUI();
    }

    // 3. header + keys
    progress({ phase: 'Deriving key (PBKDF2, ' + iterations + ' iterations)', fraction: 0.62 });
    var header = new Uint8Array(HEADER_LEN);
    header.set(U.utf8(MAGIC), 0);
    header[8] = (floor << 4) | VERSION;
    header.set(U.u32be(iterations), 9);
    var salt = U.randomBytes(16), wrapIV = U.randomBytes(12), dataIV = U.randomBytes(12);
    header.set(salt, 13);
    header.set(wrapIV, 29);
    header.set(dataIV, 89);

    var kek = await deriveKEK(gateKey, passphrase, salt, iterations);
    var vmkRaw = U.randomBytes(32);
    var vmk = await crypto.subtle.importKey('raw', vmkRaw, { name: 'AES-GCM' }, false, ['encrypt']);
    var wrapped = new Uint8Array(await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: wrapIV, additionalData: header.slice(0, 29) }, kek, vmkRaw));
    U.wipe(vmkRaw);
    header.set(wrapped, 41);

    progress({ phase: 'Encrypting ' + items.length + ' file(s) with AES-256-GCM', fraction: 0.7 });
    await U.yieldUI();
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: dataIV, additionalData: header }, vmk, plain);
    U.wipe(plain);
    var out = new Uint8Array(HEADER_LEN + ct.byteLength);
    out.set(header, 0);
    out.set(new Uint8Array(ct), HEADER_LEN);
    progress({ phase: 'Sealed', fraction: 1 });
    return out;
  }

  async function unseal(blob, gateKey, passphrase, opts) {
    opts = opts || {};
    var progress = opts.onProgress || function () {};
    if (!(blob instanceof Uint8Array)) blob = new Uint8Array(blob);
    var h = parseHeader(blob);
    progress({ phase: 'Deriving key (PBKDF2, ' + h.iterations + ' iterations)', fraction: 0.15 });
    var kek = await deriveKEK(gateKey, passphrase, h.salt, h.iterations);
    var vmkRaw;
    try {
      vmkRaw = new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: h.wrapIV, additionalData: h.wrapAAD }, kek, h.wrappedVMK));
    } catch (e) {
      throw VaultError('KEY', MSG_KEY);
    }
    var vmk = await crypto.subtle.importKey('raw', vmkRaw, { name: 'AES-GCM' }, false, ['decrypt']);
    U.wipe(vmkRaw);
    progress({ phase: 'Decrypting and checking integrity', fraction: 0.4 });
    await U.yieldUI();
    var plain;
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: h.dataIV, additionalData: h.payloadAAD }, vmk, blob.subarray(HEADER_LEN)));
    } catch (e) {
      throw VaultError('INTEGRITY', MSG_INTEGRITY);
    }
    var mlen = new DataView(plain.buffer, plain.byteOffset, 4).getUint32(0, false);
    var manifest = JSON.parse(U.fromUtf8(plain.subarray(4, 4 + mlen)));
    var base = 4 + mlen;
    var files = manifest.map(function (m) {
      return { name: m.name, size: m.size, type: m.type, bytes: plain.subarray(base + m.offset, base + m.offset + m.size) };
    });
    progress({ phase: 'Unlocked', fraction: 1 });
    return { files: files, plaintext: plain, header: { version: h.version, floor: h.floor, iterations: h.iterations } };
  }

  BC.vault = {
    MAGIC: MAGIC, HEADER_LEN: HEADER_LEN, MSG_KEY: MSG_KEY, MSG_INTEGRITY: MSG_INTEGRITY,
    seal: seal, unseal: unseal, parseHeader: parseHeader
  };
})(window.BC = window.BC || {});
