#!/usr/bin/env node
/* Runs the same self-tests as the browser panel, in Node (>= 20), using Node's WebCrypto.
 *   node tests/run-node.js            (includes the 50 MB test and all 101 header-byte flips)
 *   node tests/run-node.js --quick    (skips the 50 MB test)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const files = [
  'js/config.js', 'js/core/util.js', 'js/core/otp.js', 'js/core/risk-engine.js', 'js/core/release.js',
  'js/core/gate.js', 'js/core/vault.js', 'js/core/audit.js', 'tests/test-vectors.js', 'js/phone/phone.js',
  'tests/self-tests.js'
];

const ctx = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, performance,
  crypto: globalThis.crypto, TextEncoder, TextDecoder, URLSearchParams, Promise
};
ctx.window = ctx;
vm.createContext(ctx);
for (const f of files) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });

const quick = process.argv.includes('--quick');
(async () => {
  const results = await ctx.BC.selfTests.run({ full: true, skipBig: quick, onResult: (r) => {
    const mark = r.pass === null ? 'SKIP' : r.pass ? 'PASS' : 'FAIL';
    console.log(`${mark}  ${r.name}${r.ms !== undefined ? ` (${r.ms} ms)` : ''}\n      ${r.detail}`);
  } });
  const failed = results.filter(r => r.pass === false).length;
  const passed = results.filter(r => r.pass === true).length;
  console.log(`\n${passed} passed, ${failed} failed, ${results.length - passed - failed} skipped`);
  process.exit(failed ? 1 : 0);
})();
