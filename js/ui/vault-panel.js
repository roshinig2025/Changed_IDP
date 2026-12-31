/* Bio-Crypt Vault: Vault panel. Seals and opens .biovault containers using the key the
 * access flow obtained from the Gate. Decrypted data stays in memory; Export is the only
 * thing that writes to disk; Lock now / timeout wipe it.
 */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h, U = BC.util;
  var LEVEL_NAMES = ['none', 'L1', 'L2', 'L3'];

  function init(app) {
    var pending = [];
    var current = null;     // { name, blob, header }
    var unlocked = null;    // { key, passphrase, files, plaintext, urls, grant }
    var busy = false;
    var lastActivity = Date.now();

    /* ---------- helpers ---------- */
    function progress(p) {
      $('vProgWrap').hidden = false;
      $('vProg').style.width = Math.round(100 * p.fraction) + '%';
      $('vProgText').textContent = p.phase + ' · ' + Math.round(100 * p.fraction) + '%';
      if (p.fraction >= 1) setTimeout(function () { $('vProgWrap').hidden = true; }, 1200);
    }
    function setBusy(b) { busy = b; refresh(); }
    function audit(e) { return app.audit.append(Object.assign({ source: 'app' }, e)); }
    function grantFields(g) {
      return { sessionId: g.sid, accountId: g.accountId, approverId: g.approverId || null, level: g.level,
        riskScore: g.risk && g.risk.score, breakdown: g.risk && g.risk.breakdown };
    }

    function refresh() {
      $('vSeal').disabled = busy || !pending.length;
      $('vRun').disabled = busy || !current || !!unlocked;
      $('vDownload').disabled = !current;
      $('vTamper').disabled = busy || !unlocked;
      $('vLock').disabled = !unlocked;
      $('vSample').disabled = busy;
      var info = $('vInfo');
      BC.ui.clear(info);
      if (!current) info.appendChild(document.createTextNode('No vault loaded.'));
      else {
        info.appendChild(h('div', null, h('b', null, current.name), ' · ' + BC.ui.fmtBytes(current.blob.length)));
        info.appendChild(h('div', null, 'Format BCVAULT1 v' + current.header.version + ' · PBKDF2 ' + current.header.iterations +
          ' it. · floor: ', h('b', null, LEVEL_NAMES[current.header.floor])));
        info.appendChild(h('div', null, unlocked ? h('span', { class: 'good' }, 'UNLOCKED at ' + unlocked.grant.level + ' by ' + unlocked.grant.accountName +
          (unlocked.grant.approverId ? ' + ' + unlocked.grant.approverId : '')) : h('span', { class: 'warn' }, 'Locked. Contents and file names are encrypted.')));
      }
      if (app.renderRisk) app.renderRisk();
    }

    function renderPending() {
      var ul = BC.ui.clear($('vPending'));
      var total = 0;
      pending.forEach(function (p, i) {
        total += p.size;
        ul.appendChild(h('li', null, h('span', null, p.name), h('span', null, BC.ui.fmtBytes(p.size), ' ',
          h('button', { class: 'tiny', onclick: function () { pending.splice(i, 1); renderPending(); } }, '✕'))));
      });
      if (pending.length) ul.appendChild(h('li', { class: 'muted' }, h('span', null, pending.length + ' item(s)'), h('span', null, BC.ui.fmtBytes(total))));
      refresh();
    }

    function addFiles(list) {
      var max = BC.config.vault.maxFileBytes;
      var total = pending.reduce(function (s, p) { return s + p.size; }, 0);
      Array.prototype.forEach.call(list, function (f) {
        var name = f.relPath || f.webkitRelativePath || f.name;
        if (total + f.size > max) { BC.ui.toast('Skipped ' + name + ': total would exceed ' + BC.ui.fmtBytes(max), 'warn'); return; }
        total += f.size;
        pending.push({ name: name, type: BC.ui.typeOf(name, f.type), size: f.size, file: f });
      });
      renderPending();
    }

    async function readDir(handle, prefix, out) {
      for await (var entry of handle.values()) {
        if (entry.kind === 'file') { var f = await entry.getFile(); f.relPath = prefix + f.name; out.push(f); }
        else await readDir(entry, prefix + entry.name + '/', out);
      }
      return out;
    }

    /* ---------- lock / wipe ---------- */
    function lock(why) {
      if (!unlocked) return;
      U.wipe(unlocked.plaintext, unlocked.key);
      unlocked.urls.forEach(function (u) { URL.revokeObjectURL(u); });
      unlocked = null;
      BC.ui.clear($('vFileRows')); BC.ui.clear($('vPreview'));
      $('vBrowser').hidden = true;
      $('vOpenPass').value = '';
      $('vSession').textContent = '';
      if (app.confidential) app.confidential.close();
      audit({ status: 'ADMIN', reason: 'Vault locked (' + why + '): decrypted data wiped from memory, blob URLs revoked' });
      app.authStatus('Vault locked (' + why + '). Decrypted data wiped.', 'warn');
      refresh();
    }

    /* ---------- seal ---------- */
    async function seal(items, floor, pass, label) {
      if (busy) return;
      lock('new seal');
      setBusy(true);
      try {
        app.authStatus('Sealing needs a grant too: running an access attempt (floor ' + LEVEL_NAMES[floor] + ').', 'info');
        var r = await app.flow.run({ purpose: 'seal', floor: floor });
        if (!r.ok) return;
        var blob;
        try { blob = await BC.vault.seal(items, r.key, pass, { floor: floor, onProgress: progress }); }
        finally { U.wipe(r.key); }
        var name = (label || 'vault') + '-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.biovault';
        current = { name: name, blob: blob, header: BC.vault.parseHeader(blob) };
        await audit(Object.assign(grantFields(r.grant), { status: 'SEAL',
          reason: 'Sealed ' + items.length + ' item(s), ' + BC.ui.fmtBytes(blob.length) + ', floor ' + LEVEL_NAMES[floor] + (pass ? ', with passphrase' : '') }));
        pending = []; renderPending();
        $('vSealPass').value = '';
        BC.ui.toast('Sealed ' + name + '. It is locked; run an access attempt to open it, or download it.', 'good', 6000);
      } catch (e) {
        BC.ui.toast('Seal failed: ' + e.message, 'bad');
      } finally { setBusy(false); }
    }

    /* ---------- open ---------- */
    async function open() {
      if (busy || !current || unlocked) return;
      setBusy(true);
      var key = null;
      try {
        var r = await app.flow.run({ purpose: 'unlock', floor: current.header.floor });
        if (!r.ok) return;
        key = r.key;
        var pass = $('vOpenPass').value;
        var out;
        try {
          out = await BC.vault.unseal(current.blob, key, pass, { onProgress: progress });
        } catch (e) {
          U.wipe(key);
          $('vProgWrap').hidden = true;
          var tamper = e.code === 'INTEGRITY' || e.code === 'HEADER';
          await audit(Object.assign(grantFields(r.grant), { status: tamper ? 'TAMPER_DETECTED' : 'DENIED',
            reason: e.message + (e.code === 'KEY' ? ' (wrong passphrase, or header bytes 0-100 changed)' : '') }));
          app.authStatus(e.message, 'bad');
          BC.ui.toast(e.message, 'bad', 6000);
          return;
        }
        unlocked = { key: key, passphrase: pass, files: out.files, plaintext: out.plaintext, urls: [], grant: r.grant };
        lastActivity = Date.now();
        await audit(Object.assign(grantFields(r.grant), { status: 'UNSEAL',
          reason: 'Decrypted ' + out.files.length + ' file(s) into memory' }));
        renderFiles();
        if (app.confidential) app.confidential.open(out.files);
        app.authStatus('Vault decrypted in memory: ' + out.files.length + ' file(s).', 'good');
      } catch (e) {
        BC.ui.toast('Open failed: ' + e.message, 'bad');
      } finally { setBusy(false); }
    }

    function renderFiles() {
      var tb = BC.ui.clear($('vFileRows'));
      unlocked.files.forEach(function (f) {
        tb.appendChild(h('tr', null,
          h('td', null, f.name), h('td', { class: 'muted' }, f.type), h('td', null, BC.ui.fmtBytes(f.size)),
          h('td', null,
            h('button', { class: 'tiny', onclick: function () { preview(f); } }, 'Preview'), ' ',
            h('button', { class: 'tiny', onclick: function () {
              BC.ui.download(f.bytes, f.name.split('/').pop(), f.type);
              audit({ status: 'ADMIN', reason: 'Exported ' + f.name + ' to disk (user action)' });
            } }, 'Export'))));
      });
      $('vBrowser').hidden = false;
    }

    function blobUrl(f) {
      var u = URL.createObjectURL(new Blob([f.bytes], { type: f.type }));
      unlocked.urls.push(u);
      return u;
    }

    function preview(f) {
      var p = BC.ui.clear($('vPreview'));
      var t = BC.ui.typeOf(f.name, f.type);
      if (/^text\/|json|xml|javascript/.test(t)) {
        var limit = 512 * 1024;
        var txt = U.fromUtf8(f.bytes.subarray(0, Math.min(limit, f.size)));
        p.appendChild(h('pre', null, txt + (f.size > limit ? '\n… (preview truncated)' : '')));
      } else if (/^image\//.test(t)) {
        p.appendChild(h('img', { src: blobUrl(f), alt: f.name }));
      } else if (t === 'application/pdf') {
        p.appendChild(h('iframe', { src: blobUrl(f), title: f.name }));
      } else {
        p.appendChild(h('p', { class: 'muted' }, 'No preview for ' + t + '. Use Export.'));
      }
    }

    /* ---------- tamper test ---------- */
    async function tamperTest() {
      if (!unlocked || busy) return;
      setBusy(true);
      try {
        var copy = current.blob.slice();
        var pos = Math.floor(Math.random() * copy.length);
        var bit = 1 << Math.floor(Math.random() * 8);
        copy[pos] ^= bit;
        var region = pos < 8 ? 'magic' : pos === 8 ? 'version/floor' : pos < 13 ? 'iterations' : pos < 29 ? 'salt'
          : pos < 41 ? 'wrap IV' : pos < 89 ? 'wrapped VMK' : pos < 101 ? 'data IV'
          : pos >= copy.length - 16 ? 'payload GCM tag' : 'ciphertext';
        app.authStatus('Tamper test: flipped bit ' + bit + ' of byte ' + pos + ' (' + region + ') in an in-memory copy…', 'info');
        var err = null;
        try { await BC.vault.unseal(copy, unlocked.key, unlocked.passphrase, { onProgress: progress }); } catch (e) { err = e; }
        U.wipe(copy);
        $('vProgWrap').hidden = true;
        if (err) {
          await audit({ status: 'TAMPER_DETECTED', level: unlocked.grant.level, accountId: unlocked.grant.accountId,
            reason: 'Tamper test: byte ' + pos + ' (' + region + ') flipped -> ' + err.message });
          app.authStatus('TAMPER DETECTED: byte ' + pos + ' (' + region + '): ' + err.message, 'bad');
          BC.ui.toast('Tamper detected at byte ' + pos + ' (' + region + '): ' + err.message, 'good', 6000);
        } else {
          await audit({ status: 'ALERT', reason: 'Tamper test: modification at byte ' + pos + ' NOT detected' });
          BC.ui.toast('Modification NOT detected. This should never happen.', 'bad');
        }
      } finally { setBusy(false); }
    }

    /* ---------- re-seal (Confidential App save) ---------- */
    async function reseal(replaceName, bytes) {
      if (!unlocked) throw new Error('Vault is locked');
      var items = unlocked.files.filter(function (f) { return f.name !== replaceName; })
        .map(function (f) { return { name: f.name, type: f.type, bytes: f.bytes }; });
      items.push({ name: replaceName, type: 'application/json', bytes: bytes });
      var floor = current.header.floor;
      var blob = await BC.vault.seal(items, unlocked.key, unlocked.passphrase, { floor: floor, onProgress: progress });
      var out = await BC.vault.unseal(blob, unlocked.key, unlocked.passphrase, { onProgress: progress });
      U.wipe(unlocked.plaintext);
      unlocked.urls.forEach(function (u) { URL.revokeObjectURL(u); });
      unlocked.files = out.files; unlocked.plaintext = out.plaintext; unlocked.urls = [];
      current = { name: current.name, blob: blob, header: BC.vault.parseHeader(blob) };
      await audit(Object.assign(grantFields(unlocked.grant), { status: 'SEAL',
        reason: 'Re-sealed after Confidential App edit (fresh salt and IVs), ' + BC.ui.fmtBytes(blob.length) }));
      renderFiles(); BC.ui.clear($('vPreview')); refresh();
      return out.files;
    }

    /* ---------- wiring ---------- */
    $('vFiles').addEventListener('change', function () { addFiles(this.files); this.value = ''; });
    $('vFolderInput').addEventListener('change', function () { addFiles(this.files); this.value = ''; });
    $('vFolder').addEventListener('click', async function () {
      if (window.showDirectoryPicker) {
        try {
          var dir = await window.showDirectoryPicker();
          addFiles(await readDir(dir, dir.name + '/', []));
          return;
        } catch (e) {
          if (e.name === 'AbortError') return;
          // e.g. not allowed from file:// in this browser: fall back
        }
      }
      $('vFolderInput').click();
    });
    $('vSample').addEventListener('click', async function () {
      var items = await BC.sample.build();
      seal(items, Number($('vFloor').value), $('vSealPass').value, 'sample');
    });
    $('vSeal').addEventListener('click', function () { seal(pending.slice(), Number($('vFloor').value), $('vSealPass').value, 'vault'); });
    $('vLoad').addEventListener('change', async function () {
      var f = this.files[0]; this.value = '';
      if (!f) return;
      var bytes = new Uint8Array(await f.arrayBuffer());
      try {
        var hdr = BC.vault.parseHeader(bytes);
        lock('new vault loaded');
        current = { name: f.name, blob: bytes, header: hdr };
        BC.ui.toast('Loaded ' + f.name + ' (floor ' + LEVEL_NAMES[hdr.floor] + ')', 'good');
        refresh();
      } catch (e) {
        await audit({ status: 'TAMPER_DETECTED', reason: 'Load rejected ' + f.name + ': ' + e.message });
        BC.ui.toast(e.message, 'bad', 6000);
      }
    });
    $('vDownload').addEventListener('click', function () { if (current) BC.ui.download(current.blob, current.name); });
    $('vRun').addEventListener('click', open);
    $('vTamper').addEventListener('click', tamperTest);
    $('vLock').addEventListener('click', function () { lock('Lock now'); });

    ['mousemove', 'keydown', 'click', 'touchstart'].forEach(function (ev) {
      document.addEventListener(ev, function () { lastActivity = Date.now(); }, { passive: true });
    });
    setInterval(function () {
      if (!unlocked) return;
      var left = BC.config.session.timeoutSec - (Date.now() - lastActivity) / 1000;
      if (left <= 0) { lock('session timeout'); return; }
      $('vSession').textContent = 'Auto-lock after ' + BC.ui.fmtSecs(left) + ' without activity.';
    }, 1000);
    window.addEventListener('pagehide', function () { lock('page closed'); });

    app.vaultFloor = function () { return current ? current.header.floor : 0; };
    app.vault = { reseal: reseal, isUnlocked: function () { return !!unlocked; }, lock: lock };
    refresh();
  }

  BC.panels = BC.panels || {};
  BC.panels.vault = { init: init };
})(window.BC = window.BC || {});
