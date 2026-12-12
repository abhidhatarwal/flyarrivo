import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'node_modules', 'leaflet', 'dist');
const DEST = path.join(ROOT, 'public', 'vendor', 'leaflet');

if (!fs.existsSync(SRC)) {
  throw new Error('Leaflet dist folder not found. Run npm install first.');
}

fs.mkdirSync(DEST, { recursive: true });
for (const file of ['leaflet.js', 'leaflet.css']) {
  fs.copyFileSync(path.join(SRC, file), path.join(DEST, file));
}

const imagesSrc = path.join(SRC, 'images');
const imagesDest = path.join(DEST, 'images');
if (fs.existsSync(imagesSrc)) {
  fs.cpSync(imagesSrc, imagesDest, { recursive: true });
}

console.log('Copied Leaflet assets to public/vendor/leaflet');
