#!/usr/bin/env node
// Deterministic pixel-art generator for the flagship shark line, matching
// docs/art/AI_STYLE_GUIDE.md (bright 16-bit handcrafted underwater pixel art).
// Outputs RGBA WebP horizontal 3-frame strips with binary alpha + preview sheet.
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve('src/assets/art/shark-pack');
const ASSET_DIR = path.join(ROOT, 'assets/art/fish');
const PREVIEW = path.resolve('docs/art/shark-pack-preview.png');

const PAL = {
  ink: '#1f3c60', dark: '#3a6b9e', mid: '#4f8ec0', base: '#7eb6dc',
  light: '#b7e2f8', pale: '#e6f7ff', belly: '#fff8e8', bellyShade: '#dce9f2',
  fin: '#4f8ec0', finLight: '#9cd2ef', eyeW: '#fff8ea', eyeB: '#1b2b45',
  glint: '#ffffff', mouth: '#8c4a52', gold: '#ffd966',
  eggInk: '#4a280d', eggBase: '#f5d9a5', eggLight: '#ffe8bc', eggShade: '#d9b27c',
  eggSpot: '#c98a1e', eggPink: '#e9a6b0',
};
const rgb = (hex) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function make(w, h) {
  return { w, h, data: new Uint8ClampedArray(w * h * 4) };
}
function put(p, x, y, color) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return;
  const [r, g, b] = rgb(color);
  const i = (y * p.w + x) * 4;
  p.data[i] = r; p.data[i + 1] = g; p.data[i + 2] = b; p.data[i + 3] = 255;
}
function opaque(p, x, y) {
  return x >= 0 && y >= 0 && x < p.w && y < p.h && p.data[(y * p.w + x) * 4 + 3] === 255;
}
function rect(p, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(p, xx, yy, color);
}
function ellipse(p, cx, cy, rx, ry, color) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) put(p, x, y, color);
    }
  }
}
function poly(p, pts, color) {
  const ys = pts.map((t) => t[1]);
  const minY = Math.max(0, Math.floor(Math.min(...ys))), maxY = Math.min(p.h - 1, Math.ceil(Math.max(...ys)));
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) put(p, x, y, color);
    }
  }
}
/** 1px dark outline around the opaque silhouette, then restore interior pixels. */
function outline(p, color) {
  const copy = new Uint8ClampedArray(p.data);
  const base = make(p.w, p.h);
  base.data.set(copy);
  const [r, g, b] = rgb(color);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (opaque(base, x, y)) continue;
    let touch = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (opaque(base, x + dx, y + dy)) { touch = true; break; }
    }
    if (touch) {
      const i = (y * p.w + x) * 4;
      p.data[i] = r; p.data[i + 1] = g; p.data[i + 2] = b; p.data[i + 3] = 255;
    }
  }
  // Restore all original opaque pixels so outline never eats highlights.
  for (let i = 0; i < copy.length; i += 4) {
    if (copy[i + 3] === 255) {
      p.data[i] = copy[i]; p.data[i + 1] = copy[i + 1]; p.data[i + 2] = copy[i + 2]; p.data[i + 3] = 255;
    }
  }
}

/** Tail Y offset per frame: frame 0 up-stroke, 1 down-stroke, 2 neutral glide. */
function tailOffset(frame) { return frame === 0 ? -3 : frame === 1 ? 3 : 0; }
function pecOffset(frame) { return frame === 0 ? -1 : frame === 1 ? 1 : 0; }

/** Build one shark frame of a given stage, all facing right with stable body anchor. */
function buildShark(w, h, stage, frame) {
  const p = make(w, h);
  const cy = Math.round(h * 0.56);
  const tailX = Math.round(w * 0.18);
  const snoutX = w - 2;
  const cx = Math.round(w * 0.52);
  const rx = Math.round(w * (stage === 'pup' ? 0.30 : 0.32));
  const ry = Math.round(h * (stage === 'pup' ? 0.30 : 0.32));
  const to = tailOffset(frame);

  // Crescent tail fin: chunky two-lobe shark tail with upper lobe longer.
  poly(p, [
    [tailX + 7, cy + Math.round(to * 0.3)],
    [Math.max(1, tailX - 5), cy - Math.round(ry * 1.2) + to],
    [Math.max(1, tailX - 1), cy - Math.round(ry * 1.05) + to],
    [Math.max(1, tailX - 1), cy - Math.round(ry * 0.05) + to],
    [Math.max(1, tailX - 3), cy + Math.round(ry * 0.95) + to],
    [Math.max(1, tailX + 1), cy + Math.round(ry * 0.85) + to],
    [tailX + 7, cy + 2],
  ], PAL.fin);
  poly(p, [
    [tailX + 5, cy - 1],
    [Math.max(1, tailX - 3), cy - Math.round(ry * 0.85) + to],
    [Math.max(1, tailX), cy - Math.round(ry * 0.7) + to],
    [tailX + 3, cy + Math.round(to * 0.15)],
  ], PAL.finLight);

  // Tail peduncle connecting body to tail.
  poly(p, [
    [tailX + 3, cy - Math.round(ry * 0.3)],
    [cx - Math.round(rx * 0.6), cy - Math.round(ry * 0.55)],
    [cx - Math.round(rx * 0.6), cy + Math.round(ry * 0.55)],
    [tailX + 3, cy + Math.round(ry * 0.3)],
  ], PAL.base);

  // Tapered snout wedge (round, not pointy).
  poly(p, [
    [cx + Math.round(rx * 0.6), cy - Math.round(ry * 0.72)],
    [snoutX - 2, cy - Math.round(ry * 0.22)],
    [snoutX, cy + 1],
    [snoutX - 2, cy + Math.round(ry * 0.36)],
    [cx + Math.round(rx * 0.6), cy + Math.round(ry * 0.72)],
  ], PAL.base);

  // Rounded main body (chunky 16-bit silhouette).
  ellipse(p, cx, cy, rx, ry, PAL.base);

  // Tall swept-back dorsal fin with a chunky base (bigger for great/mega).
  const dorsalX = Math.round(w * 0.46);
  const dorsalH = Math.round(h * (stage === 'pup' ? 0.22 : stage === 'shark' ? 0.28 : 0.32));
  poly(p, [
    [dorsalX - 6, cy - ry + 4],
    [dorsalX, Math.max(1, cy - ry - dorsalH)],
    [dorsalX + 3, Math.max(1, cy - ry - dorsalH + 1)],
    [dorsalX + 8, cy - ry + 4],
  ], PAL.fin);
  poly(p, [
    [dorsalX - 3, cy - ry + 4],
    [dorsalX + 1, Math.max(1, cy - ry - dorsalH + 2)],
    [dorsalX + 4, cy - ry + 4],
  ], PAL.finLight);

  // Upper-left highlight clusters along the back (2-3px blocks, no noise).
  for (let x = cx - Math.round(rx * 0.65); x <= cx + Math.round(rx * 0.8); x++) {
    for (let y = cy - ry + 1; y <= cy - ry + 2; y++) {
      if (opaque(p, x, y)) put(p, x, y, PAL.light);
    }
  }
  rect(p, cx - Math.round(rx * 0.3), cy - ry + 1, Math.max(3, Math.round(rx * 0.55)), 1, PAL.pale);

  // Lower-right shadow band (hue-shifted blue, never black).
  for (let x = cx - Math.round(rx * 0.7); x <= cx + Math.round(rx * 0.9); x++) {
    for (let y = cy + ry - 2; y <= cy + ry; y++) {
      if (opaque(p, x, y)) put(p, x, y, PAL.mid);
    }
  }

  // Warm cream belly with a smooth 1px stepped transition band.
  for (let x = tailX + 8; x <= snoutX - 3; x++) {
    const t = (x - (tailX + 8)) / (snoutX - tailX - 11);
    const bellyTop = cy + Math.round(ry * (t > 0.78 ? 0.2 : 0.32));
    for (let y = bellyTop - 1; y <= cy + ry - 1; y++) {
      if (!opaque(p, x, y)) continue;
      put(p, x, y, y === bellyTop - 1 ? PAL.bellyShade : PAL.belly);
    }
  }

  // Rounded pectoral fin with frame sway.
  const pecX = Math.round(w * 0.56);
  poly(p, [
    [pecX - 3, cy + Math.round(ry * 0.3)],
    [pecX + 2, cy + ry + 3 + pecOffset(frame)],
    [pecX + 6, cy + Math.round(ry * 0.55)],
  ], PAL.fin);
  rect(p, pecX - 1, cy + Math.round(ry * 0.4), 2, 2, PAL.finLight);

  // Gills: 3 short 2px marks.
  const gillX = Math.round(w * 0.62);
  for (let g = 0; g < 3; g++) {
    for (let y = cy - 1; y <= cy; y++) put(p, gillX + g * 2, y, PAL.dark);
  }

  // Mouth: subtle dark line + tooth for great/mega.
  const mouthY = cy + Math.round(ry * 0.36);
  for (let x = snoutX - Math.max(4, Math.round(w * 0.09)); x <= snoutX - 1; x++) put(p, x, mouthY, PAL.dark);
  if (stage === 'great' || stage === 'mega') {
    rect(p, snoutX - Math.max(5, Math.round(w * 0.1)), mouthY + 1, 1, 1, PAL.eyeW);
  }

  // Big readable eye (4×4) with 1px glint + 2×2 cheek highlight.
  const eyeSize = 4;
  const eyeX = Math.round(w * 0.72), eyeY = cy - Math.max(3, Math.round(ry * 0.5));
  rect(p, eyeX, eyeY, eyeSize, eyeSize, PAL.eyeW);
  rect(p, eyeX + 1, eyeY + 1, eyeSize - 1, eyeSize - 1, PAL.eyeB);
  put(p, eyeX + 1, eyeY, PAL.glint);
  rect(p, eyeX - 3, eyeY + 2, 2, 2, PAL.light);
  // Determined brow for great/mega.
  if (stage === 'great' || stage === 'mega') {
    for (let x = eyeX - 1; x <= eyeX + eyeSize; x++) put(p, x, eyeY - 1, PAL.dark);
  }

  outline(p, PAL.ink);
  return p;
}

/** Egg frame: amber egg with tiny curled embryo and 1px wobble. */
function buildEgg(w, h, frame) {
  const p = make(w, h);
  const cx = Math.round(w * 0.5), cy = Math.round(h * 0.56);
  const wob = frame === 0 ? -1 : frame === 1 ? 1 : 0;
  ellipse(p, cx, cy + wob, Math.round(w * 0.38), Math.round(h * 0.36), PAL.eggBase);
  // upper-left highlight clusters
  for (let y = cy - Math.round(h * 0.3) + wob; y <= cy - Math.round(h * 0.1) + wob; y++) {
    for (let x = cx - Math.round(w * 0.26); x <= cx - Math.round(w * 0.08); x++) {
      if (opaque(p, x, y)) put(p, x, y, PAL.eggLight);
    }
  }
  // lower-right shade
  for (let y = cy + Math.round(h * 0.12) + wob; y <= cy + Math.round(h * 0.34) + wob; y++) {
    for (let x = cx + Math.round(w * 0.06); x <= cx + Math.round(w * 0.36); x++) {
      if (opaque(p, x, y)) put(p, x, y, PAL.eggShade);
    }
  }
  // speckles
  put(p, cx + 4, cy - 4 + wob, PAL.eggSpot);
  put(p, cx - 5, cy + 3 + wob, PAL.eggSpot);
  put(p, cx + 2, cy + 5 + wob, PAL.eggPink);
  // tiny embryo silhouette + eye
  ellipse(p, cx + 1, cy + 1 + wob, 4, 3, PAL.base);
  put(p, cx + 3, cy + wob, PAL.eyeW);
  put(p, cx + 4, cy + wob, PAL.eyeB);
  put(p, cx + 3, cy - 1 + wob, PAL.glint);
  outline(p, PAL.eggInk);
  return p;
}

function toCanvas(p) {
  return sharp(Buffer.from(p.data), { raw: { width: p.w, height: p.h, channels: 4 } }).png().toBuffer();
}

const SPECS = [
  { id: 'fish-shark-egg', w: 24, h: 18, make: (f) => buildEgg(24, 18, f) },
  { id: 'fish-shark-pup', w: 32, h: 20, make: (f) => buildShark(32, 20, 'pup', f) },
  { id: 'fish-shark', w: 40, h: 24, make: (f) => buildShark(40, 24, 'shark', f) },
  { id: 'fish-shark-great', w: 48, h: 28, make: (f) => buildShark(48, 28, 'great', f) },
  { id: 'fish-shark-mega', w: 60, h: 34, make: (f) => buildShark(60, 34, 'mega', f) },
];

await fs.mkdir(ASSET_DIR, { recursive: true });
const manifest = { pack: 'studio.lanterntide.shark-v1', role: 'vendor', version: '0.1.0', assets: [] };
const rendered = [];

for (const spec of SPECS) {
  const frames = [0, 1, 2].map(spec.make);
  const strip = make(spec.w * 3, spec.h);
  const colors = new Set();
  let semi = 0;
  for (let f = 0; f < 3; f++) {
    const fr = frames[f];
    for (let y = 0; y < spec.h; y++) for (let x = 0; x < spec.w; x++) {
      const si = (y * spec.w + x) * 4;
      const di = (y * strip.w + f * spec.w + x) * 4;
      for (let k = 0; k < 4; k++) strip.data[di + k] = fr.data[si + k];
      const a = fr.data[si + 3];
      if (a !== 0 && a !== 255) semi++;
      if (a === 255) colors.add(`${fr.data[si]},${fr.data[si + 1]},${fr.data[si + 2]}`);
    }
  }
  if (semi) throw new Error(`${spec.id}: ${semi} semi-transparent pixels`);
  if (colors.size > 16) throw new Error(`${spec.id}: ${colors.size} colors exceeds 16`);
  const file = `assets/art/fish/${spec.id}.webp`;
  await sharp(Buffer.from(strip.data), { raw: { width: strip.w, height: strip.h, channels: 4 } })
    .webp({ lossless: true, effort: 6 }).toFile(path.join(ROOT, file));
  manifest.assets.push({ id: spec.id, file, role: 'fish', frames: 3 });
  rendered.push({ spec, frames });
  console.log(`✓ ${spec.id}: ${spec.w * 3}×${spec.h}, ${colors.size} colors, 3 frames`);
}

await fs.writeFile(path.join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// Contact sheet on a bright cyan water background with stepped light shafts + warm sand.
const CW = 760, CH = 380;
const bg = make(CW, CH);
const water = ['#6fd2f2', '#2aa9e0', '#1479bc', '#0b4b85'];
for (let y = 0; y < CH; y++) {
  const band = y < 70 ? water[0] : y < 170 ? water[1] : y < 285 ? water[2] : water[3];
  for (let x = 0; x < CW; x++) put(bg, x, y, band);
}
// stepped light shafts (drawn behind sprites)
for (let s = 0; s < 4; s++) {
  const x0 = 50 + s * 180;
  for (let y = 0; y < 280; y++) {
    const shift = Math.round(y * 0.18);
    for (let x = x0 + shift; x < x0 + shift + 26; x++) put(bg, x, y, y < 110 ? '#a8e8ff' : '#5ec6ea');
  }
}
// surface ripple band
for (let x = 0; x < CW; x++) {
  const y = 16 + Math.round(Math.sin(x * 0.045) * 3);
  rect(bg, x, y, 1, 2, '#d8f6ff');
}
// warm sand island
for (let x = 20; x < CW - 20; x++) {
  const top = 336 + Math.round(Math.sin(x * 0.018) * 3);
  rect(bg, x, top, 1, CH - top, '#f5d9a5');
  rect(bg, x, top, 1, 3, '#ffe8bc');
  rect(bg, x, CH - 8, 1, 8, '#d9b27c');
}
// bubbles
for (const [bx, by, bs] of [[70, 170, 2], [90, 110, 1], [690, 150, 2], [710, 90, 1], [300, 190, 1]]) {
  rect(bg, bx, by, bs + 1, bs + 1, '#d8f6ff');
}

const sheet = sharp(Buffer.from(bg.data), { raw: { width: CW, height: CH, channels: 4 } });
const composites = [];
// Five evolution stages aligned on a common bottom baseline at 3× scale.
const baseline = 284;
let x = 20;
for (let i = 0; i < rendered.length; i++) {
  const { spec, frames } = rendered[i];
  const scale = 3;
  const fw = spec.w * scale, fh = spec.h * scale;
  const png = await toCanvas(frames[2]); // neutral glide
  composites.push({
    input: await sharp(png).resize(fw, fh, { kernel: 'nearest' }).png().toBuffer(),
    left: x, top: baseline - fh,
  });
  x += fw + 10;
}
// 3-frame motion strip of the great shark at 2× scale (bottom band).
const great = rendered[3];
for (let f = 0; f < 3; f++) {
  const png = await toCanvas(great.frames[f]);
  composites.push({
    input: await sharp(png).resize(great.spec.w * 2, great.spec.h * 2, { kernel: 'nearest' }).png().toBuffer(),
    left: 30 + f * 120, top: 296,
  });
}
await sheet.composite(composites).png().toFile(PREVIEW);
console.log(`✓ preview: ${PREVIEW}`);
