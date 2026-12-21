// Exports the pixel logo masters from src/app/theme/logo.ts to every place that
// ships a mark: favicon, in-app SVG, Tauri desktop icons, .icns/.ico and the
// generated mobile icon folders. Every PNG is scaled with nearest-neighbour so
// pixels stay on the grid (no smoothing).
import sharp from 'sharp';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { emblemPix, appIconPix, emblemSvg } from '../src/app/theme/logo.ts';

const root = path.resolve(import.meta.dirname, '..');
const icons = path.join(root, 'src-tauri/icons');
const emblem = emblemPix(); // 16×16
const app = appIconPix();   // 32×32

const rawOf = (pix) => Buffer.from(pix.data.buffer, pix.data.byteOffset, pix.data.byteLength);
const scale = async (pix, size) => sharp(rawOf(pix), { raw: { width: pix.w, height: pix.h, channels: 4 } })
  .resize(size, size, { kernel: 'nearest' }).png({ compressionLevel: 9 }).toBuffer();
const write = async (file, data) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, data); };

// ---- favicon + web icon ----
const svg = emblemSvg(32).replace(' class="brand-mark"', '');
await write(path.join(root, 'public/icon.svg'), svg + '\n');
await write(path.join(root, 'public/icon.png'), await scale(emblem, 128));

// ---- Tauri desktop PNGs ----
const desktop = {
  '32x32.png': 32, '64x64.png': 64,
  '128x128.png': 128, '128x128@2x.png': 256,
  'icon.png': 512, 'source.png': 1024,
  'Square30x30Logo.png': 30, 'Square44x44Logo.png': 44, 'Square71x71Logo.png': 71, 'Square89x89Logo.png': 89,
  'Square107x107Logo.png': 107, 'Square142x142Logo.png': 142, 'Square150x150Logo.png': 150,
  'Square284x284Logo.png': 284, 'Square310x310Logo.png': 310, 'StoreLogo.png': 50,
};
for (const [name, size] of Object.entries(desktop)) await write(path.join(icons, name), await scale(app, size));

// ---- icon.icns (iconset of exact multiples of the 32px master; 16px uses the emblem) ----
const iconset = path.join(tmpdir(), `lantern-tide-${process.pid}.iconset`);
await rm(iconset, { recursive: true, force: true });
await mkdir(iconset, { recursive: true });
const icnsEntries = [
  ['icon_16x16.png', emblem, 16], ['icon_16x16@2x.png', app, 32],
  ['icon_32x32.png', app, 32], ['icon_32x32@2x.png', app, 64],
  ['icon_128x128.png', app, 128], ['icon_128x128@2x.png', app, 256],
  ['icon_256x256.png', app, 256], ['icon_256x256@2x.png', app, 512],
  ['icon_512x512.png', app, 512], ['icon_512x512@2x.png', app, 1024],
];
for (const [name, pix, size] of icnsEntries) await writeFile(path.join(iconset, name), await scale(pix, size));
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(icons, 'icon.icns')]);
await rm(iconset, { recursive: true, force: true });

// ---- icon.ico (PNG-compressed entries; 16px uses the emblem) ----
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach(({ size, png }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o); dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2); dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8); dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...entries.map(e => e.png)]);
}
const ico = [];
for (const [size, pix] of [[16, emblem], [32, app], [64, app], [128, app], [256, app]]) ico.push({ size, png: await scale(pix, size) });
await writeFile(path.join(icons, 'icon.ico'), buildIco(ico));

// ---- generated android / ios folders: keep them in sync with the same master ----
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.name.endsWith('.png')) out.push(full);
  }
  return out;
}
let mobile = 0;
for (const dir of ['android', 'ios']) {
  const base = path.join(icons, dir);
  for (const file of await walk(base)) {
    const meta = await sharp(await readFile(file)).metadata();
    if (!meta.width || meta.width !== meta.height) continue;
    await writeFile(file, await scale(app, meta.width));
    mobile++;
  }
}

// ---- docs brand board (emblem + porthole app icon + size ladder) ----
await mkdir(path.join(root, '.qa/logo'), { recursive: true });
const board = [
  { input: await scale(emblem, 160), left: 32, top: 80 },
  { input: await scale(app, 256), left: 224, top: 32 },
  { input: await scale(app, 96), left: 520, top: 40 },
  { input: await scale(app, 64), left: 632, top: 56 },
  { input: await scale(app, 32), left: 712, top: 88 },
  { input: await scale(emblem, 64), left: 520, top: 176 },
  { input: await scale(emblem, 32), left: 600, top: 192 },
  { input: await scale(emblem, 16), left: 646, top: 200 },
  { input: await scale(app, 32), left: 690, top: 192 },
];
await sharp({ create: { width: 772, height: 320, channels: 4, background: { r: 242, g: 238, b: 226, alpha: 1 } } })
  .composite(board).png().toFile(path.join(root, 'docs/art/logo.png'));

const icns = await readFile(path.join(icons, 'icon.icns'));
const icoOut = await readFile(path.join(icons, 'icon.ico'));
console.log(`logo exported: svg favicon, 128 web png, ${Object.keys(desktop).length} desktop pngs, icon.icns ${icns.length}B, icon.ico ${icoOut.length}B, ${mobile} mobile pngs`);
