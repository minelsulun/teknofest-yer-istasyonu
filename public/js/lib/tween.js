// rAF tabanlı sayı yumuşatıcı: ani değer sıçramaları yerine 180 ms ease-out.
// makeTween(render) → set(value); render her ara karede güncel değerle çağrılır.
export function makeTween(render, { dur = 180 } = {}) {
  let cur = null, target = null, start = 0, t0 = 0, raf = 0;
  const ease = (x) => 1 - (1 - x) ** 3;
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    cur = start + (target - start) * ease(p);
    render(cur);
    raf = p < 1 ? requestAnimationFrame(tick) : 0;
  };
  return (v) => {
    if (!Number.isFinite(v)) return;
    if (cur === null) { cur = target = v; render(v); return; }
    if (v === target) return;
    target = v; start = cur; t0 = performance.now();
    if (!raf) raf = requestAnimationFrame(tick);
  };
}
