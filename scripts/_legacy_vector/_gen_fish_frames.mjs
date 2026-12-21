import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const RAW = path.resolve('scripts/_ai_raw');
const PACK = path.resolve('scripts/_pack_candidate');

const FISH = [
  { id: 'cardinal-fish', size: 128 },
  { id: 'ripple-fish', size: 100 },
  { id: 'moss-fish', size: 132 },
];

// 生成一条鱼的 6 帧：尾巴区域做水平正弦摆动，身体/头/眼保持不动
// 相位：0→1→2 起势，2→3→4→5→2 循环。摆幅序列对称。
const SWING = [-1.0, -0.55, 0, 0.55, 1.0, 0.55]; // 尾尖水平位移系数

async function getFishRGBA(id, size) {
  const { data, info } = await sharp(path.join(RAW, id + '.png')).raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, ch = info.channels;
  let rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = data[i * ch];
    rgba[i * 4 + 1] = data[i * ch + 1];
    rgba[i * 4 + 2] = data[i * ch + 2];
    rgba[i * 4 + 3] = ch >= 4 ? data[i * ch + 3] : 255;
  }
  // 抠品红
  const visited = new Uint8Array(w * h), stack = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  const isBg = (idx) => { const p = idx*4, r=rgba[p], g=rgba[p+1], b=rgba[p+2]; return r>175 && b>130 && g<110 && (r-g)>90 && (b-g)>55; };
  while (stack.length) { const idx = stack.pop(); if (visited[idx]) continue; visited[idx]=1; if (!isBg(idx)) continue; rgba[idx*4+3]=0; const x=idx%w,y=(idx/w)|0; if(x>0)stack.push(idx-1); if(x<w-1)stack.push(idx+1); if(y>0)stack.push(idx-w); if(y<h-1)stack.push(idx+w); }
  // trim + 缩放到 size（留安全边）
  const trimmed = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).trim({ threshold: 8 }).raw().toBuffer({ resolveWithObject: true });
  const cw = trimmed.info.width, chh = trimmed.info.height;
  const pad = Math.max(2, Math.round(size * 0.03));
  const composed = await sharp(trimmed.data, { raw: { width: cw, height: chh, channels: 4 } })
    .resize(size - pad*2, size - pad*2, { fit: 'contain', background: { r:0,g:0,b:0,alpha:0 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r:0,g:0,b:0,alpha:0 } })
    .raw().toBuffer({ resolveWithObject: true });
  return { rgba: Buffer.from(composed.data), w: size, h: size, contentLeft: pad, contentTop: pad, contentW: size-pad*2, contentH: size-pad*2 };
}

function makeFrame(base, swing) {
  const { rgba, w, h, contentLeft, contentTop, contentW, contentH } = base;
  const out = Buffer.from(rgba);
  // 尾巴位于左侧约 0~38% 内容宽度区域，越靠左摆幅越大
  const tailStart = contentLeft + contentW * 0.40;
  const maxShift = swing * contentW * 0.06;
  for (let y = contentTop; y < contentTop + contentH; y++) {
    for (let x = contentLeft; x < tailStart; x++) {
      const idx = y * w + x;
      const srcX = x + maxShift * ((tailStart - x) / (tailStart - contentLeft));
      const si = y * w + Math.round(srcX);
      if (si < 0 || si >= w * h) continue;
      out[idx * 4] = rgba[si * 4];
      out[idx * 4 + 1] = rgba[si * 4 + 1];
      out[idx * 4 + 2] = rgba[si * 4 + 2];
      out[idx * 4 + 3] = rgba[si * 4 + 3];
    }
  }
  return out;
}

async function main() {
  for (const { id, size } of FISH) {
    const base = await getFishRGBA(id, size);
    const frames = [];
    for (let i = 0; i < 6; i++) {
      const f = makeFrame(base, SWING[i]);
      // alpha 保护像素
      f[((size - 1) * size + (size - 1)) * 4 + 3] = 250;
      frames.push({ input: await sharp(f, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer(), duration: 120 });
    }
    const dest = path.join(PACK, 'assets/art/fish', id + '.webp');
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const anim = await sharp(frames[0].input, { animated: true })
      .webp({ animated: true, quality: 90, effort: 6 })
      .toBuffer();
    // 用多帧输入重新编码（上面只用了第一帧，这里用全帧）
    const anim2 = await sharp(frames.map(f => f.input)).webp({ animated: true, quality: 90, effort: 6 }).toBuffer();
    await fs.writeFile(dest, anim2);
    console.log(id, '->', path.relative(PACK, dest), `${size}x${size} x6`);
  }
}
main().catch(e => { console.error(e); process.exit(1); });
