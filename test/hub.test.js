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
