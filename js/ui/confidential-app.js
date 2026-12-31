/* Bio-Crypt Vault: Confidential App. Its records are an encrypted JSON file inside the vault
 * (confidential-app/records.json). Until unlock the DOM holds none of the data; on lock the
 * rendered nodes are removed.
 */
(function (BC) {
  'use strict';
  var $ = BC.ui.$, h = BC.ui.h, U = BC.util;
  var FILE = 'confidential-app/records.json';

  function init(app) {
    var data = null, dirty = false;

    function close() {
      data = null; dirty = false;
      BC.ui.clear($('appBody'));
      $('appBody').hidden = true;
      $('appLocked').hidden = false;
    }

    function open(files) {
      var f = files.filter(function (x) { return x.name === FILE; })[0];
      $('appLocked').hidden = true;
      $('appBody').hidden = false;
      if (!f) { data = null; render(); return; }
      try { data = JSON.parse(U.fromUtf8(f.bytes)); }
      catch (e) { data = { records: [] }; BC.ui.toast('records.json could not be parsed', 'bad'); }
      if (!Array.isArray(data.records)) data.records = [];
      dirty = false;
      render();
    }

    async function save() {
      try {
        var bytes = U.utf8(JSON.stringify(data, null, 2));
        await app.vault.reseal(FILE, bytes);
        dirty = false; render();
        BC.ui.toast('Saved into the vault and re-sealed. Download the new .biovault to keep it.', 'good', 6000);
      } catch (e) { BC.ui.toast('Save failed: ' + e.message, 'bad'); }
    }

    function render() {
      var body = BC.ui.clear($('appBody'));
      if (!data) {
        body.appendChild(h('p', { class: 'muted' }, 'This vault has no Confidential App data.'));
        body.appendChild(h('button', { class: 'primary', onclick: function () {
          data = { app: 'bio-crypt-confidential-app', version: 1, records: [] }; dirty = true; render();
        } }, 'Create app data in this vault'));
        return;
      }
      body.appendChild(h('div', { class: 'muted small' }, data.records.length + ' record(s) decrypted from ' + FILE));
      data.records.forEach(function (r, i) {
        body.appendChild(h('div', { class: 'rec' },
          h('h4', null, r.title || '(untitled)'),
          h('div', { class: 'meta' }, (r.tag ? '#' + r.tag + ' · ' : '') + 'updated ' + BC.ui.fmtTime(r.updated), ' ',
            h('button', { class: 'tiny', onclick: function () { data.records.splice(i, 1); dirty = true; render(); } }, 'Delete')),
          h('p', null, r.body || '')));
      });
      var title = h('input', { placeholder: 'Title' });
      var tag = h('input', { placeholder: 'Tag (optional)' });
      var text = h('textarea', { rows: 3, placeholder: 'Record text' });
      body.appendChild(h('div', { class: 'appform' }, title, tag, text,
        h('div', { class: 'btns' },
          h('button', { onclick: function () {
            if (!title.value.trim()) { BC.ui.toast('Title required', 'warn'); return; }
            data.records.push({ id: U.randomHex(4), title: title.value.trim(), tag: tag.value.trim(), body: text.value, updated: new Date().toISOString() });
            dirty = true; render();
          } }, 'Add record'),
          h('button', { class: 'primary', disabled: !dirty, onclick: save }, dirty ? 'Save & re-seal vault' : 'Saved'))));
    }

    app.confidential = { open: open, close: close };
    close();
  }

  BC.panels = BC.panels || {};
  BC.panels.confidential = { init: init };
})(window.BC = window.BC || {});
