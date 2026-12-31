/* Bio-Crypt Vault: append-only, hash-chained audit log (IndexedDB, memory fallback).
 *   hash_i = SHA-256(hash_{i-1} + canonicalJSON(entry_i)),  hash_0's predecessor = 64 x "0"
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  var FIELDS = ['seq', 'sessionId', 'timestamp', 'source', 'accountId', 'approverId', 'fingerprintId',
    'matchScore', 'rssi', 'riskScore', 'breakdown', 'level', 'mechanism', 'triesUsed', 'otpResult', 'status', 'reason'];
  var NUMERIC = { seq: 1, fingerprintId: 1, matchScore: 1, rssi: 1, riskScore: 1, triesUsed: 1 };
  var GENESIS = new Array(65).join('0');
  var STATUSES = ['GRANTED', 'DENIED', 'LOCKOUT', 'ALERT', 'TAMPER_DETECTED', 'SEAL', 'CHALLENGE', 'RETRY', 'UNSEAL', 'ADMIN'];

  function normalize(e) {
    var out = {};
    FIELDS.forEach(function (f) {
      var v = e[f];
      if (v === undefined || v === null || v === '') { out[f] = null; return; }
      if (NUMERIC[f]) { var n = Number(v); out[f] = isFinite(n) ? n : null; }
      else if (f === 'breakdown') { out[f] = typeof v === 'string' ? JSON.parse(v) : v; }
      else out[f] = String(v);
    });
    return out;
  }

  async function hashOf(prev, entry) { return U.sha256Hex(prev + U.canonicalJSON(normalize(entry))); }

  /* ---------- storage backends ---------- */
  function memoryBackend() {
    var rows = [];
    return {
      kind: 'memory',
      all: function () { return Promise.resolve(rows.slice()); },
      add: function (r) { rows.push(r); return Promise.resolve(); },
      replace: function (list) { rows = list.slice(); return Promise.resolve(); },
      clear: function () { rows = []; return Promise.resolve(); }
    };
  }

  function idbBackend() {
    var dbp = new Promise(function (resolve, reject) {
      var req = indexedDB.open('biocrypt-audit', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('log', { keyPath: 'seq' }); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    function tx(mode, fn) {
      return dbp.then(function (db) {
        return new Promise(function (resolve, reject) {
          var t = db.transaction('log', mode), store = t.objectStore('log'), result;
          result = fn(store);
          t.oncomplete = function () { resolve(result && result.result !== undefined ? result.result : result); };
          t.onerror = function () { reject(t.error); };
        });
      });
    }
    return {
      kind: 'indexeddb',
      ready: dbp,
      all: function () { return tx('readonly', function (s) { return s.getAll(); }); },
      add: function (r) { return tx('readwrite', function (s) { s.add(r); }); },
      replace: function (list) { return tx('readwrite', function (s) { s.clear(); list.forEach(function (r) { s.put(r); }); }); },
      clear: function () { return tx('readwrite', function (s) { s.clear(); }); }
    };
  }

  /* ---------- CSV ---------- */
  function csvCell(v) {
    if (v === null || v === undefined) return '';
    var s = typeof v === 'object' ? U.canonicalJSON(v) : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function parseCSV(text) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || r[0] !== ''; });
  }

  function createAudit(opts) {
    opts = opts || {};
    var backend = opts.backend === 'memory' || typeof indexedDB === 'undefined' ? memoryBackend() : idbBackend();
    var listeners = [];
    var queue = Promise.resolve();
    var tail = null; // {seq, hash}

    function notify() { listeners.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } }); }
    function serial(fn) { var p = queue.then(fn, fn); queue = p.catch(function () {}); return p; }

    async function sorted() {
      var rows = await backend.all();
      return rows.sort(function (a, b) { return a.seq - b.seq; });
    }
    async function loadTail() {
      var rows = await sorted();
      tail = rows.length ? { seq: rows[rows.length - 1].seq, hash: rows[rows.length - 1].hash } : { seq: 0, hash: GENESIS };
    }

    function append(entry) {
      return serial(async function () {
        if (!tail) await loadTail();
        var e = normalize(Object.assign({}, entry, { seq: tail.seq + 1 }));
        if (!e.timestamp) e.timestamp = new Date().toISOString();
        var h = await hashOf(tail.hash, e);
        var rec = Object.assign({}, e, { prevHash: tail.hash, hash: h });
        await backend.add(rec);
        tail = { seq: rec.seq, hash: h };
        notify();
        return rec;
      });
    }

    async function verify() {
      var rows = await sorted();
      var prev = GENESIS;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var h = await hashOf(prev, r);
        if (r.prevHash !== prev || r.hash !== h) {
          return { ok: false, count: rows.length, brokenAt: r.seq, index: i,
            reason: r.prevHash !== prev ? 'link to previous entry broken' : 'entry content does not match its hash' };
        }
        prev = h;
      }
      return { ok: true, count: rows.length, head: prev };
    }

    async function exportCSV() {
      var rows = await sorted();
      var cols = FIELDS.concat(['prevHash', 'hash']);
      return [cols.join(',')].concat(rows.map(function (r) {
        return cols.map(function (c) { return csvCell(r[c]); }).join(',');
      })).join('\n') + '\n';
    }
    async function exportJSON() { return JSON.stringify(await sorted(), null, 2); }

    function importText(text) {
      return serial(async function () {
        var list;
        var t = text.trim();
        if (t[0] === '[') list = JSON.parse(t);
        else {
          var rows = parseCSV(t);
          var head = rows.shift();
          list = rows.map(function (r) {
            var o = {};
            head.forEach(function (h, i) { o[h] = r[i] === undefined ? '' : r[i]; });
            return o;
          });
        }
        var recs = list.map(function (o) {
          return Object.assign(normalize(o), { prevHash: String(o.prevHash || ''), hash: String(o.hash || '') });
        });
        await backend.replace(recs);
        await loadTail();
        notify();
        return recs.length;
      });
    }

    function clear() {
      return serial(async function () { await backend.clear(); tail = { seq: 0, hash: GENESIS }; notify(); });
    }

    async function summary() {
      var rows = await sorted();
      var perLevel = { DIRECT: 0, L1: 0, L2: 0, L3: 0 }, byStatus = {};
      rows.forEach(function (r) {
        byStatus[r.status] = (byStatus[r.status] || 0) + 1;
        if (r.status === 'GRANTED' && r.level && perLevel[r.level] !== undefined) perLevel[r.level]++;
      });
      return { total: rows.length, grantedPerLevel: perLevel, byStatus: byStatus,
        denied: (byStatus.DENIED || 0) + (byStatus.LOCKOUT || 0) + (byStatus.ALERT || 0),
        last10: rows.slice(-10).reverse() };
    }

    return {
      FIELDS: FIELDS, STATUSES: STATUSES, backendKind: function () { return backend.kind; },
      append: append, all: sorted, verify: verify, exportCSV: exportCSV, exportJSON: exportJSON,
      importText: importText, clear: clear, summary: summary,
      onChange: function (fn) { listeners.push(fn); }
    };
  }

  BC.createAudit = createAudit;
  BC.auditInternals = { normalize: normalize, parseCSV: parseCSV, GENESIS: GENESIS };
})(window.BC = window.BC || {});
