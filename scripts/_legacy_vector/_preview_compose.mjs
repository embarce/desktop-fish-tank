import sharp from 'sharp';
import path from 'node:path';

const PACK = path.resolve('scripts/_pack_candidate');
const A = (p) => path.join(PACK, 'assets/art', p);
const W = 646, H = 646;

// 各层已是 646×646 且自带位置信息，直接原样叠加即可
const layers = [
  'weather/weather-sky.webp',
  'scenery/horizon-back.webp',
  'scenery/horizon-mid.webp',
  'scenery/moss-cave.webp',
  'scenery/reeds-left.webp',
  'scenery/reeds-right.webp',
  'scenery/sea-floor.webp',
];

const composites = [];
for (const p of layers) {
  composites.push({ input: await sharp(A(p)).png().toBuffer(), left: 0, top: 0 });
}
// 三条鱼：从动画帧条取第一帧，放到中游动区
const fishPos = [
  { p: 'fish/cardinal-fish.webp', left: 300, top: 215, w: 120 },
  { p: 'fish/ripple-fish.webp', left: 210, top: 165, w: 92 },
  { p: 'fish/moss-fish.webp', left: 370, top: 300, w: 108 },
];
for (const f of fishPos) {
  const meta = await sharp(A(f.p), { animated: true }).metadata();
  const frameH = Math.round(meta.height / 6);
  const first = await sharp(A(f.p)).extract({ left: 0, top: 0, width: meta.width, height: frameH })
    .resize(f.w, f.w, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  composites.push({ input: first, left: f.left, top: f.top });
}
// 玻璃高光、接触阴影
composites.push({ input: await sharp(A('decoration/glass-dome.webp')).png().toBuffer(), left: 0, top: 0 });
composites.push({ input: await sharp(A('decoration/shadow-silhouette.webp')).png().toBuffer(), left: 0, top: 0 });

await sharp({ create: { width: W, height: H, channels: 3, background: '#0c2b2d' } })
  .composite(composites).png().toFile('scripts/_pack_candidate/preview-composite.png');
console.log('preview written');
