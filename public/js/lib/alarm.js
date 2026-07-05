// Sentetik iki tonlu alarm — ses dosyası yok (sahada internet yok, dosya bağımlılığı da yok).
// Tarayıcı autoplay politikası: ses ancak kullanıcı jestiyle "arm" edildikten sonra çalar.

let ctx = null;
let armed = false;

export function isArmed() { return armed; }

export async function arm() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  await ctx.resume();
  armed = ctx.state === 'running';
  if (armed) beep(1); // onay bip'i (tek, kısa)
  return armed;
}

export function disarm() { armed = false; }

// pulses: kaç çift ton (CRIT alarmı için 3)
export function beep(pulses = 3) {
  if (!armed || !ctx) return;
  const t0 = ctx.currentTime + 0.02;
  for (let i = 0; i < pulses; i++) {
    tone(880, t0 + i * 0.32, 0.13);
    tone(620, t0 + i * 0.32 + 0.14, 0.13);
  }
}

function tone(freq, at, dur) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(0.18, at + 0.015);
  gain.gain.linearRampToValueAtTime(0, at + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}
