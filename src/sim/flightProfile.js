// Görev dokümanındaki sayıları BİREBİR tutturan parçalı yörünge (waypoint-constrained).
// Aerodinamik simülasyon değildir; amaç yer istasyonunu gerçekçi bir uçuşla beslemek.
//
// Uçuş profili (takım görselleri):
//   Rampa 85° → Fırlatma T0 → Burnout 1253.4 m @ 15.03 s → Tepe 6844 m
//   Ayrılma+sürüklenme: irtifa > 5500 m VE yatayla açı < 15° (dikeyle > 75°)
//   Ana paraşüt 550 m → Roket inişi 358.59 s → Görev yükü inişi 509.4 s

const d2r = Math.PI / 180;

// Kübik Hermite: (t0,y0,m0) → (t1,y1,m1); m'ler birim/saniye eğim
function hermite(t, t0, t1, y0, y1, m0, m1) {
  const T = t1 - t0;
  const s = (t - t0) / T;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * T * m0
       + (-2 * s3 + 3 * s2) * y1 + (s3 - s2) * T * m1;
}
function hermiteSlope(t, t0, t1, y0, y1, m0, m1) {
  const T = t1 - t0;
  const s = (t - t0) / T;
  const s2 = s * s;
  return ((6 * s2 - 6 * s) * y0 + (3 * s2 - 4 * s + 1) * T * m0
        + (-6 * s2 + 6 * s) * y1 + (3 * s2 - 2 * s) * T * m1) / T;
}

export const EVENTS = {
  burnoutT: 15.03,
  burnoutAlt: 1253.4,
  apogeeT: 82,
  apogeeAlt: 6844,
  mainT: 280,          // ana paraşüt (550 m'ye iniş anı)
  mainAlt: 550,
  rocketLandT: 358.59,
  payloadLandT: 509.4,
  sepAltMin: 5500,
  sepTiltDeg: 75,      // dikeyle 75° = yatayla 15°
};

// Dikeyle yapılan açı (tilt). Rampa 85° elevasyon = dikeyle 5°.
// Tırmanışta kuadratik büyür; 75°'yi ~75.3 s'de (irtifa ~6700 m) keser → ayrılma koşulu.
export function rocketTilt(t) {
  if (t <= 0) return 5;
  if (t <= EVENTS.apogeeT) return Math.min(88, 5 + 83 * (t / EVENTS.apogeeT) ** 2);
  if (t <= EVENTS.mainT) return 95 + 25 * Math.sin(t * 0.7); // sürüklenmede sarkaç
  if (t <= EVENTS.rocketLandT) return 168 + 6 * Math.sin(t * 1.1); // anada baş aşağı asılı
  return 175;
}

// Ayrılma anı: tilt eğrisinin 75°'yi kestiği t (analitik)
export const SEP_T = EVENTS.apogeeT * Math.sqrt((EVENTS.sepTiltDeg - 5) / 83);

export function rocketAlt(t) {
  const E = EVENTS;
  if (t <= 0) return 0;
  if (t <= E.burnoutT) return hermite(t, 0, E.burnoutT, 0, E.burnoutAlt, 0, 166.8);
  if (t <= E.apogeeT) return hermite(t, E.burnoutT, E.apogeeT, E.burnoutAlt, E.apogeeAlt, 166.8, 0);
  if (t <= E.mainT) return hermite(t, E.apogeeT, E.mainT, E.apogeeAlt, E.mainAlt, 0, -31.8);
  if (t <= E.rocketLandT) return hermite(t, E.mainT, E.rocketLandT, E.mainAlt, 0, -14, -6);
  return 0;
}

export function rocketVs(t) {
  const E = EVENTS;
  if (t <= 0 || t > E.rocketLandT) return 0;
  if (t <= E.burnoutT) return hermiteSlope(t, 0, E.burnoutT, 0, E.burnoutAlt, 0, 166.8);
  if (t <= E.apogeeT) return hermiteSlope(t, E.burnoutT, E.apogeeT, E.burnoutAlt, E.apogeeAlt, 166.8, 0);
  if (t <= E.mainT) return hermiteSlope(t, E.apogeeT, E.mainT, E.apogeeAlt, E.mainAlt, 0, -31.8);
  return hermiteSlope(t, E.mainT, E.rocketLandT, E.mainAlt, 0, -14, -6);
}

// Görev yükü: ayrılmaya kadar rokete bineklidir; sonra küçük tepe + tek paraşütle iniş
const PAYLOAD_POP_T = 85;
const SEP_ALT = rocketAlt(SEP_T);
const SEP_VS = rocketVs(SEP_T);
const PAYLOAD_POP_ALT = 6880;

export function payloadAlt(t) {
  const E = EVENTS;
  if (t <= SEP_T) return rocketAlt(t);
  if (t <= PAYLOAD_POP_T) return hermite(t, SEP_T, PAYLOAD_POP_T, SEP_ALT, PAYLOAD_POP_ALT, SEP_VS, 0);
  if (t <= E.payloadLandT) return hermite(t, PAYLOAD_POP_T, E.payloadLandT, PAYLOAD_POP_ALT, 0, 0, -16);
  return 0;
}

export function payloadVs(t) {
  const E = EVENTS;
  if (t <= SEP_T) return rocketVs(t);
  if (t <= PAYLOAD_POP_T) return hermiteSlope(t, SEP_T, PAYLOAD_POP_T, SEP_ALT, PAYLOAD_POP_ALT, SEP_VS, 0);
  if (t <= E.payloadLandT) return hermiteSlope(t, PAYLOAD_POP_T, E.payloadLandT, PAYLOAD_POP_ALT, 0, 0, -16);
  return 0;
}

export function payloadTilt(t) {
  if (t <= SEP_T) return rocketTilt(t);
  if (t <= EVENTS.payloadLandT) return 160 + 12 * Math.sin(t * 0.9);
  return 170;
}

// ISA barometrik basınç (hPa); h = MSL irtifa (m)
export function isaPressure(hMsl) {
  return 1013.25 * Math.pow(1 - 2.25577e-5 * Math.min(hMsl, 11000), 5.25588);
}
