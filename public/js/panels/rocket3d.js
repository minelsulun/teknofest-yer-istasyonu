// 3D roket: canlı pitch/roll/yaw ile döner (quaternion slerp — 10-20 Hz veri, 60 fps görüntü).
// Başlangıçta prosedürel stilize model; assets/rocket.glb konursa otomatik onun yerine geçer.
// Kurtarma durumuna göre paraşüt görselleri belirir; itki fazında alev yanar.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { store } from '../store.js';

const d2r = Math.PI / 180;
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

let renderer, scene, camera, controls;
let rocket, flame, drogue, main;
let targetQ = new THREE.Quaternion();
const qYaw = new THREE.Quaternion();
const qTilt = new THREE.Quaternion();
const qRoll = new THREE.Quaternion();
let flagEl;

export function init() {
  const wrap = document.getElementById('three-wrap');
  const canvas = document.getElementById('three-canvas');
  flagEl = document.getElementById('recovery-flag');

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c1118);
  scene.fog = new THREE.Fog(0x0c1118, 30, 90);

  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
  camera.position.set(11, 5, 15);

  controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.5, 0);
  controls.enableDamping = true;
  controls.minDistance = 6;
  controls.maxDistance = 60;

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

  // kanatçıklar: yamuk kesitli 4 plaka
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
  drogueG.position.set(0, 7.4, 0);
  drogueG.visible = false;
  const mainG = canopy(2.3, 0xff8c42);
  mainG.position.set(0, 8.6, 0);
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
    scene.remove(rocket);
    rocket = g;
    scene.add(rocket);
  }, undefined, () => { /* model yok → prosedürel kalır */ });
}

export function render(dt) {
  if (!renderer) return;
  const st = store.selState();
  const tel = st?.tel;

  if (tel) {
    // BNO055 Euler → sahne: pitch = ufuktan elevasyon → dikeyden tilt = 90 − pitch
    const tiltRad = (90 - tel.pitch) * d2r;
    qYaw.setFromAxisAngle(Y, -tel.yaw * d2r);
    qTilt.setFromAxisAngle(Z, tiltRad);
    qRoll.setFromAxisAngle(Y, tel.roll * d2r);
    targetQ.copy(qYaw).multiply(qTilt).multiply(qRoll);
    rocket.quaternion.slerp(targetQ, 1 - Math.exp(-6 * dt));

    // itki alevi + titremesi
    const boosting = st.phase === 1;
    flame.visible = boosting;
    if (boosting) flame.scale.set(1, 0.85 + Math.random() * 0.35, 1);

    // paraşütler
    const rec = tel.recovery;
    drogue.visible = rec === 2 || rec === 4;
    main.visible = rec === 3 || rec === 4;
    const flag = rec === 4 ? 'ANA + SÜRÜKLENME AÇIK' : rec === 3 ? 'ANA PARAŞÜT AÇIK' : rec === 2 ? 'SÜRÜKLENME AÇIK' : null;
    flagEl.classList.toggle('hidden', !flag);
    if (flag && flagEl.textContent !== flag) flagEl.textContent = flag;
  } else {
    rocket.rotation.y += dt * 0.25; // veri yokken vitrin dönüşü
  }

  controls.update();
  renderer.render(scene, camera);
}
