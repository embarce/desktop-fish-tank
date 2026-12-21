import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const PACK = path.resolve('scripts/_pack_candidate');
const W = 646, H = 646;

// 与 src/components/tank.ts 的 MASK 完全一致（相对坐标），用于 tank-mask 轮廓合同
const MASK = [[.061,.821],[.068,.681],[.099,.526],[.157,.405],[.251,.300],[.366,.226],[.506,.186],[.648,.193],[.788,.245],[.898,.339],[.943,.455],[.953,.620],[.950,.808],[.923,.864],[.754,.874],[.389,.875],[.091,.871]];
const pts = MASK.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ');

const save = async (id, role, svg, w = W, h = H) => {
  const dest = path.join(PACK, 'assets/art', role, id + '.webp');
  await fs.mkdir(path.dirname(dest), { recursive: true });
  // 右下角放 250 半透明像素保证 alpha 通道
  const buf = await sharp(Buffer.from(svg)).resize(w, h).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  buf.data[((h - 1) * w + (w - 1)) * 4 + 3] = 250;
  await sharp(buf.data, { raw: { width: w, height: h, channels: 4 } })
    .webp({ quality: 92, effort: 6 }).toFile(dest);
  console.log(id, '->', path.relative(PACK, dest), `${w}x${h}`);
};

// tank-mask：白色实体 + 透明外区
await save('tank-mask', 'ui', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><filter id="aa" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.6"/></filter></defs>
<polygon points="${pts}" fill="#ffffff" filter="url(#aa)"/>
</svg>`);

// glass-dome：仅玻璃反射、边沿亮线，覆盖在与 tank-mask 相同的轮廓上
const outline = MASK.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ');
await save('glass-dome', 'decoration', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs>
<linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dff3e6" stop-opacity=".20"/><stop offset=".35" stop-color="#bfe4dc" stop-opacity=".05"/><stop offset="1" stop-color="#8fd0d0" stop-opacity="0"/></linearGradient>
<linearGradient id="foot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fe4e0" stop-opacity="0"/><stop offset="1" stop-color="#bfeae4" stop-opacity=".16"/></linearGradient>
<clipPath id="bowl"><polygon points="${outline}"/></clipPath>
</defs>
<g clip-path="url(#bowl)">
<ellipse cx="${W*.30}" cy="${H*.16}" rx="${W*.22}" ry="${H*.05}" fill="url(#sheen)" transform="rotate(-18 ${W*.30} ${H*.16})"/>
<rect x="0" y="${H*.80}" width="${W}" height="${H*.10}" fill="url(#foot)"/>
</g>
<polygon points="${outline}" fill="none" stroke="#cfe9dd" stroke-opacity=".28" stroke-width="1.4"/>
<path d="M ${W*.07} ${H*.52} Q ${W*.05} ${H*.30} ${W*.20} ${H*.19}" fill="none" stroke="#e8f5e8" stroke-opacity=".34" stroke-width="2" stroke-linecap="round"/>
<path d="M ${W*.90} ${H*.80} Q ${W*.93} ${H*.62} ${W*.92} ${H*.45}" fill="none" stroke="#bfe4e2" stroke-opacity=".20" stroke-width="1.4" stroke-linecap="round"/>
</svg>`);

// shadow-silhouette：底部柔和接触阴影 + 极低透明玻璃形状影
await save('shadow-silhouette', 'decoration', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs>
<radialGradient id="contact" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#031a1c" stop-opacity=".55"/><stop offset="1" stop-color="#031a1c" stop-opacity="0"/></radialGradient>
<linearGradient id="ghost" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#052022" stop-opacity="0"/><stop offset="1" stop-color="#04191a" stop-opacity=".12"/></linearGradient>
</defs>
<ellipse cx="${W*.50}" cy="${H*.905}" rx="${W*.365}" ry="${H*.035}" fill="url(#contact)"/>
<polygon points="${outline}" fill="url(#ghost)" transform="translate(0 3)"/>
</svg>`);

// moss-cave-blank：与 moss-cave 同轮廓同投影，去掉苔/石细节，只留薄雾和暗面
await save('moss-cave-blank', 'scenery', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs>
<radialGradient id="cave" cx="50%" cy="62%" r="46%"><stop offset="0" stop-color="#0d2e30" stop-opacity=".92"/><stop offset=".55" stop-color="#133a38" stop-opacity=".62"/><stop offset="1" stop-color="#1b4742" stop-opacity="0"/></radialGradient>
<linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b5b52" stop-opacity="0"/><stop offset="1" stop-color="#244e48" stop-opacity=".18"/></linearGradient>
</defs>
<ellipse cx="${W*.62}" cy="${H*.66}" rx="${W*.26}" ry="${H*.22}" fill="url(#cave)"/>
<rect x="${W*.38}" y="${H*.55}" width="${W*.50}" height="${H*.30}" fill="url(#mist)"/>
</svg>`);

// stone-a：纸片石灰岩
await save('stone-a', 'scenery', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="g" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" stop-color="#567c73"/><stop offset=".3" stop-color="#335e5c"/><stop offset="1" stop-color="#133837"/></linearGradient></defs>
<path d="M ${W*.02} ${H*.12} Q ${W*.14} ${H*.55} ${W*.28} ${H*.58} Q ${W*.37} ${H*.46} ${W*.45} ${H*.68} Q ${W*.53} ${H*.53} ${W*.63} ${H*.39} Q ${W*.74} ${H*.54} ${W*.82} ${H*.63} Q ${W*.94} ${H*.49} ${W*.99} ${H*.18} L ${W} ${H} L 0 ${H} Z" fill="url(#g)"/>
</svg>`, 180, 180);

// frond-a：前景水草（5 根茎 + 小叶）
let frond = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g stroke-linecap="round" fill="none">`;
for (let i = 0; i < 5; i++) {
  const x = W * (0.5 + (i - 2) * 0.14), len = i === 2 ? H * 0.98 : H * (0.69 - (i % 3) * 0.107);
  const col = i % 2 ? '#50957e' : '#377a69';
  frond += `<path d="M ${x} ${H} Q ${x} ${H - len*.58} ${x} ${H - len}" stroke="${col}" stroke-width="${Math.max(2, W*.014)}"/>`;
  for (let j = 1; j < 6; j++) {
    const y = H - len*j/6, l = W*(0.10 + Math.sin(j/6*Math.PI)*0.085);
    frond += `<path d="M ${x} ${y} Q ${x+l*.55} ${y-l*.34} ${x+l} ${y-l*.56}" stroke="${col}" stroke-width="${Math.max(1.2, W*.008)}"/>`;
    frond += `<path d="M ${x} ${y} Q ${x-l*.52} ${y-l*.42} ${x-l*.80} ${y-l*.69}" stroke="${col}" stroke-width="${Math.max(1.2, W*.008)}"/>`;
  }
}
frond += '</g></svg>';
await save('frond-a', 'scenery', frond, 130, 130);

// seed-pellet：琥珀金沉水鱼食，约 60% 瓦片高，留透明边
await save('seed-pellet', 'food', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><radialGradient id="p" cx="36%" cy="32%" r="70%"><stop offset="0" stop-color="#f0cd86"/><stop offset=".5" stop-color="#c9974f"/><stop offset="1" stop-color="#8a5f34"/></radialGradient></defs>
<ellipse cx="${W*.5}" cy="${H*.52}" rx="${W*.30}" ry="${H*.28}" fill="url(#p)"/>
<ellipse cx="${W*.40}" cy="${H*.40}" rx="${W*.07}" ry="${H*.05}" fill="#fff3cf" opacity=".7"/>
</svg>`, 32, 32);
