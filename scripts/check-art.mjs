#!/usr/bin/env node
// Pixel-art pack QA (manifest v2). NEVER modifies source files.
// `--root DIR` checks a candidate delivery directory that holds manifest.json and assets/art/...
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(process.argv.includes('--root') ? process.argv[process.argv.indexOf('--root') + 1] : 'src/assets/art');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
if (manifest.role === 'preview') { console.log('✓ preview manifest parses. Preview is not a production-ready vendor pass.'); process.exit(0); }

/** Pixel contract v2: logical pixel cells, horizontal frame strips, binary alpha, small palettes. */
const SPEC = {
  'reef-base': { role: 'scenery', w: 320, h: 280, frames: 1, maxColors: 48 },
  'clam': { role: 'scenery', w: 64, h: 48, frames: 2, maxColors: 32 },
  'seahorse': { role: 'life', w: 16, h: 26, frames: 2, maxColors: 16 },
  'fish-clown': { role: 'fish', w: 32, h: 20, frames: 3, maxColors: 16 },
  'fish-tangblue': { role: 'fish', w: 32, h: 20, frames: 3, maxColors: 16 },
  'fish-tangyellow': { role: 'fish', w: 30, h: 22, frames: 3, maxColors: 16 },
  'fish-puffer': { role: 'fish', w: 28, h: 24, frames: 3, maxColors: 16 },
  'fish-angel': { role: 'fish', w: 30, h: 24, frames: 3, maxColors: 16 },
  'fish-koi-fry': { role: 'fish', w: 20, h: 12, frames: 3, maxColors: 16 },
  'fish-koi': { role: 'fish', w: 30, h: 18, frames: 3, maxColors: 16 },
  'fish-koi-gold': { role: 'fish', w: 34, h: 22, frames: 3, maxColors: 20 },
  'dragon-gate': { role: 'scenery', w: 52, h: 30, frames: 1, maxColors: 24 },
  'dragon': { role: 'life', w: 118, h: 38, frames: 3, maxColors: 20 },
  'pillar-west': { role: 'scenery', w: 28, h: 180, frames: 1, maxColors: 24 },
  'pillar-east': { role: 'scenery', w: 28, h: 152, frames: 1, maxColors: 24 },
  'turtle-green': { role: 'life', w: 34, h: 24, frames: 3, maxColors: 16 },
  'turtle-amber': { role: 'life', w: 34, h: 24, frames: 3, maxColors: 16 },
  'octo-coral': { role: 'life', w: 28, h: 24, frames: 3, maxColors: 16 },
  'octo-violet': { role: 'life', w: 28, h: 24, frames: 3, maxColors: 16 },
  'octo-jade': { role: 'life', w: 28, h: 24, frames: 3, maxColors: 16 },
  'swimmer-blue': { role: 'life', w: 30, h: 22, frames: 3, maxColors: 20 },
  'swimmer-sun': { role: 'life', w: 30, h: 22, frames: 3, maxColors: 20 },
  'swimmer-rose': { role: 'life', w: 30, h: 22, frames: 3, maxColors: 20 },
  'swimmer-whale': { role: 'life', w: 48, h: 36, frames: 3, maxColors: 24 },
  'food-pellet': { role: 'food', w: 5, h: 4, frames: 1, maxColors: 8 },
};
const EXPECTED = Object.entries(SPEC).map(([id, spec]) => ({ id, ...spec }));
const ROLES = ['fish', 'scenery', 'food', 'weather', 'decoration', 'life', 'ui'];
const errors = [];

if (!manifest.pack || !manifest.version || !Array.isArray(manifest.assets) || !manifest.assets.length) errors.push('pack/version/assets must be present');
const ids = manifest.assets?.map(slot => slot.id) ?? [];
if (new Set(ids).size !== ids.length) errors.push('asset ids must be unique');
for (const spec of EXPECTED) if (!ids.includes(spec.id)) errors.push(`missing slot ${spec.id}`);
for (const id of ids) if (!(id in SPEC)) errors.push(`unexpected slot ${id}`);

let checked = 0;
for (const slot of manifest.assets ?? []) {
  const spec = SPEC[slot.id];
  if (!spec) continue;
  try {
    if (slot.role !== spec.role) throw new Error(`role must be ${spec.role}`);
    if (!/^[a-z0-9_-]+$/.test(slot.id)) throw new Error('invalid id');
    // ui-* menu icons may drop the prefix in the file name; core slots keep their exact path.
    const okFile = slot.id.startsWith('ui-')
      ? slot.file === `assets/art/ui/${slot.id.slice(3)}.webp`
      : slot.file === `assets/art/${slot.role}/${slot.id}.webp`;
    if (!okFile) throw new Error(`file must follow assets/art/${slot.role}/${slot.id}.webp`);
    if (!ROLES.includes(slot.role)) throw new Error('unknown role');
    if (slot.frames !== spec.frames) throw new Error(`frames must be ${spec.frames}`);
    if (slot.loopStart !== undefined && (!Number.isInteger(slot.loopStart) || slot.loopStart >= slot.frames)) throw new Error('loopStart out of range');
    const full = path.resolve(root, slot.file);
    if (!full.startsWith(root + path.sep)) throw new Error(`path outside pack: ${slot.file}`);
    const meta = await sharp(full).metadata();
    if (meta.format !== 'webp' || !meta.hasAlpha) throw new Error('must be RGBA WebP with alpha');
    if ((meta.pages ?? 1) !== 1) throw new Error('must be one static horizontal strip, not an animated WebP');
    const expectW = spec.w * spec.frames;
    if (meta.width !== expectW || meta.height !== spec.h) throw new Error(`expected ${expectW}×${spec.h}px strip (${spec.frames} frames of ${spec.w}×${spec.h}), got ${meta.width}×${meta.height}`);
    const stat = await fs.stat(full); if (stat.size > 350 * 1024) throw new Error('asset exceeds 350 KiB budget');
    const { data, info } = await sharp(full).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const colors = new Set();
    let semi = 0, opaque = 0, emptyFrames = 0;
    const frameOpaque = new Array(spec.frames).fill(0);
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4; const a = data[i + 3];
      if (a !== 0 && a !== 255) semi++;
      if (a === 0) continue;
      opaque++; frameOpaque[Math.floor(x / spec.w)]++;
      colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    }
    if (semi > 0) throw new Error(`${semi} semi-transparent pixels; pixel art alpha must be 0 or 255`);
    if (opaque === 0) throw new Error('empty sprite');
    for (let f = 0; f < spec.frames; f++) if (!frameOpaque[f]) emptyFrames++;
    if (emptyFrames) throw new Error(`${emptyFrames} empty frame(s) in strip`);
    if (colors.size > spec.maxColors) throw new Error(`${colors.size} opaque colors exceeds palette budget ${spec.maxColors}`);
    if (slot.id === 'reef-base') {
      const ratio = opaque / (spec.w * spec.h);
      if (ratio < 0.12 || ratio > 0.7) throw new Error(`reef-base opaque ratio ${ratio.toFixed(2)} outside 0.12–0.70`);
    }
    checked++;
  } catch (error) { errors.push(`${slot.id}: ${error.message}`); }
}
for (const error of errors) console.error(`✗ ${error}`);
if (!errors.length) console.log(`✓ ${manifest.pack} ${manifest.version}: ${checked} pixel slots passed strip/grid/binary-alpha/palette checks (not visual approval).`);
process.exitCode = errors.length ? 1 : 0;
