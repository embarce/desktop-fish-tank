import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const PACK = path.resolve('scripts/_pack_candidate');
const W = 646, H = 646;
const save = async (id, svg) => {
  const dest = path.join(PACK, 'assets/art/scenery', id + '.webp');
  const buf = await sharp(Buffer.from(svg)).resize(W, H).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  buf.data[((H-1)*W+(W-1))*4+3] = 250;
  await sharp(buf.data, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 90, effort: 6 }).toFile(dest);
  console.log(id, '->', path.relative(PACK, dest));
};

// weather-sky：深水渐变 + 左上柔光（程序生成，无 AI 残留）
{
  const dest = path.join(PACK, 'assets/art/weather/weather-sky.webp');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#295958"/><stop offset=".42" stop-color="#154343"/><stop offset="1" stop-color="#092b2d"/></linearGradient>
    <radialGradient id="halo" cx="28%" cy="22%" r="60%"><stop offset="0" stop-color="#c1d7aa" stop-opacity=".18"/><stop offset="1" stop-color="#82c3b3" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <rect width="${W}" height="${H}" fill="url(#halo)"/>
  </svg>`;
  const buf = await sharp(Buffer.from(svg)).resize(W,H).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  buf.data[((H-1)*W+(W-1))*4+3]=250;
  await fs.mkdir(path.dirname(dest),{recursive:true});
  await sharp(buf.data,{raw:{width:W,height:H,channels:4}}).webp({quality:88,effort:6}).toFile(dest);
  console.log('weather-sky ->', path.relative(PACK,dest));
}

// horizon-back：远山剪影，低反差薄雾
await save('horizon-back', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d6e63" stop-opacity=".55"/><stop offset="1" stop-color="#2b5b52" stop-opacity=".12"/></linearGradient></defs>
<path d="M 0 ${H*.52} Q ${W*.12} ${H*.40} ${W*.24} ${H*.47} T ${W*.5} ${H*.42} T ${W*.78} ${H*.46} T ${W} ${H*.40} L ${W} ${H*.72} L 0 ${H*.72} Z" fill="url(#m)"/>
</svg>`);

// horizon-mid：第二道远岸，稍清晰
await save('horizon-mid', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c5a50" stop-opacity=".7"/><stop offset="1" stop-color="#204941" stop-opacity=".15"/></linearGradient></defs>
<path d="M 0 ${H*.66} Q ${W*.18} ${H*.60} ${W*.34} ${H*.65} T ${W*.66} ${H*.61} T ${W} ${H*.64} L ${W} ${H*.80} L 0 ${H*.80} Z" fill="url(#m2)"/>
</svg>`);

// moss-cave：苔石洞，右下聚焦，保留暖色深处反射
await save('moss-cave', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs>
<radialGradient id="arch" cx="50%" cy="58%" r="52%"><stop offset="0" stop-color="#0a2426"/><stop offset=".42" stop-color="#123a38"/><stop offset="1" stop-color="#1e4a43" stop-opacity="0"/></radialGradient>
<linearGradient id="stone" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#305a52"/><stop offset="1" stop-color="#143634"/></linearGradient>
<radialGradient id="warm" cx="50%" cy="66%" r="18%"><stop offset="0" stop-color="#d8a45c" stop-opacity=".5"/><stop offset="1" stop-color="#d8a45c" stop-opacity="0"/></radialGradient>
</defs>
<g transform="translate(${W*.12} ${H*.10})">
<ellipse cx="${W*.42}" cy="${H*.52}" rx="${W*.30}" ry="${H*.28}" fill="url(#stone)"/>
<ellipse cx="${W*.42}" cy="${H*.54}" rx="${W*.17}" ry="${H*.19}" fill="url(#arch)"/>
<ellipse cx="${W*.42}" cy="${H*.60}" rx="${W*.10}" ry="${H*.09}" fill="url(#warm)"/>
<path d="M ${W*.20} ${H*.52} Q ${W*.42} ${H*.30} ${W*.64} ${H*.52}" fill="none" stroke="#3d6b5e" stroke-opacity=".5" stroke-width="3"/>
</g>
</svg>`);

// reeds-left：左岸芦苇，向上伸到瓶肩，朝水中微弯
let reedsL = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g stroke-linecap="round" fill="none">`;
for (let i=0;i<7;i++){
  const x0=W*(0.02+i*0.035), topY=H*(0.12+ (i%3)*0.08), bend=W*(0.06+ i*0.012);
  const col=['#3f7a68','#4e8c72','#356b5c'][i%3];
  reedsL+=`<path d="M ${x0} ${H} Q ${x0+bend*.4} ${H*.5} ${x0+bend} ${topY}" stroke="${col}" stroke-width="${2.5+i%2}" opacity=".85"/>`;
  for(let j=1;j<5;j++){
    const t=j/5, y=H+(topY-H)*t, xx=x0+bend*t*t;
    const l=W*(0.035+0.02*Math.sin(t*Math.PI));
    reedsL+=`<path d="M ${xx} ${y} Q ${xx+l} ${y-l*.4} ${xx+l*1.3} ${y-l*.8}" stroke="${col}" stroke-width="1.6" opacity=".7"/>`;
    reedsL+=`<path d="M ${xx} ${y} Q ${xx-l*.7} ${y-l*.5} ${xx-l} ${y-l*1.0}" stroke="${col}" stroke-width="1.4" opacity=".6"/>`;
  }
}
reedsL+='</g></svg>';
await save('reeds-left', reedsL);

// reeds-right：右岸，较稀，右上留空
let reedsR = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g stroke-linecap="round" fill="none">`;
for (let i=0;i<4;i++){
  const x0=W*(0.90+i*0.025), topY=H*(0.42+(i%2)*0.12), bend=-W*(0.05+i*0.01);
  const col=['#2f6357','#3c7665'][i%2];
  reedsR+=`<path d="M ${x0} ${H} Q ${x0+bend*.4} ${H*.62} ${x0+bend} ${topY}" stroke="${col}" stroke-width="2.4" opacity=".8"/>`;
  for(let j=1;j<4;j++){
    const t=j/4, y=H+(topY-H)*t, xx=x0+bend*t*t, l=W*0.03;
    reedsR+=`<path d="M ${xx} ${y} Q ${xx+l} ${y-l*.4} ${xx+l*1.2} ${y-l*.7}" stroke="${col}" stroke-width="1.4" opacity=".6"/>`;
  }
}
reedsR+='</g></svg>';
await save('reeds-right', reedsR);

// sea-floor：底部沙砾沉积 + 沿岸薄荷光，不作透气色条
let stones='';
let seed=7;
const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
for(let i=0;i<70;i++){
  const x=rnd()*W, y=H*(0.86+rnd()*0.13), rx=2+rnd()*7, ry=1.5+rnd()*4;
  const c=['#7a8f7a','#9aa084','#6b8572','#b0a888'][i%4];
  stones+=`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${c}" opacity="${(0.25+rnd()*0.35).toFixed(2)}"/>`;
}
await save('sea-floor', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<defs><linearGradient id="sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fb89a" stop-opacity=".18"/><stop offset=".25" stop-color="#7e9c7d" stop-opacity=".5"/><stop offset="1" stop-color="#5c7d68" stop-opacity=".72"/></linearGradient></defs>
<path d="M 0 ${H*.88} Q ${W*.25} ${H*.84} ${W*.5} ${H*.87} T ${W} ${H*.86} L ${W} ${H} L 0 ${H} Z" fill="url(#sand)"/>
${stones}
<path d="M 0 ${H*.88} Q ${W*.25} ${H*.84} ${W*.5} ${H*.87} T ${W} ${H*.86}" fill="none" stroke="#a9d2b4" stroke-opacity=".35" stroke-width="2"/>
</svg>`);
