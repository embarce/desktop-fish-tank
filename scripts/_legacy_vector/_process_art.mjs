import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const RAW = path.resolve('scripts/_ai_raw');
const PACK = path.resolve('scripts/_pack_candidate');

// 候选包尺寸（按用户选择：全屏层走脚本断言的 646×646）
const DIMS = {
  'shadow-silhouette': [646, 646], 'glass-dome': [646, 646], 'tank-mask': [646, 646],
  'weather-sky': [646, 646], 'horizon-back': [646, 646], 'horizon-mid': [646, 646],
  'moss-cave': [646, 646], 'reeds-left': [646, 646], 'reeds-right': [646, 646],
  'moss-cave-blank': [646, 646], 'sea-floor': [646, 646],
  'stone-a': [180, 180], 'frond-a': [130, 130], 'seed-pellet': [32, 32],
  'cardinal-fish': [128, 128], 'ripple-fish': [100, 100], 'moss-fish': [132, 132],
  'mood-calm': [132, 132], 'mood-busy': [132, 132], 'mood-surge': [132, 132],
  'app-icon': [1024, 1024],
};

const ROLE = {
  'shadow-silhouette': 'decoration', 'glass-dome': 'decoration', 'tank-mask': 'ui',
  'weather-sky': 'weather', 'horizon-back': 'scenery', 'horizon-mid': 'scenery',
  'moss-cave': 'scenery', 'reeds-left': 'scenery', 'reeds-right': 'scenery',
  'moss-cave-blank': 'scenery', 'sea-floor': 'scenery', 'stone-a': 'scenery', 'frond-a': 'scenery',
  'seed-pellet': 'food', 'cardinal-fish': 'fish', 'ripple-fish': 'fish', 'moss-fish': 'fish',
  'mood-calm': 'life', 'mood-busy': 'life', 'mood-surge': 'life', 'app-icon': 'ui',
};
async function resolveDest(id) { return path.join(PACK, 'assets/art', ROLE[id], id + '.webp'); }

const BG = {
  'cardinal-fish': 'strict', 'ripple-fish': 'strict', 'moss-fish': 'strict',
  'app-icon': 'strict',
};

const alphaGuard = (buf, w, h) => {
  const i = ((h - 1) * w + (w - 1)) * 4;
  if (i + 3 < buf.length) buf[i + 3] = 250;
  return buf;
};

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

// 全局色键：按"品红纯度"计算柔性 alpha，能抠掉被主体包围的品红
function keyMagentaGlobal(rgba, w, h) {
  const out = Buffer.from(rgba);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4, r = rgba[p], g = rgba[p + 1], b = rgba[p + 2], a = rgba[p + 3];
    if (a === 0) continue;
    const m = Math.min(r, b) - g;            // 品红特征强度
    const sat = Math.min(r, b);
    const bg = clamp01((m - 40) / 60) * clamp01((sat - 100) / 55);
    if (bg <= 0) continue;
    const keep = 1 - bg;
    out[p + 3] = Math.round(a * keep);
    if (keep > 0 && keep < 1) {
      const mid = (r + g + b) / 3;
      out[p] = Math.round(r * keep + mid * bg);
      out[p + 1] = Math.round(g * keep + mid * bg);
      out[p + 2] = Math.round(b * keep + mid * bg);
    }
  }
  return out;
}

// 黑底用连通域 floodfill：保护洞内暗部（不与边缘连通）
function keyBlackConnected(rgba, w, h) {
  const visited = new Uint8Array(w * h), stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  const isBg = (idx) => {
    const p = idx * 4, r = rgba[p], g = rgba[p+1], b = rgba[p+2];
    const mx = Math.max(r,g,b), mn = Math.min(r,g,b);
    return mx < 32 && (mx - mn) < 22;
  };
  while (stack.length) {
    const idx = stack.pop();
    if (visited[idx]) continue;
    visited[idx] = 1;
    if (!isBg(idx)) continue;
    rgba[idx * 4 + 3] = 0;
    const x = idx % w, y = (idx / w) | 0;
    if (x > 0) stack.push(idx - 1);
    if (x < w - 1) stack.push(idx + 1);
    if (y > 0) stack.push(idx - w);
    if (y < h - 1) stack.push(idx + w);
  }
  return rgba;
}

// 鱼：品红底最纯净，用严格阈值彻底抠掉（含半透明边缘）
function keyMagentaStrict(rgba, w, h) {
  for (let i = 0; i < w * h; i++) {
    const p = i * 4, r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    if (r > 140 && b > 110 && g < 125 && (r - g) > 65 && (b - g) > 50) rgba[p + 3] = 0;
  }
  return rgba;
}

function keyConnected(rgba, w, h, mode) {
  if (mode === 'strict') return keyMagentaStrict(rgba, w, h);
  return mode === 'magenta' ? keyMagentaGlobal(rgba, w, h) : keyBlackConnected(rgba, w, h);
}

async function loadRGBA(id) {
  const { data, info } = await sharp(path.join(RAW, id + '.png')).raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, ch = info.channels;
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = data[i * ch];
    rgba[i * 4 + 1] = data[i * ch + 1];
    rgba[i * 4 + 2] = data[i * ch + 2];
    rgba[i * 4 + 3] = ch >= 4 ? data[i * ch + 3] : 255;
  }
  return { rgba, w, h };
}

async function outputWebp(id, rgba, w, h, tw, th) {
  const dest = await resolveDest(id);
  const trimmed = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
    .trim({ threshold: 8 }).raw().toBuffer({ resolveWithObject: true });
  const cw = trimmed.info.width || w, chh = trimmed.info.height || h;
  const pad = Math.max(2, Math.round(Math.min(tw, th) * 0.02));
  const composed = await sharp(trimmed.data, { raw: { width: cw, height: chh, channels: 4 } })
    .resize(tw - pad * 2, th - pad * 2, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .raw().toBuffer({ resolveWithObject: true });
  const guarded = alphaGuard(Buffer.from(composed.data), composed.info.width, composed.info.height);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await sharp(guarded, { raw: { width: composed.info.width, height: composed.info.height, channels: 4 } })
    .webp({ quality: 90, effort: 6 }).toFile(dest);
  console.log(id, '->', path.relative(PACK, dest), `${tw}x${th}`);
}

async function main() {
  await fs.mkdir(PACK, { recursive: true });
  for (const [id, mode] of Object.entries(BG)) {
    const [tw, th] = DIMS[id];
    const { rgba, w, h } = await loadRGBA(id);
    if (mode === 'none') {
      const dest = await resolveDest(id);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const raw = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
        .resize(tw, th).raw().toBuffer({ resolveWithObject: true });
      const guarded = alphaGuard(Buffer.from(raw.data), raw.info.width, raw.info.height);
      await sharp(guarded, { raw: { width: tw, height: th, channels: 4 } })
        .webp({ quality: 90, effort: 6 }).toFile(dest);
      console.log(id, '->', path.relative(PACK, dest), `${tw}x${th}`);
      continue;
    }
    const keyed = keyConnected(rgba, w, h, mode);
    await outputWebp(id, keyed, w, h, tw, th);
  }
}
main().catch(e => { console.error(e); process.exit(1); });
