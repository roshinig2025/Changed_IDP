/* Bio-Crypt Vault: "Create sample vault" content: a text note, a generated PNG, a small PDF
 * report and the Confidential App's records file.
 */
(function (BC) {
  'use strict';
  var U = BC.util;

  var APP_FILE = 'confidential-app/records.json';

  function note() {
    return [
      'BIO-CRYPT VAULT: SAMPLE NOTE',
      '============================',
      '',
      'This file was sealed into a .biovault container.',
      'It was encrypted with a random 256-bit vault master key (VMK).',
      'The VMK is wrapped by a key derived (PBKDF2-SHA-256, 600000 iterations)',
      'from the key the Gate released after the fingerprint, risk and OTP checks.',
      '',
      'Created: ' + new Date().toISOString()
    ].join('\n');
  }

  function png() {
    return new Promise(function (resolve) {
      var c = document.createElement('canvas');
      c.width = 640; c.height = 360;
      var g = c.getContext('2d');
      var grad = g.createLinearGradient(0, 0, 640, 360);
      grad.addColorStop(0, '#08142a'); grad.addColorStop(1, '#0f766e');
      g.fillStyle = grad; g.fillRect(0, 0, 640, 360);
      g.strokeStyle = 'rgba(94,234,212,.5)'; g.lineWidth = 3;
      for (var r = 30; r < 150; r += 18) { g.beginPath(); g.ellipse(160, 180, r * 0.7, r, 0, Math.PI * 0.15, Math.PI * 1.85); g.stroke(); }
      g.fillStyle = '#e8f3f7'; g.font = 'bold 40px system-ui, sans-serif';
      g.fillText('BIO-CRYPT', 300, 160);
      g.fillStyle = '#5eead4'; g.font = '28px system-ui, sans-serif';
      g.fillText('sample image', 300, 205);
      g.fillStyle = '#8ea8c0'; g.font = '16px monospace';
      g.fillText(new Date().toISOString(), 300, 245);
      c.toBlob(function (b) { b.arrayBuffer().then(function (ab) { resolve(new Uint8Array(ab)); }); }, 'image/png');
    });
  }

  /* Minimal single-page PDF with Helvetica text (correct xref offsets). */
  function pdf(lines) {
    function esc(s) { return String(s).replace(/[\\()]/g, function (m) { return '\\' + m; }).replace(/[^\x20-\x7e]/g, '?'); }
    var content = 'BT /F1 20 Tf 60 780 Td (' + esc(lines[0]) + ') Tj /F1 11 Tf 16 TL T* T*';
    lines.slice(1).forEach(function (l) { content += ' (' + esc(l) + ') Tj T*'; });
    content += ' ET';
    var objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'
    ];
    var out = '%PDF-1.4\n', offs = [];
    objs.forEach(function (o, i) { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offs.forEach(function (o) { out += String(o).padStart(10, '0') + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    return U.utf8(out);
  }

  function report() {
    return pdf([
      'Bio-Crypt Vault - Access Report (sample)',
      'Generated ' + new Date().toISOString(),
      '',
      'Pipeline: Fingerprint -> Risk -> Level -> Account OTP -> Key Gate -> AES-GCM -> Audit',
      '',
      'Risk = biometric (max 50) + proximity (max 35) + history (max 15)',
      '  0-5  Direct   fingerprint only',
      '  6-30 L1       account TOTP, 3 tries, 120 s',
      ' 31-70 L2       challenge-bound OTP, 2 tries, 60 s',
      '71-100 L3       dual-control OTP, 1 try, 45 s, failure = ALERT + 10 min lockout',
      '',
      'OTP guess probability: L1 ~6e-6, L2 ~2e-6, L3 ~1e-12',
      '',
      'Container: BCVAULT1, PBKDF2-SHA-256 600000 it., AES-256-GCM wrap + payload,',
      'header authenticated as AAD, file names inside the encrypted payload.'
    ]);
  }

  function records() {
    var now = new Date().toISOString();
    return {
      app: 'bio-crypt-confidential-app', version: 1,
      records: [
        { id: U.randomHex(4), title: 'Lab door code', body: 'Room 214 keypad: 4 7 1 9 #\nRotate monthly.', tag: 'facility', updated: now },
        { id: U.randomHex(4), title: 'Project budget', body: 'Sensors: R307S x2\nMCU: ESP32-S2 x2\nContingency: 15%', tag: 'finance', updated: now },
        { id: U.randomHex(4), title: 'Review meeting', body: 'Demo the L3 dual-control flow with two phones.', tag: 'notes', updated: now }
      ]
    };
  }

  async function build() {
    return [
      { name: 'notes/welcome.txt', type: 'text/plain', bytes: U.utf8(note()) },
      { name: 'images/sample.png', type: 'image/png', bytes: await png() },
      { name: 'reports/access-report.pdf', type: 'application/pdf', bytes: report() },
      { name: APP_FILE, type: 'application/json', bytes: U.utf8(JSON.stringify(records(), null, 2)) }
    ];
  }

  BC.sample = { build: build, APP_FILE: APP_FILE, records: records };
})(window.BC = window.BC || {});
