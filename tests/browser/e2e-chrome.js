const { launch, connect, sleep } = require('./cdp.js');
const fs = require('fs');
const path = require('path');
const ROOT = 'file://' + path.join(__dirname, '..', '..') + '/';
const out = (ok, msg) => console.log((ok ? 'PASS ' : 'FAIL ') + msg);
(async () => {
  const os = require('os');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')), shots = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-shots-'));
  console.log('screenshots: ' + shots);
  const { proc, port, wsUrl } = await launch(profile);
  const app = await connect(wsUrl);
  await app.send('Runtime.enable'); await app.send('Page.enable');
  await app.send('Page.navigate', { url: ROOT + 'index.html' }); await sleep(1500);
  const E = (x) => app.evaluate(x);
  const click = (id) => E(`document.getElementById('${id}').click()`);
  const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 200) { if (await E(expr)) return true; await sleep(200); } return false; };
  const shot = async (c, name) => { const r = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(`${shots}/${name}.png`, Buffer.from(r.result.data, 'base64')); };

  // phones
  async function phone(slot, accountId) {
    const t = await app.send('Target.createTarget', { url: ROOT + 'phone.html?slot=' + slot });
    await sleep(800);
    const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    const p = list.find(x => x.id === t.result.targetId);
    const c = await connect(p.webSocketDebuggerUrl); await c.send('Runtime.enable'); await c.send('Page.enable');
    const pairing = await E(`BC.app.gate.revealPairing('${accountId}', true).then(r => r.pairing)`);
    await c.evaluate(`document.getElementById('pairText').value = ${JSON.stringify(pairing)}; document.getElementById('pairBtn').click()`);
    await sleep(500);
    return c;
  }
  const phA = await phone('A', 'roshini');
  const phB = await phone('B', 'sindhuja');
  out(/roshini/.test(await phA.evaluate(`document.getElementById('who').textContent`)), 'phone A paired as roshini');
  const ptxt = (c, id) => c.evaluate(`document.getElementById('${id}').textContent.replace(/\\s/g,'')`);
  const pmode = (c, m) => c.evaluate(`document.getElementById('tab-${m}').click()`);
  const preq = async (c, id, req) => { await c.evaluate(`(function(){var i=document.getElementById('${id}');i.value='${req}';i.dispatchEvent(new Event('input'));})()`); await sleep(300); };
  const proleSet = (c, r) => c.evaluate(`document.getElementById('role-${r}').click()`);
  await phA.evaluate(`document.getElementById('selftest').click()`); await sleep(500);
  out(/PASS/.test(await phA.evaluate(`document.getElementById('testOut').textContent`)), 'phone self-test: ' + await phA.evaluate(`document.getElementById('testOut').textContent`));

  const sim = (patch) => E(`BC.app.provider.set(${JSON.stringify(patch)})`);
  const setCode = (id, v) => E(`document.getElementById('${id}').value='${v}'`);

  // 1. sample vault via Direct
  await E(`document.querySelector('[data-scenario=trusted]').click()`); await sleep(300);
  await click('vSample');
  out(await waitFor(`/sample-/.test(document.getElementById('vInfo').textContent)`), 'sample vault sealed at Direct (trusted user)');
  await shot(app, '1-sealed');

  // 2. L1 open with phone A code
  await sim({ rssi: -60 }); await sleep(200);
  await click('vRun');
  out(await waitFor(`!document.getElementById('authBox').hidden && document.getElementById('chLevel').textContent==='L1'`), 'L1 challenge shown');
  out((await E(`document.getElementById('chTries').textContent`)) === '3 / 3', 'L1 tries 3');
  // wrong account code first (phone B's L1 code)
  await pmode(phB, 'L1'); await sleep(400);
  await setCode('chCode1', await ptxt(phB, 'l1code')); await click('chSubmit'); await sleep(600);
  out((await E(`document.getElementById('chTries').textContent`)) === '2 / 3', "another account's code rejected (tries 2/3)");
  await pmode(phA, 'L1'); await sleep(400);
  const l1code = await ptxt(phA, 'l1code');
  await setCode('chCode1', l1code); await click('chSubmit');
  out(await waitFor(`!document.getElementById('vBrowser').hidden`), 'L1 + own phone code -> vault unlocked');
  out((await E(`document.getElementById('vFileRows').children.length`)) === 4, '4 files listed');
  out(await waitFor(`document.querySelectorAll('#appBody .rec').length === 3`), 'Confidential App shows 3 records after unlock');
  await E(`document.querySelector('#vFileRows tr:nth-child(1) button').click()`); await sleep(300);
  out(/SAMPLE NOTE/.test(await E(`document.getElementById('vPreview').textContent`)), 'text preview');
  await E(`document.querySelector('#vFileRows tr:nth-child(3) button').click()`); await sleep(500);
  out(await E(`!!document.querySelector('#vPreview iframe') && document.querySelector('#vPreview iframe').src.startsWith('blob:')`), 'PDF preview via blob URL');
  await E(`document.querySelector('#vFileRows tr:nth-child(2) button').click()`); await sleep(500);
  out(await E(`document.querySelector('#vPreview img') && document.querySelector('#vPreview img').naturalWidth === 640`), 'PNG preview renders');
  await shot(app, '2-unlocked');

  // tamper test
  await click('vTamper');
  out(await waitFor(`BC.app.audit.all().then(r => r.some(e => e.status==='TAMPER_DETECTED'))`), 'Tamper test -> TAMPER_DETECTED in audit');
  // confidential app edit + reseal
  await E(`(function(){var b=document.getElementById('appBody');var i=b.querySelectorAll('.appform input');i[0].value='E2E record';b.querySelector('.appform textarea').value='added by test';b.querySelectorAll('.appform button')[0].click();})()`);
  await sleep(200);
  await E(`document.querySelectorAll('#appBody .appform button')[1].click()`);
  out(await waitFor(`document.querySelectorAll('#appBody .rec').length === 4 && /Saved/.test(document.querySelector('#appBody .appform').textContent)`), 'Confidential App record saved + vault re-sealed');

  // lock
  await click('vLock'); await sleep(300);
  out(await E(`document.getElementById('vBrowser').hidden && document.getElementById('appBody').childNodes.length===0 && document.getElementById('vFileRows').childNodes.length===0`), 'Lock now wipes file list and app DOM');
  out(!(await E(`document.body.innerHTML.includes('Project budget')`)), 'no confidential record text in DOM after lock');

  // replay the same L1 code
  await click('vRun');
  await waitFor(`document.getElementById('chLevel').textContent==='L1'`);
  await setCode('chCode1', l1code); await click('chSubmit'); await sleep(600);
  out(/already used/.test(await E(`document.getElementById('authStatus').textContent`)), 'reused L1 code rejected (replay)');
  await click('chCancel');

  // 3. L2 with phone
  await sim({ matchScore: 85, rssi: -75 }); await sleep(200);
  await click('vRun');
  out(await waitFor(`document.getElementById('chLevel').textContent==='L2' && !document.getElementById('authBox').hidden`), 'L2 challenge shown (abandoned L1 counted)');
  const req = (await E(`document.getElementById('chReq').textContent`)).replace(/\s/g, '');
  out(/^\d{8}$/.test(req) && (await E(`document.getElementById('chTries').textContent`)) === '2 / 2', 'L2: request ' + req + ', 2 tries');
  await pmode(phA, 'L1'); await sleep(300);
  await setCode('chCode1', await ptxt(phA, 'l1code')); await click('chSubmit'); await sleep(600);
  out((await E(`document.getElementById('chTries').textContent`)) === '1 / 2', 'L1 code typed at L2 rejected');
  await pmode(phA, 'L2'); await preq(phA, 'req2', req);
  await setCode('chCode1', await ptxt(phA, 'l2code')); await click('chSubmit');
  out(await waitFor(`!document.getElementById('vBrowser').hidden`), 'L2 response from phone -> unlocked');
  await click('vLock'); await sleep(300);

  // 4. L3 success: spoof scenario
  await E(`BC.app.gate.adminUnlock('roshini')`);
  await E(`document.querySelector('[data-scenario=spoof]').click()`); await sleep(800);
  await click('vRun');
  out(await waitFor(`document.getElementById('chLevel').textContent==='L3' && !document.getElementById('authBox').hidden`), 'Spoof scenario -> L3 challenge');
  await shot(app, '3-L3-challenge');
  let req3 = (await E(`document.getElementById('chReq').textContent`)).replace(/\s/g, '');
  await pmode(phA, 'L3'); await proleSet(phA, 'owner'); await preq(phA, 'req3', req3);
  await pmode(phB, 'L3'); await proleSet(phB, 'approver'); await preq(phB, 'req3', req3);
  await setCode('chCode1', await ptxt(phA, 'l3code')); await setCode('chCode2', await ptxt(phB, 'l3code'));
  out((await E(`document.getElementById('chApprover').value`)) === 'sindhuja', 'approver dropdown defaults to eligible Sindhuja');
  await click('chSubmit');
  out(await waitFor(`!document.getElementById('vBrowser').hidden`), 'L3 owner + approver -> unlocked');
  await click('vLock'); await sleep(300);

  // 5. L3 failure: approver = owner
  await E(`document.querySelector('[data-scenario=spoof]').click()`); await sleep(800);
  await click('vRun');
  await waitFor(`document.getElementById('chLevel').textContent==='L3' && !document.getElementById('authBox').hidden`);
  req3 = (await E(`document.getElementById('chReq').textContent`)).replace(/\s/g, '');
  await preq(phA, 'req3', req3); await proleSet(phA, 'approver'); await sleep(300);
  const ownerAsApprover = await ptxt(phA, 'l3code');
  await proleSet(phA, 'owner'); await sleep(300);
  await setCode('chCode1', await ptxt(phA, 'l3code')); await setCode('chCode2', ownerAsApprover);
  await E(`document.getElementById('chApprover').value='roshini'`);
  await click('chSubmit'); await sleep(800);
  out(/ALERT/.test(await E(`document.getElementById('authStatus').textContent`)), 'L3 approver = owner -> ALERT');
  const lf = await E(`BC.app.gate.lockedFor('roshini')`);
  out(lf > 590, 'Roshini locked ' + Math.round(lf) + ' s');
  await shot(app, '4-alert');

  // 6. refresh: lockout survives
  await app.send('Page.reload'); await sleep(1800);
  const lf2 = await E(`BC.app.gate.lockedFor('roshini')`);
  out(lf2 > 580, 'after reload, still locked ' + Math.round(lf2) + ' s');
  out(/locked/.test(await E(`document.getElementById('accRows').textContent`)), 'accounts panel shows lock countdown after reload');
  out((await E(`BC.app.gate.start(BC.app.provider.getReading()).then(r => r.status)`)) === 'lockout', 'start() after reload -> lockout');

  // 7. revoked
  await E(`BC.app.gate.revoke('aradhanaa')`);
  const rv = await E(`BC.app.gate.start({fingerprintId:5,matchScore:100,rssi:-40,source:'simulated'})`);
  out(rv.status === 'denied' && /revoked/.test(rv.reason), 'revoked Aradhanaa denied: ' + rv.reason);
  await E(`BC.app.gate.reactivate('aradhanaa')`);

  // 8. audit chain (IndexedDB) verify, edit, import
  await sleep(500);
  const v1 = await E(`BC.app.audit.verify()`);
  out(v1.ok, 'audit chain verifies (' + v1.count + ' entries in ' + (await E(`BC.app.audit.backendKind()`)) + ')');
  const csv = await E(`BC.app.audit.exportCSV()`);
  const lines = csv.split('\n'); lines[3] = lines[3].replace(/,GRANTED,|,DENIED,|,ADMIN,|,CHALLENGE,|,SEAL,/, ',ALERT,');
  await E(`BC.app.audit.importText(${JSON.stringify(lines.join('\n'))})`); await sleep(500);
  const v2 = await E(`BC.app.audit.verify()`);
  out(!v2.ok && v2.brokenAt === 3, 'edited CSV row re-imported -> chain broken at #' + v2.brokenAt);
  await click('auVerify'); await sleep(400);
  out(/BROKEN/.test(await E(`document.getElementById('chainBadge').textContent`)), 'header badge: ' + await E(`document.getElementById('chainBadge').textContent`));
  await shot(app, '5-audit-broken');

  const errs = [app, phA, phB].flatMap(c => c.events).filter(e => e.method === 'Runtime.exceptionThrown');
  out(errs.length === 0, 'no uncaught JS exceptions' + (errs.length ? ': ' + JSON.stringify(errs[0].params).slice(0, 500) : ''));
  await phA.send('Page.navigate', { url: ROOT + 'phone.html?slot=A' }); await sleep(600);
  await pmode(phA, 'L1'); await sleep(400); await shot(phA, '6-phone');
  proc.kill();
})().catch(e => { console.error('E2E crashed', e); process.exit(1); });
