// 3D sahne: ROKET ve GÖREV YÜKÜ AYNI sahnede.
//   Ayrılmaya kadar görev yükü roketin içindedir (gizli); ayrılma anında roketin
//   konumunda belirir ve GERÇEK GPS verisinden hesaplanan göreli konumla uzaklaşır
//   (GPS yoksa sabit sürüklenme yedeği). Her aracın kendi tutumu, paraşütü, izi,
//   gölgesi ve etiketi vardır; kamera ikisinin ortasını yumuşakça takip eder.
// Hafif efektler: atmosfer + yıldızlar + izler + gölgeler (FX düğmesiyle kapanır).
// assets/rocket.glb konursa prosedürel roket modelinin yerine otomatik yüklenir.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { store } from '../store.js';

const d2r = Math.PI / 180;
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const MAX_ALT = 6844;
const RISE_MAX = 6;
const TRAIL_N = 300;
const GRID_Y = -5.2;

const SKY_GROUND = new THREE.Color(0x0c1118);
const SKY_SPACE = new THREE.Color(0x04060b);
const TRAIL_HEAD = { rocket: new THREE.Color(0x4dd2ff), payload: new THREE.Color(0xffb454) };

let renderer, scene, camera, controls;
let atmo, stars, flame;
let fxOn = true;
let flagEl, fxBtn;
const skyColor = new THREE.Color();
const qTmpYaw = new THREE.Quaternion();
const qTmpTilt = new THREE.Quaternion();
const qTmpRoll = new THREE.Quaternion();
const targetQ = new THREE.Quaternion();

// name → {group, riseY, trail, shadow, label, sepOff:{x,z}}
const vehicles = {};

export function init() {
  const wrap = document.getElementById('three-wrap');
  const canvas = document.getElementById('three-canvas');
  flagEl = document.getElementById('recovery-flag');

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));

  scene = new THREE.Scene();
  scene.background = SKY_GROUND.clone();
  scene.fog = new THREE.Fog(SKY_GROUND.clone(), 30, 110);

  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  camera.position.set(14.5, 6.5, 19.5); // roket görseli daha küçük dursun (kullanıcı tercihi)

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.5, 0);
  controls.enableDamping = true;
  controls.minDistance = 6;
  controls.maxDistance = 70;

  scene.add(new THREE.HemisphereLight(0x8fa8c8, 0x0a0e13, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(6, 12, 8);
  scene.add(sun);

  const grid = new THREE.GridHelper(60, 30, 0x2a3644, 0x18212c);
  grid.position.y = GRID_Y;
  scene.add(grid);

  buildSky();

  // ROKET aracı
  const rocketGroup = buildProceduralRocket();
  vehicles.rocket = mkVehicle('rocket', rocketGroup, {
    labelText: 'ROKET', labelColor: '#4dd2ff',
    chutes: { drogue: canopy(1.1, 0xd64545), main: canopy(2.3, 0xff8c42) },
    topOffset: 7.2,
  });
  tryLoadGltf();

  // GÖREV YÜKÜ aracı — ayrılana dek gizli
  vehicles.payload = mkVehicle('payload', buildPayloadModel(), {
    labelText: 'G.YÜKÜ', labelColor: '#ffb454',
    chutes: { single: canopy(1.4, 0xffb454) },
    topOffset: 2.6,
  });
  vehicles.payload.group.visible = false;

  fxBtn = document.getElementById('btn-fx');
  fxBtn.onclick = () => setFx(!fxOn);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    document.getElementById('three-overlay').classList.remove('hidden');
  });

  const resize = () => {
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  new ResizeObserver(resize).observe(wrap);
  resize();
}

// ── araç iskeleti: model + iz + gölge + etiket + paraşütler ──
function mkVehicle(name, group, { labelText, labelColor, chutes, topOffset }) {
  scene.add(group);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.3, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = GRID_Y + 0.02;
  scene.add(shadow);

  const label = makeLabel(labelText, labelColor);
  label.visible = false;
  scene.add(label);

  for (const c of Object.values(chutes)) { c.visible = false; scene.add(c); }

  const trail = mkTrail();
  scene.add(trail.line);

  return { name, group, shadow, label, chutes, trail, topOffset, riseY: 0, sepOff: { x: 0, z: 0 }, lastTrailPush: 0 };
}

function mkTrail() {
  const pos = new Float32Array(TRAIL_N * 3);
  const col = new Float32Array(TRAIL_N * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setDrawRange(0, 0);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.8,
  }));
  line.frustumCulled = false;
  return { pos, col, line, len: 0 };
}

function pushTrail(veh, x, y, z) {
  const tr = veh.trail;
  if (tr.len === TRAIL_N) {
    tr.pos.copyWithin(0, 3);
    tr.len--;
  }
  tr.pos[tr.len * 3] = x; tr.pos[tr.len * 3 + 1] = y; tr.pos[tr.len * 3 + 2] = z;
  tr.len++;
  const head = TRAIL_HEAD[veh.name];
  const c = new THREE.Color();
  for (let i = 0; i < tr.len; i++) {
    c.lerpColors(SKY_GROUND, head, tr.len < 2 ? 1 : i / (tr.len - 1));
    tr.col[i * 3] = c.r; tr.col[i * 3 + 1] = c.g; tr.col[i * 3 + 2] = c.b;
  }
  tr.line.geometry.attributes.position.needsUpdate = true;
  tr.line.geometry.attributes.color.needsUpdate = true;
  tr.line.geometry.setDrawRange(0, tr.len);
}

function makeLabel(text, cssColor) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '700 30px JBMono, ui-monospace, monospace';
  g.fillStyle = cssColor;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 34);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.9, depthTest: false,
  }));
  spr.scale.set(3.2, 0.8, 1);
  spr.renderOrder = 10;
  return spr;
}

// ── gökyüzü efektleri ────────────────────────────────────────
function buildSky() {
  const sphereGeo = new THREE.SphereGeometry(160, 24, 16);
  const pos = sphereGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const top = new THREE.Color(0x03050a);
  const horizon = new THREE.Color(0x141e2b);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) / 160 + 0.15)));
    c.lerpColors(horizon, top, t);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  sphereGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  atmo = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false,
  }));
  scene.add(atmo);

  const starN = 1500;
  const sp = new Float32Array(starN * 3);
  for (let i = 0; i < starN; i++) {
    const az = Math.random() * Math.PI * 2;
    const el = Math.asin(Math.random() * 0.92 + 0.08);
    const r = 150;
    sp[i * 3] = r * Math.cos(el) * Math.cos(az);
    sp[i * 3 + 1] = r * Math.sin(el);
    sp[i * 3 + 2] = r * Math.cos(el) * Math.sin(az);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  stars = new THREE.Points(sg, new THREE.PointsMaterial({
    color: 0xcfe1f2, size: 0.55, sizeAttenuation: true, transparent: true, opacity: 0.15, fog: false,
  }));
  scene.add(stars);
}

function setFx(on) {
  fxOn = on;
  atmo.visible = stars.visible = on;
  for (const v of Object.values(vehicles)) {
    v.trail.line.visible = on;
    v.shadow.visible = on;
  }
  fxBtn.textContent = on ? 'FX AÇIK' : 'FX KAPALI';
}

// ── modeller ─────────────────────────────────────────────────
function buildProceduralRocket() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdde3ea, metalness: 0.55, roughness: 0.35 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd64545, metalness: 0.4, roughness: 0.45 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x39424e, metalness: 0.7, roughness: 0.4 });

  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 8, 32), bodyMat));
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.2, 32), redMat);
  nose.position.y = 5.1;
  g.add(nose);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.505, 0.505, 0.5, 32), redMat);
  band.position.y = 1.2;
  g.add(band);

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.15, -0.85);
  finShape.lineTo(1.15, -1.7);
  finShape.lineTo(0, -1.7);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.06, bevelEnabled: false });
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, redMat);
    fin.position.y = -2.3;
    fin.rotation.y = i * Math.PI / 2;
    fin.translateX(0.48);
    fin.translateZ(-0.03);
    g.add(fin);
  }

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.6, 24), darkMat);
  nozzle.position.y = -4.25;
  g.add(nozzle);

  flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.3, 1.8, 20),
    new THREE.MeshBasicMaterial({ color: 0xffa540, transparent: true, opacity: 0.9 }),
  );
  flame.position.y = -5.5;
  flame.rotation.x = Math.PI;
  flame.visible = false;
  g.add(flame);

  return g;
}

// Görev yükü: kompakt kapsül — amber şerit + yarımküre başlık + anten
function buildPayloadModel() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4a5462, metalness: 0.6, roughness: 0.4 });
  const amberMat = new THREE.MeshStandardMaterial({ color: 0xffb454, metalness: 0.35, roughness: 0.5 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.3, 24), bodyMat);
  g.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.425, 0.425, 0.28, 24), amberMat);
  band.position.y = -0.15;
  g.add(band);
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), amberMat);
  cap.position.y = 0.65;
  g.add(cap);
  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.6, 8),
    new THREE.MeshBasicMaterial({ color: 0x9fb2c4 }));
  antenna.position.y = 1.3;
  g.add(antenna);
  return g;
}

function canopy(radius, color) {
  const grp = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }),
  );
  grp.add(dome);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x9fb2c4, transparent: true, opacity: 0.6 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const from = new THREE.Vector3(Math.cos(a) * radius * 0.95, 0, Math.sin(a) * radius * 0.95);
    const to = new THREE.Vector3(0, -radius * 3.2, 0);
    const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
    grp.add(new THREE.Line(geo, lineMat));
  }
  return grp;
}

function tryLoadGltf() {
  new GLTFLoader().load('/assets/rocket.glb', (gltf) => {
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const scale = 8 / Math.max(size.x, size.y, size.z);
    model.scale.setScalar(scale);
    box.setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);
    const g = new THREE.Group();
    g.add(model);
    if (flame) g.add(flame);
    const old = vehicles.rocket.group;
    g.position.copy(old.position);
    g.quaternion.copy(old.quaternion);
    scene.remove(old);
    vehicles.rocket.group = g;
    scene.add(g);
  }, undefined, () => { /* model yok → prosedürel kalır */ });
}

// ── durum yardımcıları ───────────────────────────────────────
function isSeparated(rSt, pSt) {
  return (rSt?.tel?.recovery ?? 0) >= 2
    || (pSt?.tel?.recovery ?? 0) >= 2
    || rSt?.bits?.drogue === true
    || pSt?.bits?.drogue === true
    || (pSt?.phase ?? 0) >= 3;
}

const riseOf = (alt) => RISE_MAX * Math.log1p(Math.max(0, alt)) / Math.log1p(MAX_ALT);

// Gerçek GPS'ten görev yükünün rokete göre sahne ofseti (yön gerçek, büyüklük sıkıştırılmış)
function gpsSepOffset() {
  const r = store.gpsTrack.rocket?.last;
  const p = store.gpsTrack.payload?.last;
  if (!r || !p) return null;
  const dx = p.x - r.x;         // doğu (m)
  const dn = p.y - r.y;         // kuzey (m)
  const dist = Math.hypot(dx, dn);
  if (dist < 2) return { x: 0, z: 0 };
  const mag = 6.5 * (1 - Math.exp(-dist / 250));
  return { x: (dx / dist) * mag, z: (-dn / dist) * mag }; // kuzey = -z
}

function applyAttitude(veh, tel, dt) {
  const tiltRad = (90 - tel.pitch) * d2r;
  qTmpYaw.setFromAxisAngle(Y, -tel.yaw * d2r);
  qTmpTilt.setFromAxisAngle(Z, tiltRad);
  qTmpRoll.setFromAxisAngle(Y, tel.roll * d2r);
  targetQ.copy(qTmpYaw).multiply(qTmpTilt).multiply(qTmpRoll);
  veh.group.quaternion.slerp(targetQ, 1 - Math.exp(-6 * dt));
}

function updateCommon(veh, st, dt, x, z) {
  const alt = Math.max(0, st.tel.altitude);
  const riseTarget = riseOf(alt);
  veh.riseY += (riseTarget - veh.riseY) * Math.min(1, dt * 4);
  veh.group.position.set(x, veh.riseY, z);
  applyAttitude(veh, st.tel, dt);

  // iz (~8 Hz)
  if (fxOn) {
    const now = performance.now();
    if (now - veh.lastTrailPush > 120) {
      veh.lastTrailPush = now;
      pushTrail(veh, x, veh.riseY, z);
    }
  }

  // gölge
  const altFrac = Math.min(1, alt / 7000);
  veh.shadow.position.x = x;
  veh.shadow.position.z = z;
  veh.shadow.scale.setScalar(Math.max(0.12, 1 - altFrac * 0.85));
  veh.shadow.material.opacity = 0.35 * (1 - altFrac * 0.8);
  return altFrac;
}

// ── kare döngüsü ─────────────────────────────────────────────
export function render(dt) {
  if (!renderer) return;
  const rSt = store.sources.rocket ?? null;
  const pSt = store.sources.payload ?? null;

  if (!rSt?.tel) {
    // Yalnız görev yükü (GY) geliyorsa onu merkezde göster
    if (pSt?.tel) {
      const P = vehicles.payload;
      vehicles.rocket.group.visible = false;
      P.group.visible = true;
      P.label.visible = true;
      const pAltFrac = updateCommon(P, pSt, dt, 0, 0);
      P.chutes.single.visible = (pSt.tel.recovery ?? 0) >= 2;
      P.chutes.single.position.set(0, P.riseY + 3.4, 0);
      P.label.position.set(0, P.riseY + P.topOffset, 0);
      controls.target.lerp(new THREE.Vector3(0, P.riseY * 0.75 + 1.2, 0), Math.min(1, dt * 3));
      skyColor.lerpColors(SKY_GROUND, SKY_SPACE, pAltFrac);
      scene.background.copy(skyColor);
      scene.fog.color.copy(skyColor);
      stars.material.opacity = 0.15 + pAltFrac * 0.75;
      flagEl.classList.add('hidden');
      controls.update();
      renderer.render(scene, camera);
      return;
    }
    vehicles.rocket.group.visible = true;
    vehicles.payload.group.visible = false;
    vehicles.rocket.group.rotation.y += dt * 0.25; // veri yokken vitrin dönüşü
    controls.update();
    renderer.render(scene, camera);
    return;
  }

  vehicles.rocket.group.visible = true;
  const separated = isSeparated(rSt, pSt);
  const R = vehicles.rocket;
  const P = vehicles.payload;

  // ROKET (her zaman merkezde)
  const rAltFrac = updateCommon(R, rSt, dt, 0, 0);
  const rRec = rSt.tel.recovery;
  R.chutes.drogue.visible = rRec === 2 || rRec === 4;
  R.chutes.main.visible = rRec === 3 || rRec === 4;
  R.chutes.drogue.position.set(0, R.riseY + 7.4, 0);
  R.chutes.main.position.set(0, R.riseY + 8.6, 0);
  const boosting = rSt.phase === 1;
  flame.visible = boosting;
  if (boosting) flame.scale.set(1, 0.85 + Math.random() * 0.35, 1);
  R.label.visible = separated;
  R.label.position.set(0, R.riseY + R.topOffset, 0);

  // GÖREV YÜKÜ — ayrılınca görünür, GPS yönünde uzaklaşır
  let pAltFrac = 0;
  const pVisible = separated && !!pSt?.tel;
  P.group.visible = pVisible;
  P.label.visible = pVisible;
  P.chutes.single.visible = pVisible && (pSt.tel.recovery >= 2);
  if (pVisible) {
    const target = gpsSepOffset() ?? { x: 3.2, z: 0.9 }; // GPS yoksa sabit sürüklenme
    P.sepOff.x += (target.x - P.sepOff.x) * Math.min(1, dt * 1.5);
    P.sepOff.z += (target.z - P.sepOff.z) * Math.min(1, dt * 1.5);
    pAltFrac = updateCommon(P, pSt, dt, P.sepOff.x, P.sepOff.z);
    P.chutes.single.position.set(P.sepOff.x, P.riseY + 3.4, P.sepOff.z);
    P.label.position.set(P.sepOff.x, P.riseY + P.topOffset, P.sepOff.z);
  } else {
    P.trail.line.geometry.setDrawRange(0, 0);
    P.trail.len = 0;
    P.sepOff.x = P.sepOff.z = 0;
    P.shadow.material.opacity = 0;
  }

  // kamera hedefi: tek araçta roket, ayrılınca ikisinin ortası
  const midX = pVisible ? P.sepOff.x / 2 : 0;
  const midY = pVisible ? (R.riseY + P.riseY) / 2 + 1 : R.riseY * 0.75 + 1.2;
  const midZ = pVisible ? P.sepOff.z / 2 : 0;
  controls.target.lerp(new THREE.Vector3(midX, midY, midZ), Math.min(1, dt * 3));

  // gökyüzü: iki aracın yükseğine göre
  const altFrac = Math.max(rAltFrac, pAltFrac);
  skyColor.lerpColors(SKY_GROUND, SKY_SPACE, altFrac);
  scene.background.copy(skyColor);
  scene.fog.color.copy(skyColor);
  stars.material.opacity = 0.15 + altFrac * 0.75;

  // kurtarma rozeti (seçili kaynak)
  const selTel = store.selState()?.tel;
  const rec = selTel?.recovery ?? 0;
  const flag = rec === 4 ? 'ANA + SÜRÜKLENME AÇIK' : rec === 3 ? 'ANA PARAŞÜT AÇIK' : rec === 2 ? 'SÜRÜKLENME AÇIK' : null;
  flagEl.classList.toggle('hidden', !flag);
  if (flag && flagEl.textContent !== flag) flagEl.textContent = flag;

  controls.update();
  renderer.render(scene, camera);
}
