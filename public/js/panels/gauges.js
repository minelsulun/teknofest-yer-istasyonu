// SpaceX yayın ekranı tarzı dairesel göstergeler (canvas, bağımlılıksız).
// HIZ: barodan türetilen dikey hız (0x01'de hız alanı yok — dürüst etiket!)

import { store } from '../store.js';

const START = (-210 * Math.PI) / 180; // yay başlangıcı
const SWEEP = (240 * Math.PI) / 180;

let speedCv, altCv;

export function init() {
  speedCv = setup(document.getElementById('g-speed'));
  altCv = setup(document.getElementById('g-alt'));
}

function setup(canvas) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = 150 * dpr;
  canvas.height = 150 * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { canvas, ctx };
}

function draw({ ctx }, { value, max, label, unit, color }) {
  const cx = 75, cy = 78, r = 58;
  ctx.clearRect(0, 0, 150, 150);

  // zemin yayı
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#212b38';
  ctx.beginPath();
  ctx.arc(cx, cy, r, START, START + SWEEP);
  ctx.stroke();

  // değer yayı
  const frac = Math.max(0, Math.min(1, value / max));
  if (frac > 0.003) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, START, START + SWEEP * frac);
    ctx.stroke();
  }

  // tikler
  ctx.strokeStyle = '#3a4757';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 6; i++) {
    const a = START + (SWEEP * i) / 6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
    ctx.lineTo(cx + Math.cos(a) * (r - 7), cy + Math.sin(a) * (r - 7));
    ctx.stroke();
  }

  // değer + etiket
  ctx.fillStyle = '#dbe4ee';
  ctx.font = '800 24px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), cx, cy + 2);
  ctx.fillStyle = '#7a8794';
  ctx.font = '600 10px -apple-system, sans-serif';
  ctx.fillText(unit, cx, cy + 16);
  ctx.font = '700 10px -apple-system, sans-serif';
  ctx.fillText(label, cx, cy + 44);
}

export function render() {
  const st = store.selState();
  if (!st?.tel) return;
  draw(speedCv, {
    value: Math.abs(st.vs) * 3.6, max: 1200,
    label: 'DİKEY HIZ', unit: 'km/h', color: '#4dd2ff',
  });
  draw(altCv, {
    value: st.tel.altitude, max: 7000,
    label: 'İRTİFA', unit: 'm', color: '#ffb454',
  });
}
