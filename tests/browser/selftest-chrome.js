const { launch, connect, sleep } = require('./cdp.js');
(async () => {
  const path = require('path'), os = require('os'), fs = require('fs');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')), url = 'file://' + path.join(__dirname, '..', '..', 'index.html') + '?full#selftest';
  const { proc, wsUrl } = await launch(profile);
  const c = await connect(wsUrl);
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Page.navigate', { url });
  let res = null;
  for (let i = 0; i < 600 && !res; i++) { await sleep(500); try { res = await c.evaluate('window.BC_LAST_TEST_RESULT || null'); } catch (e) {} }
  const errs = c.events.filter(e => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
  console.log(res ? res.html : 'NO RESULT');
  console.log('JS errors:', errs.length, errs.map(e => JSON.stringify(e.params).slice(0, 400)).join('\n'));
  proc.kill();
})();
