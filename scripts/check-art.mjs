#!/usr/bin/env node
// Art vendor QA. NEVER modifies source files. `--root DIR` checks a candidate delivery.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(process.argv.includes('--root') ? process.argv[process.argv.indexOf('--root') + 1] : 'src/assets/art');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
if (manifest.role === 'preview') { console.log('✓ preview manifest parses. Preview is not a production-ready vendor pass.'); process.exit(0); }
const signed = (base, file) => { const full = path.resolve(base, file); if (!full.startsWith(base + path.sep)) throw new Error(`path outside pack: ${file}`); return full; };
const required = ['shadow-silhouette', 'glass-dome', 'tank-mask', 'weather-sky', 'horizon-back', 'horizon-mid', 'moss-cave', 'reeds-left', 'reeds-right', 'moss-cave-blank', 'sea-floor', 'stone-a', 'frond-a', 'seed-pellet', 'cardinal-fish', 'ripple-fish', 'moss-fish', 'mood-calm', 'mood-busy', 'mood-surge', 'app-icon'];
const dimensions = {
  'shadow-silhouette': 646, 'glass-dome': 646, 'tank-mask': 646, 'weather-sky': 646, 'horizon-back': 646,
  'horizon-mid': 646, 'moss-cave': 646, 'reeds-left': 646, 'reeds-right': 646, 'moss-cave-blank': 646,
  'sea-floor': 646, 'stone-a': 180, 'frond-a': 130, 'seed-pellet': 32, 'cardinal-fish': 128,
  'ripple-fish': 100, 'moss-fish': 132, 'mood-calm': 132, 'mood-busy': 132, 'mood-surge': 132, 'app-icon': 1024,
};
const expected = manifest.role === 'vendor' ? Object.keys(dimensions) : manifest.assets.map(slot => slot.id);
const ids = manifest.assets?.map(slot => slot.id) ?? [];
const errors = []; const warned = [];
if (!manifest.pack || !manifest.version || !ids.length || new Set(ids).size !== ids.length) errors.push('pack/version/assets ids must be present and unique');
for (const id of expected) if (!ids.includes(id)) errors.push(`missing slot ${id}`);
for (const id of ids) if (!(id in dimensions)) errors.push(`unexpected slot ${id}`);
for (const slot of manifest.assets ?? []) {
  try {
    if (!['fish', 'scenery', 'food', 'weather', 'decoration', 'life', 'ui'].includes(slot.role)) throw new Error('unknown role');
    if (slot.id.startsWith('ui') && slot.role !== 'ui') throw new Error('controls must use role ui');
    if (!/^[a-z0-9_-]+$/.test(slot.id)) throw new Error('invalid id');
    if (slot.file !== `assets/art/${slot.role}/${slot.id}.webp` && !(slot.id.startsWith('ui-') && slot.file === `assets/art/ui/${slot.id.slice(3)}.webp`)) throw new Error('file path does not follow the contract');
    if (!Number.isInteger(slot.frames) || slot.frames < 1 || slot.frames > 16) throw new Error('frames must be 1..16');
    if (slot.loopStart !== undefined && (!Number.isInteger(slot.loopStart) || slot.loopStart >= slot.frames)) throw new Error('loopStart out of range');
    const p = signed(root, slot.file); const meta = await sharp(p, { animated: true }).metadata();
    if (meta.format !== 'webp' || !meta.hasAlpha) errors.push(`${slot.id}: must be lossy or lossless RGBA WebP with alpha`);
    if (slot.id in dimensions && meta.width !== dimensions[slot.id]) errors.push(`${slot.id}: expected ${dimensions[slot.id]}px logical cell, got ${meta.width}px`);
    if (meta.height !== meta.width * slot.frames) errors.push(`${slot.id}: height must equal width × ${slot.frames}`);
    if (slot.frames > 1 && meta.pageHeight !== meta.height) errors.push(`${slot.id}: animated slots must use encoded frames, not a static sheet`);
    const stat = await fs.stat(p); if (stat.size > 1024 * 350) errors.push(`${slot.id}: asset exceeds 350 KiB budget`);
    if (slot.id === 'tank-mask') {
      const { data, info } = await sharp(p).raw().toBuffer({ resolveWithObject: true });
      let opaque = 0, clear = 0;
      for (let i = 0; i < data.length; i += info.channels) { const alpha = data[i + 3]; if (alpha < 4) clear++; if (alpha > 251) opaque++; }
      if (opaque / (info.width * info.height) < .24 || clear / (info.width * info.height) < .12) errors.push('tank-mask: clear outside/opaque bowl alpha test failed');
      if (info.width !== 646 || info.height !== 553) errors.push('tank-mask must be the entire 646x553 viewport');
    }
    if (slot.id === 'tank-mask' && slot.frames !== 1) errors.push('tank-mask cannot be animated');
  } catch (error) { errors.push(`${slot.id}: ${error.message}`); }
}
for (const error of errors) console.error(`✗ ${error}`);
for (const warn of warned) console.warn(`! ${warn}`);
if (!errors.length) console.log(`✓ ${manifest.pack} ${manifest.version}: ${ids.length} slots passed file/alpha/geometry checks (not visual approval).`);
process.exitCode = errors.length ? 1 : 0;
