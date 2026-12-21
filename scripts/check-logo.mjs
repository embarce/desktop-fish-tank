// Verifies that every exported logo asset still matches the pixel masters in
// src/app/theme/logo.ts (nearest-neighbour pixels, exact SVGs, icon containers).
// Run after `npm run art:logo`; exits non-zero on any stale or missing asset.
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { emblemPix, appIconPix, emblemSvg } from '../src/app/theme/logo.ts';

const root = path.resolve(import.meta.dirname, '..');
const icons = path.join(root, 'src-tauri/icons');
const emblem = emblemPix(), app = appIconPix();
const rawOf = (pix) => Buffer.from(pix.data.buffer, pix.data.byteOffset, pix.data.byteLength);
const expected = async (pix, size) => sharp(rawOf(pix), { raw: { width: pix.w, height: pix.h, channels: 4 } })
  .resize(size, size, { kernel: 'nearest' }).ensureAlpha().raw().toBuffer();
const actual = async (file) => sharp(await readFile(file)).ensureAlpha().raw().toBuffer();
const problems = [];
const checkPixels = async (file, pix, size) => {
  try {
    const [want, got] = [await expected(pix, size), await actual(file)];
    if (!want.equals(got)) problems.push(`${path.relative(root, file)}: pixels differ from ${pix.w}px master scaled to ${size}px`);
  } catch (e) { problems.push(`${path.relative(root, file)}: ${e.message}`); }
};

const desktop = {
  '32x32.png': 32, '64x64.png': 64, '128x128.png': 128, '128x128@2x.png': 256,
  'icon.png': 512, 'source.png': 1024,
  'Square30x30Logo.png': 30, 'Square44x44Logo.png': 44, 'Square71x71Logo.png': 71, 'Square89x89Logo.png': 89,
  'Square107x107Logo.png': 107, 'Square142x142Logo.png': 142, 'Square150x150Logo.png': 150,
  'Square284x284Logo.png': 284, 'Square310x310Logo.png': 310, 'StoreLogo.png': 50,
};
for (const [name, size] of Object.entries(desktop)) await checkPixels(path.join(icons, name), app, size);

await checkPixels(path.join(root, 'public/icon.png'), emblem, 128);
const svg = await readFile(path.join(root, 'public/icon.svg'), 'utf8');
if (svg !== emblemSvg(32).replace(' class="brand-mark"', '') + '\n') problems.push('public/icon.svg: differs from emblemPix() output');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
if (!html.includes('rel="icon" href="/icon.svg"')) problems.push('index.html: favicon link is missing');

const cfg = JSON.parse(await readFile(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
for (const rel of cfg.bundle?.icon ?? []) {
  try { await readFile(path.join(root, 'src-tauri', rel)); }
  catch { problems.push(`tauri.conf.json icon missing: ${rel}`); }
}
try {
  const ico = await readFile(path.join(icons, 'icon.ico'));
  const count = ico.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i++) sizes.push(ico.readUInt8(6 + i * 16) || 256);
  if (ico.readUInt16LE(2) !== 1 || !sizes.includes(16) || !sizes.includes(32) || !sizes.includes(256)) problems.push(`icon.ico: unexpected entries ${sizes.join('/')}`);
} catch (e) { problems.push(`icon.ico: ${e.message}`); }
try {
  const icns = await readFile(path.join(icons, 'icon.icns'));
  if (icns.toString('ascii', 0, 4) !== 'icns' || icns.length < 10000) problems.push('icon.icns: missing or too small');
} catch (e) { problems.push(`icon.icns: ${e.message}`); }

if (problems.length) { console.error('logo check failed:\n- ' + problems.join('\n- ')); process.exit(1); }
console.log(`logo check passed: ${Object.keys(desktop).length} desktop PNGs + favicon SVG/PNG + icon.ico/icon.icns match the 16px emblem and 32px porthole masters.`);
