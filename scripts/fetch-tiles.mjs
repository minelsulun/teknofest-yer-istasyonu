// Fırlatma bölgesi OSM karolarını ÖNCEDEN indir (evde, internet varken):
//   npm run tiles                          → config'teki launchSite, 12 km, zoom 10-15
//   npm run tiles -- 38.68 33.19 20        → merkez lat lon + yarıçap km
// Karolar tiles/ altına iner; sunucu proxy'si sahada internetsiz buradan servis eder.
// OSM kullanım politikası gereği yavaş indirir (~3/sn) — 12 km ≈ 1500 karo ≈ 8 dk.

import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'config/default.json'), 'utf8'));

const lat = Number(process.argv[2] ?? cfg.sim.launchSite.lat);
const lon = Number(process.argv[3] ?? cfg.sim.launchSite.lon);
const radiusKm = Number(process.argv[4] ?? 12);
const ZOOMS = [10, 11, 12, 13, 14, 15];
const d2r = Math.PI / 180;

const tileX = (lo, z) => Math.floor(((lo + 180) / 360) * 2 ** z);
const tileY = (la, z) => Math.floor(
  ((1 - Math.log(Math.tan(la * d2r) + 1 / Math.cos(la * d2r)) / Math.PI) / 2) * 2 ** z,
);

const dLat = radiusKm / 111.32;
const dLon = radiusKm / (111.32 * Math.cos(lat * d2r));

const jobs = [];
for (const z of ZOOMS) {
  const x0 = tileX(lon - dLon, z), x1 = tileX(lon + dLon, z);
  const y0 = tileY(lat + dLat, z), y1 = tileY(lat - dLat, z);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) jobs.push({ z, x, y });
  }
}
console.log(`merkez ${lat},${lon} · yarıçap ${radiusKm} km · zoom ${ZOOMS[0]}-${ZOOMS.at(-1)} → ${jobs.length} karo`);
if (jobs.length > 8000) {
  console.error('Karo sayısı çok yüksek — yarıçapı küçült (OSM sunucularına saygı).');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let done = 0, skipped = 0, failed = 0;

for (const { z, x, y } of jobs) {
  const file = join(ROOT, 'tiles', String(z), String(x), `${y}.png`);
  if (existsSync(file)) { skipped++; continue; }
  try {
    const r = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
      headers: { 'User-Agent': 'teknofest-yer-istasyonu/1.0 (ogrenci-roket-yarismasi; cevrimdisi onbellek)' },
    });
    if (!r.ok) { failed++; continue; }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    done++;
    if (done % 100 === 0) console.log(`${done} indirildi / ${skipped} zaten var / ${failed} hata`);
    await sleep(300);
  } catch {
    failed++;
    await sleep(1000);
  }
}
console.log(`bitti: ${done} indirildi, ${skipped} zaten vardı, ${failed} hata → tiles/`);
