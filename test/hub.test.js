import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { Hub } from '../src/state/hub.js';
import { PACKETS } from '../src/protocol/packets.js';
import { encode } from '../src/sim/encoder.js';

const P2 = PACKETS.get(0x02);
const gpsPkt = (lat, fix = 1) =>
  encode(P2, { lat, lon: 33.19, speedKmh: 10, satellites: 9, hdop: 1, gpsFix: fix });

test('hub gpsTrack: fix\'li konumlar seyreltilerek birikir, delta kuyruğu boşaltılır', () => {
  const hub = new Hub({ config: CONFIG }); // logger'sız çalışabilmeli (test/replay senaryosu)
  hub.ingest('rocket', gpsPkt(38.684100));
  hub.ingest('rocket', gpsPkt(38.684105)); // ~0.55 m — seyreltme atlar (<2 m, <1 sn)
  hub.ingest('rocket', gpsPkt(38.684550)); // ~50 m — girer

  const g = hub.sources.rocket.gpsTrack;
  assert.equal(g.lat.length, 2, 'seyreltme: 3 paketten 2 iz noktası');

  const deltas = hub.drainGpsDeltas();
  assert.equal(deltas.rocket.length, 2);
  assert.deepEqual(hub.drainGpsDeltas(), {}, 'kuyruk boşaldı');

  hub.ingest('rocket', gpsPkt(38.7, 0)); // fix yok → iz bırakmaz
  assert.equal(g.lat.length, 2);

  const backfill = hub.backfillGps();
  assert.equal(backfill.rocket.lat.length, 2);
  assert.ok(Math.abs(backfill.rocket.lat[0] - 38.6841) < 1e-4);
});

test('hub: tek COM rocket ingest → [UKB]/[GY] demux', () => {
  const hub = new Hub({ config: CONFIG });
  const mixed =
    '[UKB] P1 P=979.42hPa Alt=285.58m Pitch=12.37 Roll=-169.04 Yaw=-129.37 RAngle=16 Rec=0(yok) Bits=0x0000 Seq=37 Link=80% (Orta)\n' +
    '[GY] No=1006 Alt=274.7m P=980.6hPa T=34.52C RH=38.71% Pitch=-7.22 Roll=-9.76 Acc=1.20/-1.61/9.36 H2=327 CO2=470 NH3=355\n';
  hub.ingest('rocket', Buffer.from(mixed, 'utf8'));

  assert.equal(hub.sources.rocket.flight.tel?.altitude, 285.58);
  assert.equal(hub.sources.rocket.flight.tel?.packetSeq, 37);
  assert.equal(hub.sources.payload.flight.tel?._id, 3);
  assert.equal(hub.sources.payload.flight.tel?.altitude, 274.7);
  assert.equal(hub.sources.payload.flight.tel?.tempC, 34.52);
});

test('hub: GY GPS → payload gps + iz', () => {
  const hub = new Hub({ config: CONFIG });
  const line =
    '[GY] No=169 Alt=263.7m P=981.9hPa T=34.18C RH=35.51% Pitch=-0.71 Roll=-10.52 Acc=0.11/-1.75/9.44 H2=209 CO2=406 NH3=311 Lat=38.369688 Lon=27.208158 GpsAlt=239.3m Sats=5 Fix=1\n';
  hub.ingest('payload', Buffer.from(line, 'utf8'));
  const g = hub.sources.payload.flight.gps;
  assert.equal(g.lat, 38.369688);
  assert.equal(g.lon, 27.208158);
  assert.equal(g.gpsAlt, 239.3);
  assert.equal(g.satellites, 5);
  assert.equal(g.gpsFix, 1);
  assert.equal(hub.sources.payload.gpsTrack.lat.length, 1);
});
