// Headless real-browser check, one at a time (lock): node tools/run.mjs <script.js> [out.png] [quality=low] [query]
// <script.js> is evaluated in the page once loaded (top-level await OK, last expression is printed as JSON). `__campus` = ctx.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
const [script, png, q = 'low', query = ''] = process.argv.slice(2), lock = path.join(os.tmpdir(), 'campus-run.lock'), sleep = ms => new Promise(r => setTimeout(r, ms));
for (let n = 0; ; n++) { try { fs.mkdirSync(lock); break; } catch { try { if (Date.now() - fs.statSync(lock).mtimeMs > 100000) fs.rmdirSync(lock); } catch {} if (n > 400) { console.log('LOCK BUSY'); process.exit(2); } await sleep(700); } }
const port = 9700 + Math.floor(Math.random() * 200), prof = path.join(os.tmpdir(), 'campus-prof-' + port);
const ch = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--window-size=1280,720', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, 'about:blank']);
const errs = [], done = async code => { const gone = new Promise(r => ch.on('exit', r)); ch.kill(); await Promise.race([gone, sleep(3000)]); try { fs.rmdirSync(lock); } catch {} try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {} process.exit(code); };
setTimeout(() => { console.log('TIMEOUT 90 s', errs.slice(0, 8).join('\n')); done(1); }, 90000);
let ws, id = 0; const wait = new Map(), send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, replMode: true }); return r.result.exceptionDetails ? 'EXC ' + r.result.exceptionDetails.exception?.description : r.result.result.value; };
for (;;) { await sleep(300); try { const p = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); break; } } catch {} }
await new Promise(r => ws.onopen = r);
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) errs.push(d.params.type + ': ' + d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300)); else if (d.method === 'Runtime.exceptionThrown') errs.push('THROW ' + d.params.exceptionDetails.exception?.description?.slice(0, 300)); };
await send('Runtime.enable'); await send('Page.enable'); const t0 = Date.now(); await send('Page.navigate', { url: `http://localhost:8173/?q=${q}${query ? '&' + query : ''}` });
while (await ev('!!window.__ready') !== true) await sleep(200); console.log(q, 'ready in', (Date.now() - t0) / 1000, 's');
console.log(JSON.stringify(await ev(fs.readFileSync(script, 'utf8')), null, 1));
if (png && png !== '-') { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(png, Buffer.from(r.result.data, 'base64')); }
console.log([...new Set(errs)].slice(0, 12).join('\n') || 'no console errors or warnings'); await done(0);
