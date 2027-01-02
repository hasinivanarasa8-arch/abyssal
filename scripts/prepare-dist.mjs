import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

// Clean previous dist
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

// Copy only the lightweight runtime files needed by index.html
const files = [
  'index.html',
  'abyssal-icon.ico',
  'css/abyssal.css',
  'vendor/three.min.js',
  'vendor/THREE-LICENSE.txt',
  'js/whale-3d.js',
  'js/whale-reference-texture.js',
  'js/ocean-sunbeams-texture.js',
  'js/abyssal-scene.js',
  'js/updater.js',
  'js/ocean.js',
  'js/timepicker.js',
  'js/tasks.js',
  'js/timer.js',
  'js/speed.js',
  'js/recurring.js',
  'js/calendar.js',
  'js/attendance.js',
  'js/spotify.js',
  'js/app.js',
  'js/campus-net.js',
];

let totalBytes = 0;
for (const rel of files) {
  const src = path.join(root, rel);
  const dst = path.join(dist, rel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing runtime file: ${rel}`);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  totalBytes += fs.statSync(dst).size;
}

console.log(`Prepared dist/ with ${files.length} files (${(totalBytes / 1024).toFixed(1)} KB total).`);
