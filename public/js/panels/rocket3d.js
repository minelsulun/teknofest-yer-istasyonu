// 3D roket: canlı pitch/roll/yaw (quaternion slerp) + HAFİF efektler:
//   irtifayla log-ölçekli yükselme + solan yörünge izi, atmosfer degradesi + yıldızlar,
//   irtifayla küçülen yer gölgesi, faza göre gökyüzü rengi. Partikül/bloom YOK (karar).
// FX düğmesi zayıf makinede efektleri tek tuşla kapatır.
// assets/rocket.glb konursa prosedürel modelin yerine otomatik yüklenir.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { store } from '../store.js';

const d2r = Math.PI / 180;
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const MAX_ALT = 6844;
const RISE_MAX = 6; // tam irtifada sahnedeki yükselme (birim)
const TRAIL_N = 300;

const SKY_GROUND = new THREE.Color(0x0c1118);
const SKY_SPACE = new THREE.Color(0x04060b);

let renderer, scene, camera, controls;
let rocket, flame, drogue, main;
let atmo, stars, shadow, trail, trailPos, trailCol, trailLen = 0;
let fxOn = true;
let riseY = 0;
const targetQ = new THREE.Quaternion();
const qYaw = new THREE.Quaternion();
const qTilt = new THREE.Quaternion();
const qRoll = new THREE.Quaternion();
const skyColor = new THREE.Color();
let flagEl, fxBtn;
let lastTrailPush = 0;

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
  camera.position.set(11, 5, 15);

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
  grid.position.y = -5.2;
  scene.add(grid);

  rocket = buildProceduralRocket();
  scene.add(rocket);
  tryLoadGltf();

  ({ drogue, main } = buildChutes());
  scene.add(drogue, main);

  buildEffects();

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

// ── efektler ─────────────────────────────────────────────────
function buildEffects() {
  // atmosfer: içten görünen dev küre, y'ye göre dikey degrade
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

  // yıldızlar: üst yarımkürede ucuz Points — irtifa arttıkça belirginleşir
  const starN = 1500;
  const sp = new Float32Array(starN * 3);
  for (let i = 0; i < starN; i++) {
    const az = Math.random() * Math.PI * 2;
    const el = Math.asin(Math.random() * 0.92 + 0.08); // ufkun üstü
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

  // yer gölgesi: irtifa arttıkça küçülüp solan blob
  shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.3, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -5.18;
  scene.add(shadow);

  // yörünge izi: önceden ayrılmış Line, uca doğru cyan'dan zemine solan renkler
  trailPos = new Float32Array(TRAIL_N * 3);
  trailCol = new Float32Array(TRAIL_N * 3);
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  tg.setDrawRange(0, 0);
  trail = new THREE.Line(tg, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.8,
  }));
  trail.frustumCulled = false;
  scene.add(trail);
}

function setFx(on) {
  fxOn = on;
  atmo.visible = stars.visible = shadow.visible = trail.visible = on;
  fxBtn.textContent = on ? 'FX AÇIK' : 'FX KAPALI';
}

function pushTrailPoint(x, y, z) {
  if (trailLen === TRAIL_N) {
    trailPos.copyWithin(0, 3);
    trailLen--;
  }
  trailPos[trailLen * 3] = x;
  trailPos[trailLen * 3 + 1] = y;
  trailPos[trailLen * 3 + 2] = z;
  trailLen++;
  // renkler: eski uç zemine karışır, yeni uç cyan
  const head = new THREE.Color(0x4dd2ff);
  const tail = SKY_GROUND;
  const c = new THREE.Color();
  for (let i = 0; i < trailLen; i++) {
    c.lerpColors(tail, head, trailLen < 2 ? 1 : i / (trailLen - 1));
    trailCol[i * 3] = c.r; trailCol[i * 3 + 1] = c.g; trailCol[i * 3 + 2] = c.b;
  }
  trail.geometry.attributes.position.needsUpdate = true;
  trail.geometry.attributes.color.needsUpdate = true;
  trail.geometry.setDrawRange(0, trailLen);
}

// ── model ────────────────────────────────────────────────────
function buildProceduralRocket() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdde3ea, metalness: 0.55, roughness: 0.35 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd64545, metalness: 0.4, roughness: 0.45 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x39424e, metalness: 0.7, roughness: 0.4 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 8, 32), bodyMat);
  g.add(body);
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

function buildChutes() {
  const drogueG = canopy(1.1, 0xd64545);
  drogueG.visible = false;
  const mainG = canopy(2.3, 0xff8c42);
  mainG.visible = false;
  return { drogue: drogueG, main: mainG };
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
    g.position.copy(rocket.position);
    scene.remove(rocket);
    rocket = g;
    scene.add(rocket);
  }, undefined, () => { /* model yok → prosedürel kalır */ });
}

// ── kare döngüsü ─────────────────────────────────────────────
export function render(dt) {
  if (!renderer) return;
  const st = store.selState();
  const tel = st?.tel;

  if (tel) {
    // tutum: pitch = ufuktan elevasyon → dikeyden tilt = 90 − pitch
    const tiltRad = (90 - tel.pitch) * d2r;
    qYaw.setFromAxisAngle(Y, -tel.yaw * d2r);
    qTilt.setFromAxisAngle(Z, tiltRad);
    qRoll.setFromAxisAngle(Y, tel.roll * d2r);
    targetQ.copy(qYaw).multiply(qTilt).multiply(qRoll);
    rocket.quaternion.slerp(targetQ, 1 - Math.exp(-6 * dt));

    // irtifayla log-ölçekli yükselme (kamera hedefi yumuşakça takip eder)
    const alt = Math.max(0, tel.altitude);
    const riseTarget = RISE_MAX * Math.log1p(alt) / Math.log1p(MAX_ALT);
    riseY += (riseTarget - riseY) * Math.min(1, dt * 4);
    rocket.position.y = riseY;
    controls.target.lerp(new THREE.Vector3(0, riseY * 0.75 + 1.2, 0), Math.min(1, dt * 3));

    // yörünge izi (~8 Hz örnekleme, FX açıkken)
    if (fxOn) {
      const now = performance.now();
      if (now - lastTrailPush > 120) {
        lastTrailPush = now;
        pushTrailPoint(rocket.position.x, rocket.position.y, rocket.position.z);
      }
    }

    // gökyüzü/fog: yerden uzaya
    const altFrac = Math.min(1, alt / 7000);
    skyColor.lerpColors(SKY_GROUND, SKY_SPACE, altFrac);
    scene.background.copy(skyColor);
    scene.fog.color.copy(skyColor);
    if (stars) stars.material.opacity = 0.15 + altFrac * 0.75;
    if (shadow) {
      shadow.scale.setScalar(Math.max(0.12, 1 - altFrac * 0.85));
      shadow.material.opacity = 0.35 * (1 - altFrac * 0.8);
    }

    // itki alevi + titremesi
    const boosting = st.phase === 1;
    flame.visible = boosting;
    if (boosting) flame.scale.set(1, 0.85 + Math.random() * 0.35, 1);

    // paraşütler rokete eşlik eder
    const rec = tel.recovery;
    drogue.visible = rec === 2 || rec === 4;
    main.visible = rec === 3 || rec === 4;
    drogue.position.set(0, riseY + 7.4, 0);
    main.position.set(0, riseY + 8.6, 0);
    const flag = rec === 4 ? 'ANA + SÜRÜKLENME AÇIK' : rec === 3 ? 'ANA PARAŞÜT AÇIK' : rec === 2 ? 'SÜRÜKLENME AÇIK' : null;
    flagEl.classList.toggle('hidden', !flag);
    if (flag && flagEl.textContent !== flag) flagEl.textContent = flag;
  } else {
    rocket.rotation.y += dt * 0.25; // veri yokken vitrin dönüşü
  }

  controls.update();
  renderer.render(scene, camera);
}
