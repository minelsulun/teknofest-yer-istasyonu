// Gerçek seri portlar: kaynak başına bir port (protokolde kaynak ID'si yok!).
// USB çekilirse otomatik yeniden bağlanma denenir (3 sn arayla), E104 tetiklenir.
//
// serialport native modül içerir → TEMBEL yüklenir: mock/replay modunda hiç gerekmez
// ve native binding sorunlu bir makinede bile panel mock ile açılabilir kalır.

const RECONNECT_MS = 3000;

let SerialPort = null;
async function ensureSerialPort() {
  if (!SerialPort) ({ SerialPort } = await import('serialport'));
  return SerialPort;
}

export class PortManager {
  constructor({ hub, engine }) {
    this.hub = hub;
    this.engine = engine;
    this.ports = new Map(); // source → {port, path, baudRate, wantOpen, timer}
  }

  async list() {
    const ports = await (await ensureSerialPort()).list();
    return ports.map((p) => ({
      // macOS: tty.* açılışta carrier-detect bekleyip BLOKLANABİLİR — cu.* karşılığı güvenli
      path: process.platform === 'darwin' ? p.path.replace(/^\/dev\/tty\./, '/dev/cu.') : p.path,
      manufacturer: p.manufacturer ?? '',
      serialNumber: p.serialNumber ?? '',
    }));
  }

  async open(source, path, baudRate) {
    await ensureSerialPort();
    return new Promise((resolve, reject) => {
      this.close(source); // varsa eskisini kapat
      const entry = { path, baudRate, wantOpen: true, timer: null, port: null };
      this.ports.set(source, entry);
      this.#openPort(source, entry, resolve, reject);
    });
  }

  #openPort(source, entry, resolve, reject) {
    const port = new SerialPort({ path: entry.path, baudRate: entry.baudRate, autoOpen: false });
    entry.port = port;
    port.open((err) => {
      if (err) {
        this.engine.trigger('E105', source, `${entry.path}: ${err.message}`);
        this.hub.event({ kind: 'port', source, severity: 'CRIT', message: `${entry.path} açılamadı: ${err.message}` });
        if (reject) reject(err);
        return;
      }
      this.engine.clearTrigger('E105', source);
      this.engine.clearTrigger('E104', source);
      this.hub.event({ kind: 'port', source, severity: 'INFO', message: `${entry.path} açıldı (${entry.baudRate} baud) → ${source}` });
      if (resolve) resolve();
    });
    port.on('data', (chunk) => this.hub.ingest(source, chunk));
    port.on('error', (err) => {
      this.hub.event({ kind: 'port', source, severity: 'WARN', message: `${entry.path} hata: ${err.message}` });
    });
    port.on('close', () => {
      if (!entry.wantOpen) return;
      // istenmeden koptu (USB çekildi vb.)
      this.engine.trigger('E104', source, entry.path);
      this.hub.event({ kind: 'port', source, severity: 'CRIT', message: `${entry.path} koptu — yeniden bağlanılıyor` });
      entry.timer = setTimeout(() => this.#openPort(source, entry, null, null), RECONNECT_MS);
    });
  }

  close(source) {
    const entry = this.ports.get(source);
    if (!entry) return;
    entry.wantOpen = false;
    if (entry.timer) clearTimeout(entry.timer);
    if (entry.port?.isOpen) entry.port.close();
    this.ports.delete(source);
    this.engine.clearTrigger('E104', source);
  }

  closeAll() {
    for (const source of [...this.ports.keys()]) this.close(source);
  }

  isOpen(source) {
    return this.ports.get(source)?.port?.isOpen ?? false;
  }

  /** Tek COM demux: herhangi bir port açıkken her iki kaynak da "beklenen" sayılır */
  anyOpen() {
    for (const e of this.ports.values()) {
      if (e.port?.isOpen) return true;
    }
    return false;
  }

  status() {
    const out = {};
    for (const [source, e] of this.ports.entries()) {
      out[source] = { path: e.path, baudRate: e.baudRate, open: e.port?.isOpen ?? false };
    }
    return out;
  }
}
