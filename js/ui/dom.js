/* Bio-Crypt Vault: small DOM helpers for the UI panels. */
(function (BC) {
  'use strict';

  function $(id) { return document.getElementById(id); }

  /* h('div', {class: 'x', onclick: fn}, child1, 'text', ...) */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'style') el.setAttribute('style', v);
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach(function (x) {
        if (x === null || x === undefined || x === false) return;
        el.appendChild(typeof x === 'string' || typeof x === 'number' ? document.createTextNode(String(x)) : x);
      });
    }
    return el;
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  function toast(msg, kind, ms) {
    var t = h('div', { class: 'toast ' + (kind || '') }, msg);
    $('toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 4200);
  }

  /* Custom modal (no native alert/confirm dialogs). build(box, close) fills the box. */
  function modal(build) {
    return new Promise(function (resolve) {
      var m = $('modal'), box = clear($('modalBox'));
      function close(v) { m.hidden = true; clear(box); document.removeEventListener('keydown', esc); resolve(v); }
      function esc(e) { if (e.key === 'Escape') close(undefined); }
      document.addEventListener('keydown', esc);
      build(box, close);
      m.hidden = false;
    });
  }

  function confirmModal(title, text, okLabel, danger) {
    return modal(function (box, close) {
      box.appendChild(h('h3', null, title));
      box.appendChild(h('p', null, text));
      box.appendChild(h('div', { class: 'btns' },
        h('button', { class: danger ? 'warnbtn' : 'primary', onclick: function () { close(true); } }, okLabel || 'OK'),
        h('button', { onclick: function () { close(false); } }, 'Cancel')));
    });
  }

  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function fmtTime(iso) {
    try { var d = new Date(iso); return d.toLocaleTimeString() + ' ' + d.toLocaleDateString(); } catch (e) { return iso; }
  }
  function fmtSecs(s) {
    s = Math.max(0, Math.ceil(s));
    if (s < 60) return s + ' s';
    var m = Math.floor(s / 60), r = s % 60;
    return m + ' min ' + (r < 10 ? '0' : '') + r + ' s';
  }

  /* The only route to disk: an explicit user click. */
  function download(bytes, name, type) {
    var url = URL.createObjectURL(new Blob([bytes], { type: type || 'application/octet-stream' }));
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { toast('Copied', 'good', 1500); }, fallback);
    }
    fallback();
    function fallback() {
      var ta = h('textarea', { style: 'position:fixed;left:-9999px' });
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('Copied', 'good', 1500); } catch (e) { toast('Copy failed: select and copy manually', 'warn'); }
      ta.remove();
    }
    return Promise.resolve();
  }

  var EXT_TYPES = {
    txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', js: 'text/javascript',
    html: 'text/html', css: 'text/css', xml: 'application/xml', log: 'text/plain',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
    pdf: 'application/pdf'
  };
  function typeOf(name, given) {
    if (given && given !== 'application/octet-stream') return given;
    var ext = String(name).split('.').pop().toLowerCase();
    return EXT_TYPES[ext] || 'application/octet-stream';
  }

  BC.ui = { $: $, h: h, clear: clear, toast: toast, modal: modal, confirmModal: confirmModal,
    fmtBytes: fmtBytes, fmtTime: fmtTime, fmtSecs: fmtSecs, download: download, copy: copy, typeOf: typeOf };
})(window.BC = window.BC || {});
