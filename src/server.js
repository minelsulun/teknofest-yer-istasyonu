// Giriş noktası: HTTP (statik panel + REST) + WS yayını + veri kaynağı seçimi.
//   node src/server.js                → panel açılır, porta UI'dan bağlanılır
//   node src/server.js --sim          → simüle uçuş (--rate, --time-scale, --faults, --seed)
//   node src/server.js --replay <dir> → kayıtlı oturumu birebir oynat

import express from 'express';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { CONFIG, ROOT } from './config.js';
import { Hub } from './state/hub.js';
import { FlightLogger } from './log/flightLogger.js';
import { ErrorEngine } from './errors/errorEngine.js';
import { CATALOG } from './errors/errorCodes.js';
import { Broadcaster } from './ws/broadcaster.js';
import { PortManager } from './serial/portManager.js';
import { Simulator } from './sim/simulator.js';
import { startReplay } from './log/replay.js';

const { values: args, positionals } = parseArgs({
  options: {
    sim: { type: 'boolean', default: false },
    replay: { type: 'boolean', default: false },
    rate: { type: 'string' },
    'time-scale': { type: 'string' },
    faults: { type: 'string' },
    seed: { type: 'string' },
    port: { type: 'string' },
  },
  allowPositionals: true,
});

// --- çekirdek kablolama ---------------------------------------------------
const logger = new FlightLogger(join(ROOT, 'logs'), {
  flushMs: CONFIG.log.flushMs,
  onError: (e) => engine?.trigger('E401', 'global', e.message),
});
const hub = new Hub({
  config: CONFIG,
  logger,
  onDecodeError: (source, e) => engine.trigger('E402', source, e.message),
});
const engine = new ErrorEngine(CONFIG, { onEvent: (ev) => hub.event(ev) });
const portManager = new PortManager({ hub, engine });

let sim = null;
let replayHandle = null;

function startSim(opts = {}) {
  if (sim) return false;
  sim = new Simulator({
    config: CONFIG,
    rateHz: opts.rateHz ?? (args.rate ? Number(args.rate) : undefined),
    timeScale: opts.timeScale ?? (args['time-scale'] ? Number(args['time-scale']) : 1),
    seed: opts.seed ?? (args.seed ? Number(args.seed) : 1907),
    faults: opts.faults ?? (args.faults ? args.faults.split(',') : []),
    onBytes: (source, buf) => hub.ingest(source, buf),
    onInfo: (msg) => hub.event({ kind: 'sim', severity: 'INFO', message: msg }),
  });
  sim.start();
  return true;
}

function stopSim() {
  if (!sim) return false;
  sim.stop();
  sim = null;
  return true;
}

// Hata motoru tiki: 200 ms
setInterval(() => {
  const ctx = {};
  for (const [name, src] of Object.entries(hub.sources)) {
    ctx[name] = {
      source: name,
      expected: sim !== null || replayHandle !== null || portManager.isOpen(name) || portManager.anyOpen(),
      tel: src.flight.tel,
      gps: src.flight.gps,
      flight: src.flight,
      stats: src.stats,
      framerStats: src.framer.stats,
    };
  }
  engine.tick(ctx, hub.now());
}, 200);

// --- HTTP + REST ------------------------------------------------------------
const app = express();
app.use(express.json());
app.use(express.static(join(ROOT, 'public')));
app.use('/assets', express.static(join(ROOT, 'assets')));

// OSM karo önbellek proxy'si: önce yerel tiles/, yoksa (internet varsa) OSM'den indirip
// KAYDEDER — evde haritada gezinilen her bölge otomatik önbelleğe girer, sahada
// internetsiz çalışır. Toplu ön-indirme: npm run tiles
app.get('/tiles/:z/:x/:file', async (req, res) => {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number((req.params.file ?? '').replace(/\.png$/, ''));
  if (![z, x, y].every(Number.isInteger) || z < 3 || z > 17 || x < 0 || y < 0) {
    return res.status(400).end();
  }
  const file = join(ROOT, 'tiles', String(z), String(x), `${y}.png`);
  res.set('Cache-Control', 'public, max-age=86400');
  if (existsSync(file)) return res.sendFile(file);
  try {
    const r = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
      headers: { 'User-Agent': 'teknofest-yer-istasyonu/1.0 (ogrenci-roket-yarismasi; cevrimdisi onbellek)' },
    });
    if (!r.ok) return res.status(404).end();
    const buf = Buffer.from(await r.arrayBuffer());
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
    res.type('png').send(buf);
  } catch {
    res.status(404).end(); // çevrimdışı ve önbellekte yok — harita vektörleri yine çizilir
  }
});

app.get('/api/ports', async (_req, res) => {
  try {
    res.json({ ports: await portManager.list(), open: portManager.status() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/connect', async (req, res) => {
  const { source, path, baudRate } = req.body ?? {};
  if (!CONFIG.sources[source] || !path) return res.status(400).json({ error: 'source ve path gerekli' });
  if (sim) {
    engine.trigger('E403', source, 'mock açıkken gerçek port bağlantısı');
    return res.status(409).json({ error: 'Simülatör çalışıyor — önce durdurun (E403)' });
  }
  try {
    await portManager.open(source, path, Number(baudRate) || CONFIG.serial.defaultBaud);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/disconnect', (req, res) => {
  const { source } = req.body ?? {};
  portManager.close(source);
  hub.event({ kind: 'port', source, severity: 'INFO', message: `${source} bağlantısı kapatıldı` });
  res.json({ ok: true });
});

app.post('/api/mock', (req, res) => {
  const { action, rateHz, timeScale, faults, seed } = req.body ?? {};
  if (action === 'start') {
    if (!startSim({ rateHz, timeScale, faults, seed })) return res.status(409).json({ error: 'zaten çalışıyor' });
    return res.json({ ok: true });
  }
  if (action === 'stop') return res.json({ ok: stopSim() });
  res.status(400).json({ error: 'action: start|stop' });
});

app.post('/api/t0', (_req, res) => {
  hub.setT0All();
  res.json({ ok: true });
});

app.post('/api/ack', (req, res) => {
  const { code, source } = req.body ?? {};
  res.json({ ok: engine.ack(code, source) });
});

app.get('/api/errors/catalog', (_req, res) => res.json(CATALOG));

app.get('/api/health', (_req, res) => {
  res.json({
    mode: sim ? 'sim' : replayHandle ? 'replay' : 'serial',
    clients: broadcaster.clientCount(),
    sources: hub.snapshot(),
    errors: engine.active(),
    logDir: logger.dir,
  });
});

const httpServer = createServer(app);
const broadcaster = new Broadcaster({ httpServer, hub, engine, config: CONFIG });

// --- başlangıç modu ---------------------------------------------------------
if (args.sim) startSim();
if (args.replay) {
  const dir = positionals[0];
  if (!dir) { console.error('kullanım: npm run replay -- logs/<oturum>'); process.exit(1); }
  replayHandle = startReplay({
    dir,
    sources: Object.keys(CONFIG.sources),
    hub,
    timeScale: args['time-scale'] ? Number(args['time-scale']) : 1,
    onInfo: (msg) => hub.event({ kind: 'replay', severity: 'INFO', message: msg }),
    onDone: () => { replayHandle = null; },
  });
}

const httpPort = args.port ? Number(args.port) : CONFIG.http.port;
httpServer.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`HATA: ${httpPort} portu dolu — başka bir yer istasyonu açık olabilir. (--port ile değiştirilebilir)`);
    process.exit(1);
  }
  throw e;
});
httpServer.listen(httpPort, () => {
  console.log('──────────────────────────────────────────────');
  console.log('  TEKNOFEST Yer İstasyonu');
  console.log(`  Panel  : http://localhost:${httpPort}`);
  console.log(`  Mod    : ${sim ? 'SİMÜLASYON' : args.replay ? 'REPLAY' : 'SERİ PORT (UI\'dan bağlan)'}`);
  console.log(`  Kayıt  : ${logger.dir}`);
  console.log('──────────────────────────────────────────────');
});

process.on('SIGINT', () => {
  console.log('\nkapatılıyor: loglar yazılıyor...');
  stopSim();
  replayHandle?.stop();
  portManager.closeAll();
  broadcaster.close();
  logger.close();
  process.exit(0);
});
