// Deterministik PRNG (mulberry32): simülatör ve testler aynı tohum → aynı uçuş.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Box-Muller yaklaşıklığı yerine ucuz gauss: 6 uniform ortalaması (CLT)
export function gaussian(rnd, sigma = 1) {
  let s = 0;
  for (let i = 0; i < 6; i++) s += rnd();
  return (s - 3) * sigma * 1.414;
}
