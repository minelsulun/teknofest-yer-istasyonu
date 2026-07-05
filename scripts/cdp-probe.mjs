// Headless Chrome CDP probu: konsol mesajlarını/istisnaları döker + ekran görüntüsü alır.
// Kullanım: önce Chrome'u --remote-debugging-port=9223 ile başlat, sonra:
//   node scripts/cdp-probe.mjs [hedefUrl] [pngYolu] [bekleMs] [önEvalJs]
// önEvalJs verilirse ekran görüntüsünden önce sayfada çalıştırılır (örn. bir düğmeye tıklamak).
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';

const targetUrl = process.argv[2] ?? 'http://localhost:8080';
const pngPath = process.argv[3] ?? 'cdp-shot.png';
const waitMs = Number(process.argv[4] ?? 7000);
const preEval = process.argv[5] ?? null;
const dbg = 'http://127.0.0.1:9223';

const list = await (await fetch(`${dbg}/json`)).json();
let target = list.find((t) => t.type === 'page');
if (!target) target = await (await fetch(`${dbg}/json/new?about:blank`, { method: 'PUT' })).json();

const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});

ws.on('message', (d) => {
  const m = JSON.parse(d);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled') {
    const args = m.params.args.map((a) => a.value ?? a.description ?? JSON.stringify(a)).join(' ');
    console.log(`CONSOLE[${m.params.type}]`, args.slice(0, 400));
  } else if (m.method === 'Runtime.exceptionThrown') {
    const e = m.params.exceptionDetails;
    console.log('EXCEPTION', e.text, e.exception?.description?.slice(0, 500) ?? '', `@${e.url}:${e.lineNumber}`);
  } else if (m.method === 'Log.entryAdded') {
    const e = m.params.entry;
    console.log(`LOG[${e.level}]`, e.text?.slice(0, 400), e.url ?? '');
  }
});

await new Promise((r) => ws.on('open', r));
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Page.navigate', { url: targetUrl });
await new Promise((r) => setTimeout(r, waitMs));
if (preEval) {
  await send('Runtime.evaluate', { expression: preEval });
  await new Promise((r) => setTimeout(r, 800));
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(pngPath, Buffer.from(shot.data, 'base64'));
console.log('screenshot:', pngPath);
process.exit(0);
