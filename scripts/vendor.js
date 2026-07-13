// node_modules → public/vendor kopyalama. Sahada internet yok: vendor/ git'e COMMIT'lidir.
// Sürüm yükseltince bir kez `npm run vendor` çalıştırıp sonucu commit'le.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const FILES = [
  ['node_modules/three/build/three.module.min.js', 'public/vendor/three/three.module.min.js'],
  ['node_modules/three/build/three.core.min.js', 'public/vendor/three/three.core.min.js'],
  ['node_modules/three/examples/jsm/loaders/GLTFLoader.js', 'public/vendor/three/addons/loaders/GLTFLoader.js'],
  ['node_modules/three/examples/jsm/controls/OrbitControls.js', 'public/vendor/three/addons/controls/OrbitControls.js'],
  ['node_modules/three/examples/jsm/utils/BufferGeometryUtils.js', 'public/vendor/three/addons/utils/BufferGeometryUtils.js'],
  ['node_modules/three/examples/jsm/utils/SkeletonUtils.js', 'public/vendor/three/addons/utils/SkeletonUtils.js'],
  ['node_modules/uplot/dist/uPlot.iife.min.js', 'public/vendor/uplot/uPlot.iife.min.js'],
  ['node_modules/uplot/dist/uPlot.min.css', 'public/vendor/uplot/uPlot.min.css'],
  ['node_modules/leaflet/dist/leaflet.js', 'public/vendor/leaflet/leaflet.js'],
  ['node_modules/leaflet/dist/leaflet.css', 'public/vendor/leaflet/leaflet.css'],
  // Fontlar (latin + latin-ext: Türkçe karakterler latin-ext'te!)
  ['node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'public/vendor/fonts/inter-latin-wght-normal.woff2'],
  ['node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2', 'public/vendor/fonts/inter-latin-ext-wght-normal.woff2'],
  ['node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2', 'public/vendor/fonts/jetbrains-mono-latin-400-normal.woff2'],
  ['node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-400-normal.woff2', 'public/vendor/fonts/jetbrains-mono-latin-ext-400-normal.woff2'],
  ['node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2', 'public/vendor/fonts/jetbrains-mono-latin-700-normal.woff2'],
  ['node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-700-normal.woff2', 'public/vendor/fonts/jetbrains-mono-latin-ext-700-normal.woff2'],
];

for (const [src, dst] of FILES) {
  const from = join(root, src);
  const to = join(root, dst);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  console.log(`vendor: ${src} -> ${dst}`);
}
console.log('vendor tamam.');
