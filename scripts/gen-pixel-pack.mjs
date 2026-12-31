#!/usr/bin/env node
// Exports the pixel art living in src/app/theme/art.ts as a vendor-shaped WebP pack
// (manifest + assets/art/<role>/<id>.webp). Deterministic, no external inputs.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createServer } from 'vite';
// Load art.ts through Vite so its extensionless TypeScript imports resolve on every Node version.
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { fishPix, creaturePix, seahorsePix, clamPix, reefPix, pillarPix, gatePix } = await vite.ssrLoadModule('/src/app/theme/art.ts');
const { PILLARS } = await vite.ssrLoadModule('/src/app/domain/scenery.ts');

const ROOT = path.resolve('src/assets/art');
const ART = path.join(ROOT, 'assets/art');

function pelletPix() {
  const w = 5, h = 4, data = new Uint8ClampedArray(w * h * 4);
  const put = (x, y, hex) => { const n = Number.parseInt(hex.slice(1), 16); const i = (y * w + x) * 4; data[i] = (n >> 16) & 255; data[i + 1] = (n >> 8) & 255; data[i + 2] = n & 255; data[i + 3] = 255; };
  for (let x = 1; x <= 3; x++) put(x, 0, '#6b3d18');
  for (let y = 1; y <= 2; y++) { put(0, y, '#6b3d18'); put(4, y, '#6b3d18'); }
  for (let x = 1; x <= 3; x++) put(x, 3, '#6b3d18');
  for (let y = 1; y <= 2; y++) for (let x = 1; x <= 3; x++) put(x, y, '#e8a24a');
  put(1, 1, '#ffd27a'); put(2, 1, '#ffd27a');
  return { w, h, data };
}

const fish = [
  ['clown', 'fish-clown'], ['tangblue', 'fish-tangblue'], ['tangyellow', 'fish-tangyellow'],
  ['puffer', 'fish-puffer'], ['angel', 'fish-angel'],
];
// Themed residents: guardian dragon, sea turtles, octopuses and original pixel swimmers.
const residents = [
  'dragon', 'turtle-green', 'turtle-amber', 'octo-coral', 'octo-violet', 'octo-jade',
  'swimmer-blue', 'swimmer-sun', 'swimmer-rose', 'swimmer-whale',
];
const slots = [
  { id: 'reef-base', role: 'scenery', frames: 1, make: () => [reefPix()] },
  { id: 'clam', role: 'scenery', frames: 2, make: () => [clamPix(0), clamPix(1)] },
  ...PILLARS.map(pillar => ({ id: pillar.id, role: 'scenery', frames: 1, make: () => [pillarPix(pillar)] })),
  // Legacy east slot kept for the artifact contract; rendered from the same ruin pillar at 146px shaft height.
  { id: 'pillar-east', role: 'scenery', frames: 1, make: () => [pillarPix({ ...PILLARS[0], bottom: PILLARS[0].top + 146 })] },
  { id: 'dragon-gate', role: 'scenery', frames: 1, make: () => [gatePix()] },
  { id: 'seahorse', role: 'life', frames: 2, make: () => [seahorsePix(0), seahorsePix(1)] },
  ...fish.map(([kind, id]) => ({ id, role: 'fish', frames: 3, make: () => [fishPix(kind, 0), fishPix(kind, 1), fishPix(kind, 2)] })),
  // The dragon-seed koi: three growth stages of one fish.
  ...[['fish-koi-fry', 'fry'], ['fish-koi', 'carp'], ['fish-koi-gold', 'gold']].map(([id, stage]) => ({ id, role: 'fish', frames: 3, make: () => [0, 1, 2].map(frame => creaturePix('koi', frame, stage)) })),
  ...residents.map(kind => ({ id: kind, role: 'life', frames: 3, make: () => [creaturePix(kind, 0), creaturePix(kind, 1), creaturePix(kind, 2)] })),
  { id: 'food-pellet', role: 'food', frames: 1, make: () => [pelletPix()] },
];

const manifest = { pack: 'studio.lanterntide.pixel-v2', role: 'vendor', version: '0.5.0', assets: [] };
const report = [];
for (const slot of slots) {
  const frames = slot.make();
  const w = frames[0].w, h = frames[0].h;
  if (!frames.every(f => f.w === w && f.h === h)) throw new Error(`${slot.id}: frame size mismatch`);
  const strip = new Uint8ClampedArray(w * slot.frames * h * 4);
  const colors = new Set();
  let opaque = 0;
  frames.forEach((f, index) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4, di = (y * slot.frames * w + index * w + x) * 4;
      for (let c = 0; c < 4; c++) strip[di + c] = f.data[si + c];
      if (f.data[si + 3] === 255) { opaque++; colors.add(`${f.data[si]},${f.data[si + 1]},${f.data[si + 2]}`); }
    }
  });
  const rel = `assets/art/${slot.role}/${slot.id}.webp`;
  const out = path.join(ROOT, rel);
  await fs.mkdir(path.dirname(out), { recursive: true });
  await sharp(Buffer.from(strip.buffer), { raw: { width: w * slot.frames, height: h, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(out);
  manifest.assets.push({ id: slot.id, file: rel, role: slot.role, frames: slot.frames });
  report.push(`${slot.id}: ${w}×${h} ×${slot.frames}, ${colors.size} colors, opaque ${(opaque / (w * h * slot.frames) * 100).toFixed(0)}%`);
}
await fs.writeFile(path.join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(report.join('\n'));
console.log(`wrote ${manifest.assets.length} slots → ${path.relative(process.cwd(), ROOT)}`);
await vite.close();
