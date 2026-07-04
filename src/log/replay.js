// Kayıtlı oturumu birebir oynatma: raw-<kaynak>.bin (byte'lar) + .idx.jsonl (zamanlama).
// Aynı framer/decoder yolundan geçer — uçuş sonrası analiz ve UI testi için.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function startReplay({ dir, sources, hub, timeScale = 1, onInfo = () => {}, onDone = () => {} }) {
  const timeline = [];
  for (const source of sources) {
    const binPath = join(dir, `raw-${source}.bin`);
    const idxPath = join(dir, `raw-${source}.idx.jsonl`);
    if (!existsSync(binPath) || !existsSync(idxPath)) continue;
    const bin = readFileSync(binPath);
    let off = 0;
    for (const line of readFileSync(idxPath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const { t, len } = JSON.parse(line);
      timeline.push({ source, t, chunk: bin.subarray(off, off + len) });
      off += len;
    }
  }
  if (!timeline.length) throw new Error(`${dir} içinde raw-*.bin/idx bulunamadı`);
  timeline.sort((a, b) => a.t - b.t);

  const t0 = timeline[0].t;
  const started = performance.now();
  let i = 0;
  let stopped = false;

  onInfo(`replay: ${dir} — ${timeline.length} chunk, ${timeScale}× hız`);

  function pump() {
    if (stopped) return;
    const elapsed = (performance.now() - started) * timeScale;
    while (i < timeline.length && timeline[i].t - t0 <= elapsed) {
      hub.ingest(timeline[i].source, timeline[i].chunk);
      i++;
    }
    if (i >= timeline.length) { onInfo('replay bitti'); onDone(); return; }
    setTimeout(pump, 10);
  }
  pump();

  return { stop() { stopped = true; } };
}
