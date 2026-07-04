// WS yayınını terminalden yoklama aracı: node scripts/wsprobe.mjs [url] [frameSayısı]
import WebSocket from 'ws';

const url = process.argv[2] ?? 'ws://localhost:8080/ws';
const maxFrames = Number(process.argv[3] ?? 5);
const ws = new WebSocket(url);
let frames = 0;

ws.on('message', (data) => {
  const m = JSON.parse(data);
  if (m.type === 'hello') {
    console.log(`HELLO kaynaklar=${Object.keys(m.sources_state)} seri=${Object.entries(m.series).map(([k, v]) => `${k}:${v.t.length}nokta`)} hatalar=${m.errors.length}`);
    return;
  }
  frames++;
  const r = m.sources_state.rocket;
  const deltaN = m.deltas ? Object.values(m.deltas).reduce((a, d) => a + d.length, 0) : 0;
  console.log(`FRAME faz=${r.phaseName} irtifa=${r.tel?.altitude?.toFixed(1) ?? '-'} vs=${r.vs} hz=${r.stats.hz} delta=${deltaN} olay=${m.events.length} hata=${m.errors.map((e) => e.code).join(',') || '-'}`);
  if (frames >= maxFrames) { ws.close(); process.exit(0); }
});
ws.on('error', (e) => { console.error('WS hata:', e.message); process.exit(1); });
