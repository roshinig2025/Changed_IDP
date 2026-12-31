/* Headless Chrome driver over the DevTools protocol (Node >= 22). macOS Chrome path; set CHROME env to override. */
// Minimal CDP driver: launch headless Chrome, open a URL, evaluate expressions.
const { spawn } = require('child_process');
const fs = require('fs');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
/* The port argument is ignored: Chrome picks a free port (--remote-debugging-port=0) and writes it to
 * <profile>/DevToolsActivePort, so a leftover browser from an earlier run can never be attached to.
 * The browser is killed when this Node process exits, even after Ctrl-C or a broken pipe. */
async function launch(profile) {
  const path = require('path');
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1600,1400', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
  const kill = () => { try { proc.kill(); } catch (e) {} };
  process.on('exit', kill);
  ['SIGINT', 'SIGTERM', 'SIGPIPE', 'SIGHUP'].forEach(sig => process.on(sig, () => { kill(); process.exit(1); }));
  for (let i = 0; i < 75; i++) {
    try {
      const port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = j.find(x => x.type === 'page');
      if (p) return { proc, port, wsUrl: p.webSocketDebuggerUrl };
    } catch (e) {}
    await new Promise(r => setTimeout(r, 200));
  }
  kill();
  throw new Error('chrome did not start');
}
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else events.push(d); };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800)); return r.result.result.value; };
  return { ws, send, evaluate, events };
}
module.exports = { launch, connect, sleep: (ms) => new Promise(r => setTimeout(r, ms)) };
