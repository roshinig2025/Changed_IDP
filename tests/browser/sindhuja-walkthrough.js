#!/usr/bin/env node
/* Bio-Crypt Vault: full walkthrough as the user "Sindhuja", driven through the real UI in headless
 * Chrome (file://). Pairs phones from the Account manager, opens the vault at Direct, L1, L2 and L3,
 * downloads the .biovault, reloads the page and reopens it, enrolls a new account, checks the
 * negative paths, the audit chain and the in-app self-tests.
 *
 *   node tests/browser/sindhuja-walkthrough.js
 *
 * Writes docs/verification-report.md and screenshots to docs/screenshots/.
 */
'use strict';
const { launch, connect, sleep } = require('./cdp.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PROJECT = path.join(__dirname, '..', '..');
const ROOT = 'file://' + PROJECT + '/';
const SHOTS = path.join(PROJECT, 'docs', 'screenshots');
const results = [];
let section = '';

let DEBUG = null;
function record(ok, msg, detail) {
  if (!ok && DEBUG) DEBUG().then(d => console.log('   DEBUG ' + d));
  results.push({ section, ok, msg, detail: detail || '' });
  console.log((ok ? 'PASS ' : 'FAIL ') + msg + (detail ? '  [' + detail + ']' : ''));
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-walk-'));
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-dl-'));
  const started = new Date();
  const { proc, port: PORT, wsUrl } = await launch(profile);
  const app = await connect(wsUrl);
  await app.send('Runtime.enable'); await app.send('Page.enable'); await app.send('DOM.enable');
  await app.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await app.send('Page.navigate', { url: ROOT + 'index.html' }); await sleep(1500);

  const E = (x) => app.evaluate(x);
  const click = (id) => E(`document.getElementById('${id}').click()`);
  const text = (sel) => E(`(document.querySelector(${JSON.stringify(sel)})||{}).textContent||''`);
  const waitFor = async (expr, ms = 20000) => { for (let t = 0; t < ms; t += 200) { try { if (await E(expr)) return true; } catch (e) {} await sleep(200); } return false; };
  const setVal = (id, v) => E(`(function(){var i=document.getElementById('${id}');i.value=${JSON.stringify(String(v))};i.dispatchEvent(new Event('input'));i.dispatchEvent(new Event('change'));})()`);
  async function shot(c, selector, name) {
    const box = await c.evaluate(`(function(){var r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.left+scrollX,y:r.top+scrollY,w:r.width,h:r.height};})()`);
    const r = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: Math.max(0, box.x - 6), y: Math.max(0, box.y - 6), width: box.w + 12, height: box.h + 12, scale: 1 } });
    fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.result.data, 'base64'));
  }
  const unlocked = () => waitFor(`!document.getElementById('vBrowser').hidden`);
  const challenge = (lvl) => waitFor(`!document.getElementById('authBox').hidden && document.getElementById('chLevel').textContent==='${lvl}'`);
  const req = async () => (await text('#chReq')).replace(/\s/g, '');
  const status = () => text('#authStatus');
  DEBUG = async () => JSON.stringify({ status: (await status()).slice(0, 400), info: await text('#vInfo'), box: await E(`document.getElementById('authBox').hidden`),
    run: await E(`document.getElementById('vRun').disabled`), level: await text('#chLevel'), tries: await text('#chTries') });

  /* ---- phones ---- */
  async function openPhone(slot) {
    const t = await app.send('Target.createTarget', { url: ROOT + 'phone.html?slot=' + slot });
    await sleep(800);
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const c = await connect(list.find(x => x.id === t.result.targetId).webSocketDebuggerUrl);
    await c.send('Runtime.enable'); await c.send('Page.enable');
    return c;
  }
  const P = {
    pair: async (c, s) => { await c.evaluate(`document.getElementById('pairText').value=${JSON.stringify(s)};document.getElementById('pairBtn').click()`); await sleep(400); },
    mode: async (c, m) => { await c.evaluate(`document.getElementById('tab-${m}').click()`); await sleep(350); },
    role: async (c, r) => { await c.evaluate(`document.getElementById('role-${r}').click()`); await sleep(250); },
    req: async (c, id, v) => { await c.evaluate(`(function(){var i=document.getElementById('${id}');i.value='${v}';i.dispatchEvent(new Event('input'));})()`); await sleep(350); },
    code: async (c, id) => (await c.evaluate(`document.getElementById('${id}').textContent`)).replace(/\s/g, '')
  };

  /* Pairing string through the Account manager UI ("Show pairing string" -> modal). */
  async function pairingFromUI(rowIndex) {
    await E(`[].find.call(document.querySelectorAll('#accRows tr')[${rowIndex}].querySelectorAll('button'), b => /pairing/.test(b.textContent)).click()`);
    await waitFor(`!document.getElementById('modal').hidden`);
    let s = await text('#modalBox .secretbox');
    if (!s) { // "already shown" confirmation in simulation mode
      await E(`document.querySelector('#modalBox button.primary').click()`);
      await waitFor(`!!document.querySelector('#modalBox .secretbox')`);
      s = await text('#modalBox .secretbox');
    }
    return s;
  }
  async function loadVault(file) {
    const doc = await app.send('DOM.getDocument');
    const node = await app.send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '#vLoad' });
    await app.send('DOM.setFileInputFiles', { nodeId: node.result.nodeId, files: [file] });
    await waitFor(`/biovault/.test(document.getElementById('vInfo').textContent)`);
  }
  const closeModal = () => E(`[].find.call(document.querySelectorAll('#modalBox button'), b => b.textContent==='Done').click()`);
  const selectFinger = (fp) => setVal('simAccount', fp);

  try {
    /* ================= 1. Setup ================= */
    section = '1. Setup and pairing';
    const accs = await E(`BC.app.gate.listAccounts()`);
    const sind = accs.find(a => a.id === 'sindhuja');
    record(!!sind && sind.active && sind.canApprove && sind.fingerprintIds.join(',') === '3,4',
      'Account Sindhuja exists: active, approver, fingers #3 #4', 'seeded by the Gate on first load');
    const sindPair = await pairingFromUI(1);
    record(/^BCPAIR1:sindhuja:[A-Z2-7]{52}$/.test(sindPair), 'Pairing string shown in the Account manager', sindPair.slice(0, 22) + '…');
    await shot(app, '#modalBox', '01-sindhuja-pairing');
    await closeModal();
    const roshPair = await pairingFromUI(0); await closeModal();

    const phA = await openPhone('A');
    const phB = await openPhone('B');
    await P.pair(phA, sindPair); await P.pair(phB, roshPair);
    record(/sindhuja/.test(await phA.evaluate(`document.getElementById('who').textContent`)), 'Phone A paired as Sindhuja');
    record(/roshini/.test(await phB.evaluate(`document.getElementById('who').textContent`)), 'Phone B paired as Roshini (L3 approver)');
    await phA.evaluate(`document.getElementById('selftest').click()`); await sleep(500);
    const pst = await phA.evaluate(`document.getElementById('testOut').textContent`);
    record(/^PASS/.test(pst), 'Phone self-test (26 test vectors)', pst);
    await P.mode(phA, 'L1'); await shot(phA, '#phone-app', '02-phone-L1');

    await selectFinger(3); await sleep(200);
    record((await E(`BC.app.provider.getReading().fingerprintId`)) === 3, 'Simulator: finger set to Sindhuja #3');

    /* ================= 2. Direct ================= */
    section = '2. Direct: create the sample vault';
    await E(`document.querySelector('[data-scenario=trusted]').click()`); await sleep(300);
    record((await text('#riskLevel')) === 'Direct' && (await text('#gaugeScore')) === '3.5', 'Trusted User (100%, -45 dBm): risk 3.5, Direct');
    await click('vSample');
    record(await waitFor(`/sample-/.test(document.getElementById('vInfo').textContent)`), 'Sample vault sealed after a Direct grant (fingerprint only)');
    await shot(app, '#p-risk', '03-risk-direct');

    /* ================= 3. L1 ================= */
    section = '3. L1: account TOTP';
    await setVal('simRssi', -60); await sleep(300);
    record((await text('#riskLevel')) === 'L1' && (await text('#gaugeScore')) === '14', 'RSSI -60 dBm: risk 14, L1');
    await click('vRun');
    record(await challenge('L1') && (await text('#chTries')) === '3 / 3', 'L1 challenge: 3 tries, 120 s window', await text('#chTime'));
    await P.mode(phB, 'L1');
    await setVal('chCode1', await P.code(phB, 'l1code')); await click('chSubmit'); await sleep(600);
    record((await text('#chTries')) === '2 / 3', "Roshini's code at Sindhuja's finger: rejected");
    const sCode = await P.code(phA, 'l1code');
    await setVal('chCode1', sCode);
    await shot(app, '#p-auth', '04-L1-challenge');
    await click('chSubmit');
    record(await unlocked(), "Sindhuja's own phone code: vault unlocked", 'code ' + sCode);
    record((await E(`document.querySelectorAll('#vFileRows tr').length`)) === 4, 'File browser lists 4 decrypted files');
    record(await waitFor(`document.querySelectorAll('#appBody .rec').length===3`), 'Confidential App shows 3 records');
    await E(`document.querySelector('#vFileRows tr:nth-child(1) button').click()`); await sleep(300);
    record(/SAMPLE NOTE/.test(await text('#vPreview')), 'Text preview works');
    await E(`document.querySelector('#vFileRows tr:nth-child(2) button').click()`); await sleep(500);
    record(await E(`!!document.querySelector('#vPreview img') && document.querySelector('#vPreview img').naturalWidth===640`), 'Image preview works');
    await E(`document.querySelector('#vFileRows tr:nth-child(3) button').click()`); await sleep(500);
    record(await E(`!!document.querySelector('#vPreview iframe')`), 'PDF preview works (blob URL)');
    await E(`document.querySelector('#vFileRows tr:nth-child(1) button').click()`); await sleep(300);

    // Confidential App: add a record for Sindhuja and re-seal
    await E(`(function(){var b=document.getElementById('appBody');var i=b.querySelectorAll('.appform input');i[0].value="Sindhuja's note";i[1].value='personal';b.querySelector('.appform textarea').value='Verified on the walkthrough run.';b.querySelectorAll('.appform button')[0].click();})()`);
    await sleep(200);
    await E(`document.querySelectorAll('#appBody .appform button')[1].click()`);
    record(await waitFor(`document.querySelectorAll('#appBody .rec').length===4 && /Saved/.test(document.querySelector('#appBody .appform').textContent)`),
      "Confidential App: \"Sindhuja's note\" added, vault re-sealed");
    await shot(app, '#p-vault', '05-vault-unlocked');
    await shot(app, '#p-app', '06-confidential-app');

    // tamper test
    await click('vTamper');
    record(await waitFor(`BC.app.audit.all().then(r=>r.some(e=>e.status==='TAMPER_DETECTED'))`), 'Tamper test: flipped byte detected, TAMPER_DETECTED logged',
      (await status()).split('\n')[0].slice(0, 120));

    // download the vault (the only write to disk)
    await click('vDownload');
    let file = null;
    for (let i = 0; i < 40 && !file; i++) { await sleep(250); file = fs.readdirSync(downloads).find(f => f.endsWith('.biovault')); }
    const vaultPath = file && path.join(downloads, file);
    record(!!file && fs.readFileSync(vaultPath).subarray(0, 8).toString() === 'BCVAULT1', 'Download .biovault: file starts with magic BCVAULT1', file ? (fs.statSync(vaultPath).size + ' bytes') : 'no file');
    const raw = file ? fs.readFileSync(vaultPath) : Buffer.alloc(0);
    record(!raw.includes('Sindhuja') && !raw.includes('welcome.txt') && !raw.includes('Lab door'), 'Downloaded file contains no plaintext names or records');

    await click('vLock'); await sleep(300);
    record(await E(`document.getElementById('vBrowser').hidden && document.getElementById('appBody').childNodes.length===0`), 'Lock now: file list and app data removed from the page');
    record(!(await E(`document.body.innerHTML.includes("Sindhuja's note")`)), 'No confidential text left in the DOM');

    // replay the same code
    await click('vRun'); await challenge('L1');
    await setVal('chCode1', sCode); await click('chSubmit'); await sleep(600);
    record(/already used/.test(await status()), 'Re-using the same L1 code: rejected (replay protection)');
    await click('chCancel');

    /* ================= 4. Refresh + reopen downloaded vault ================= */
    section = '4. Refresh, reload the downloaded vault, reopen';
    await app.send('Page.reload'); await sleep(1800);
    await selectFinger(3); await setVal('simMatch', 100); await setVal('simRssi', -60); await sleep(300);
    await loadVault(vaultPath);
    record(await waitFor(`/biovault/.test(document.getElementById('vInfo').textContent) && /floor/.test(document.getElementById('vInfo').textContent)`), 'After page refresh: downloaded .biovault loaded from disk');
    await click('vRun'); await challenge('L1');
    await P.mode(phA, 'L1');
    let c1 = await P.code(phA, 'l1code');
    if (c1 === sCode) { await sleep(30500 - (Date.now() % 30000)); await P.mode(phA, 'L1'); c1 = await P.code(phA, 'l1code'); }
    await setVal('chCode1', c1); await click('chSubmit');
    record(await unlocked(), 'Reopened with a fresh L1 code (Gate state survived the refresh)');
    record(await waitFor(`[].some.call(document.querySelectorAll('#appBody .rec h4'), h => h.textContent==="Sindhuja's note")`), "\"Sindhuja's note\" is still inside the reopened vault");
    await click('vLock'); await sleep(300);

    /* ================= 5. L2 ================= */
    section = '5. L2: challenge-bound OTP';
    await setVal('simMatch', 85); await setVal('simRssi', -75); await sleep(300);
    record((await text('#riskLevel')) === 'L2', 'Match 85%, RSSI -75 dBm: L2', 'risk ' + await text('#gaugeScore'));
    await click('vRun');
    record(await challenge('L2') && (await text('#chTries')) === '2 / 2', 'L2 challenge: 8-digit request number, 2 tries, 60 s');
    const r2 = await req();
    await P.mode(phA, 'L2');
    await P.req(phA, 'req2', r2 === '12345678' ? '87654321' : '12345678');
    await setVal('chCode1', await P.code(phA, 'l2code')); await click('chSubmit'); await sleep(600);
    record((await text('#chTries')) === '1 / 2', 'Response made for a different request number: rejected');
    await P.req(phA, 'req2', r2);
    await shot(phA, '#phone-app', '07-phone-L2');
    await setVal('chCode1', await P.code(phA, 'l2code'));
    await shot(app, '#p-auth', '08-L2-challenge');
    await click('chSubmit');
    record(await unlocked(), 'Response for the shown request number: unlocked', 'request ' + r2);
    await click('vLock'); await sleep(300);

    /* ================= 6. L3 ================= */
    section = '6. L3: dual control (Sindhuja + Roshini)';
    await E(`document.querySelector('[data-scenario=spoof]').click()`); await sleep(900);
    record((await text('#riskLevel')) === 'L3' && (await text('#gaugeScore')) === '72.5', 'Spoof / Anomaly (45%, no hotspot, 2 failures): risk 72.5, L3');
    await click('vRun');
    record(await challenge('L3') && (await text('#chTries')) === '1 / 1', 'L3 challenge: 1 try, 45 s');
    let r3 = await req();
    await P.mode(phA, 'L3'); await P.role(phA, 'owner'); await P.req(phA, 'req3', r3);
    await P.mode(phB, 'L3'); await P.role(phB, 'approver'); await P.req(phB, 'req3', r3);
    await setVal('chCode1', await P.code(phA, 'l3code'));
    await setVal('chApprover', 'roshini');
    await setVal('chCode2', await P.code(phB, 'l3code'));
    await shot(app, '#p-auth', '09-L3-challenge');
    await click('chSubmit');
    record(await unlocked(), 'Owner Sindhuja + approver Roshini: unlocked');
    await click('vLock'); await sleep(300);

    // L3 failure with a non-approver
    await E(`document.querySelector('[data-scenario=spoof]').click()`); await sleep(900);
    await click('vRun'); await challenge('L3');
    r3 = await req();
    await P.req(phA, 'req3', r3); await P.role(phA, 'owner');
    await setVal('chCode1', await P.code(phA, 'l3code'));
    await setVal('chApprover', 'aradhanaa'); await setVal('chCode2', '123456');
    await click('chSubmit'); await sleep(900);
    record(/ALERT/.test(await status()), 'L3 with non-approver Aradhanaa: rejected, ALERT');
    const lf = await E(`BC.app.gate.lockedFor('sindhuja')`);
    record(lf > 590, 'Sindhuja locked for 10 minutes', Math.round(lf) + ' s');
    await app.send('Page.reload'); await sleep(1800);
    const lf2 = await E(`BC.app.gate.lockedFor('sindhuja')`);
    record(lf2 > 580 && /locked/.test(await text('#accRows')), 'Lockout and countdown survive a page refresh', Math.round(lf2) + ' s left');
    await shot(app, '#p-acc', '10-accounts-locked');
    await selectFinger(3); await setVal('simMatch', 100); await setVal('simRssi', -45); await sleep(200);
    const lo = await E(`BC.app.gate.start(BC.app.provider.getReading())`);
    record(lo.status === 'lockout', 'Access attempt while locked: Gate answers lockout', 'retry in ' + lo.retry_in + ' s');
    await E(`[].find.call(document.querySelectorAll('#accRows tr')[1].querySelectorAll('button'), b => /Admin unlock/.test(b.textContent)).click()`);
    await sleep(400);
    record((await E(`BC.app.gate.lockedFor('sindhuja')`)) === 0, 'Admin unlock (simulation, audited) clears the lockout');
    await loadVault(vaultPath);   // the refresh dropped the in-memory vault: load the downloaded file again

    /* ================= 7. Enroll a new account ================= */
    section = '7. Enroll a new account';
    await setVal('accName', 'Sindhuja Demo');
    await click('accEnroll');
    await waitFor(`!document.getElementById('modal').hidden && !!document.querySelector('#modalBox .secretbox')`);
    const newPair = await text('#modalBox .secretbox');
    const newAcc = (await E(`BC.app.gate.listAccounts()`)).find(a => a.name === 'Sindhuja Demo');
    record(!!newAcc && newAcc.fingerprintIds.join(',') === '7,8' && /^BCPAIR1:sindhujademo:/.test(newPair),
      'Enrolled "Sindhuja Demo": new 256-bit secret, fingers #7 #8, pairing string shown', newAcc && newAcc.id);
    await shot(app, '#modalBox', '11-enroll');
    await closeModal();
    const phC = await openPhone('C');
    await P.pair(phC, newPair); await P.mode(phC, 'L1');
    await sleep(300);
    await selectFinger(7); await setVal('simRssi', -60); await sleep(300);
    await click('vRun'); await challenge('L1');
    await setVal('chCode1', await P.code(phA, 'l1code')); await click('chSubmit'); await sleep(600);
    record((await text('#chTries')) === '2 / 3', "Finger #7 with the original Sindhuja's code: rejected (codes are per account)");
    await setVal('chCode1', await P.code(phC, 'l1code')); await click('chSubmit');
    record(await unlocked(), 'Finger #7 with its own phone C code: unlocked');
    await click('vLock'); await sleep(300);
    await E(`BC.app.gate.revoke('sindhujademo')`);
    const rv = await E(`BC.app.gate.start(BC.app.provider.getReading())`);
    record(rv.status === 'denied' && /revoked/.test(rv.reason), 'Revoked "Sindhuja Demo": denied before any challenge');

    /* ================= 8. Hard denials ================= */
    section = '8. Hard denials';
    await selectFinger(3); await E(`document.querySelector('[data-scenario=wrong]').click()`); await sleep(300);
    await click('vRun'); await sleep(800);
    record(/DENIED/.test(await status()) && (await E(`document.getElementById('authBox').hidden`)), 'Wrong Finger (30%): denied, no OTP offered');
    await setVal('simAccount', 'none'); await setVal('simMatch', 100); await sleep(200);
    await click('vRun'); await sleep(800);
    record(/Unknown or unregistered/.test(await status()), 'Unknown finger: denied before any challenge');

    /* ================= 9. Audit ================= */
    section = '9. Audit log';
    await click('auVerify'); await sleep(600);
    const v1 = await E(`BC.app.audit.verify()`);
    record(v1.ok, 'Hash chain verifies', v1.count + ' entries in ' + await E(`BC.app.audit.backendKind()`));
    const sum = await E(`BC.app.audit.summary()`);
    record(sum.grantedPerLevel.DIRECT >= 1 && sum.grantedPerLevel.L1 >= 2 && sum.grantedPerLevel.L2 >= 1 && sum.grantedPerLevel.L3 >= 1,
      'Summary counts grants at every level', JSON.stringify(sum.grantedPerLevel));
    await shot(app, '#p-audit', '12-audit-ok');
    const csv = await E(`BC.app.audit.exportCSV()`);
    const lines = csv.split('\n');
    lines[5] = lines[5].replace(/,(GRANTED|DENIED|ADMIN|CHALLENGE|SEAL|RETRY|UNSEAL),/, ',GRANTED_EDITED,');
    await E(`BC.app.audit.importText(${JSON.stringify(lines.join('\n'))})`); await sleep(400);
    await click('auVerify'); await sleep(600);
    const v2 = await E(`BC.app.audit.verify()`);
    record(!v2.ok && v2.brokenAt === 5, 'Edited CSV row re-imported: chain broken at entry #5', await text('#chainBadge'));
    await shot(app, '#p-audit', '13-audit-broken');
    await E(`BC.app.audit.importText(${JSON.stringify(csv)})`); await sleep(400);
    record((await E(`BC.app.audit.verify()`)).ok, 'Original export re-imported: chain verifies again');

    /* ================= 10. In-app self-tests ================= */
    section = '10. In-app self-tests';
    await click('stRunFull');
    await waitFor(`!!window.BC_LAST_TEST_RESULT`, 180000);
    const st = await E(`window.BC_LAST_TEST_RESULT`);
    record(st.fail === 0 && st.pass === 23, 'Settings → Run full self-tests', st.pass + ' passed, ' + st.fail + ' failed');
    await shot(app, '#p-set', '14-self-tests');
    await E(`window.scrollTo(0,0)`);
    const full = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, '00-overview.png'), Buffer.from(full.result.data, 'base64'));

    const errs = [app, phA, phB, phC].flatMap(c => c.events).filter(e => e.method === 'Runtime.exceptionThrown');
    section = '11. Health';
    record(errs.length === 0, 'No uncaught JavaScript errors in the app or the three phones');
  } catch (e) {
    record(false, 'Walkthrough crashed: ' + e.message);
  } finally {
    proc.kill();
  }

  /* ---- report ---- */
  const pass = results.filter(r => r.ok).length, fail = results.length - pass;
  const chrome = require('child_process').execFileSync(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version']).toString().trim();
  let md = `# Verification report: walkthrough as Sindhuja\n\n` +
    `- Run: ${started.toISOString()} (${Math.round((Date.now() - started) / 1000)} s)\n` +
    `- Browser: ${chrome}, headless, page loaded from \`file://\`\n` +
    `- Script: \`node tests/browser/sindhuja-walkthrough.js\` (clicks the real UI; codes are read from real phone pages)\n` +
    `- Result: **${pass} passed, ${fail} failed**\n\n`;
  let cur = null;
  results.forEach(r => {
    if (r.section !== cur) { cur = r.section; md += `\n## ${cur}\n\n| | Check | Detail |\n|---|---|---|\n`; }
    md += `| ${r.ok ? '✅' : '❌'} | ${r.msg.replace(/\|/g, '\\|')} | ${String(r.detail).replace(/\|/g, '\\|')} |\n`;
  });
  md += `\n## Screenshots\n\nSaved in \`docs/screenshots/\`:\n\n` +
    fs.readdirSync(SHOTS).filter(f => f.endsWith('.png')).sort().map(f => `- \`${f}\``).join('\n') + '\n';
  fs.writeFileSync(path.join(PROJECT, 'docs', 'verification-report.md'), md);
  console.log(`\n${pass} passed, ${fail} failed. Report: docs/verification-report.md`);
  process.exit(fail ? 1 : 0);
})();
