/**
 * Painters are deliberately replaceable by a delivery pack. Every painter renders in
 * the SAME logical canvas as the corresponding raster slot: no parallax baked into PNGs.
 * This file is the working art spec in executable form.
 */
export type FishKind = 'cardinal' | 'ripple' | 'moss';
export type Stage = 'calm' | 'busy' | 'surge' | 'asleep';
export type Sky = 'dawn' | 'day' | 'dusk' | 'night' | 'rain' | 'fog' | 'clear' | 'cloudy' | 'snow' | 'wind' | 'storm';
export interface Painter { (ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void; }
export interface FishDesign { glyph: FishKind; name: string; latin: string; color: string; fin: string; belly: string; depth: number; size: number; speed: number; blurb: string; }
export const fishes: readonly FishDesign[] = [
  { glyph: 'cardinal', name: '栗子', latin: 'Tanichthys albonubes', color: '#f3b85e', fin: '#bf592c', belly: '#ffe2a5', depth: .65, size: 1.02, speed: 1.0, blurb: '白云山来的小访客，喜欢从灯下游过去。' },
  { glyph: 'ripple', name: '涟漪', latin: 'Microrasbora erythromicron', color: '#5aaea9', fin: '#286973', belly: '#cce3c6', depth: .8, size: .82, speed: 1.13, blurb: '一群很会躲闪的小鱼，总能找到最暖的那束光。' },
  { glyph: 'moss', name: '青苔', latin: 'Danio rerio', color: '#8bae79', fin: '#506b53', belly: '#e0d69a', depth: .38, size: 1.05, speed: .86, blurb: '不赶路的时候，它会在石头旁绕上一小圈。' },
];

export const painting: Record<string, Painter> = {};

function rgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}
export function skycoat(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, kind: Sky = 'dusk'): void {
  const grad = ctx.createLinearGradient(0, 70, 0, h);
  const [top, middle, bottom] = kind === 'night' ? ['#112f33', '#183e43', '#082526'] : kind === 'dawn' || kind === 'dusk' ? ['#295958', '#164444', '#092a2e']
    : kind === 'fog' ? ['#78948d', '#4b7974', '#295756'] : kind === 'rain' ? ['#375a60', '#244a52', '#112e37'] : ['#508b83', '#2c7371', '#0f3a43'];
  grad.addColorStop(0, top); grad.addColorStop(.42, middle); grad.addColorStop(1, bottom);
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
  const halo = ctx.createRadialGradient(w * .28, h * .24, 0, w * .28, h * .24, w * .54);
  halo.addColorStop(0, kind === 'night' ? 'rgba(147,188,195,.09)' : 'rgba(193,215,170,.22)'); halo.addColorStop(1, 'rgba(130,195,179,0)');
  ctx.fillStyle = halo; ctx.fillRect(0, 0, w, h);
  // Far horizon. The back wall is hazy, separating the fish from the water column.
  ctx.save(); ctx.globalAlpha = .5; ctx.fillStyle = kind === 'night' ? '#234b51' : '#70a59a';
  ctx.beginPath(); ctx.moveTo(0, h * .55);
  for (let x = 0; x <= w; x += 6) ctx.lineTo(x, h * .55 + Math.sin(x * .014 + .9) * 9 + Math.sin(x * .032) * 4);
  ctx.lineTo(w, h * .76); ctx.lineTo(0, h * .76); ctx.fill(); ctx.restore();
  const haze = ctx.createLinearGradient(0, h * .50, 0, h * .66);
  haze.addColorStop(0, 'rgba(165,216,191,0)'); haze.addColorStop(.52, 'rgba(165,216,191,.11)'); haze.addColorStop(1, 'rgba(165,216,191,0)');
  ctx.fillStyle = haze; ctx.fillRect(0, h * .49, w, h * .19);
  // A second, much closer ridge is in moss-a, not here, so the horizon can move with time.
  ctx.save(); ctx.globalAlpha = kind === 'night' ? .1 : .22; ctx.fillStyle = '#c9ebd3';
  for (let i = 0; i < 5; i++) {
    const x = w * (.20 + .15 * i) + Math.sin(t * .026 + i * 2.1) * w * .10, y = h * (.33 + (i % 3) * .12);
    ctx.beginPath(); ctx.ellipse(x, y, w * (.16 + i % 2 * .10), h * .010, -.24 + i * .16, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // Long, wandering shadows of the surface; low contrast on purpose.
  ctx.save(); ctx.globalCompositeOperation = 'soft-light'; ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(230,244,204,.28)' : 'rgba(10,40,42,.29)'; ctx.beginPath();
    const drift = Math.sin(t * .014 + i * 0.8) * h * .055;
    ctx.moveTo(w * (-.04 + .15 * i) + drift, h * .02); ctx.lineTo(w * (-.08 + .18 * i) + drift, h * .40);
    ctx.bezierCurveTo(w * (-.06 + .18 * i) + drift, h * .59, w * (.08 + .14 * i) + drift, h * .69, w * (.12 + .14 * i) + drift, h * .91);
    ctx.lineWidth = 6 + 3 * Math.sin(i + t * .014); ctx.stroke();
  }
  ctx.restore();
}

export const fishPainters: Record<FishKind, (ctx: CanvasRenderingContext2D, w: number, h: number, phase: number, design: FishDesign, stage: Stage) => void> = {
  moss(ctx, w, h, phase, d) {
    ctx.save(); ctx.translate(w / 2, h / 2 + Math.sin(phase) * 1.6); ctx.scale(d.size, d.size);
    const tail=Math.sin(phase - .6) * 4;
    ctx.fillStyle = d.fin; ctx.beginPath(); ctx.moveTo(-4, -4); ctx.quadraticCurveTo(-18, -12 + tail, -21, -3 + tail); ctx.lineTo(-14, 0); ctx.lineTo(-22, 8 + tail); ctx.quadraticCurveTo(-14, 10 + tail, -4, 5); ctx.fill();
    ctx.fillStyle = rgba(d.color,.8); ctx.beginPath(); ctx.moveTo(-6, -2); ctx.quadraticCurveTo(1, -18 + Math.sin(phase)*2, 12, -7); ctx.fill();
    ctx.fillStyle = d.belly; ctx.beginPath(); ctx.moveTo(-5, 1); ctx.quadraticCurveTo(5, 13, 14, 5); ctx.fill();
    const body = ctx.createLinearGradient(0, -10, 0, 9); body.addColorStop(0, '#486e61'); body.addColorStop(.48, d.color); body.addColorStop(1, '#c2cc89');
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(-8, .3); ctx.bezierCurveTo(-4, -12, 12, -11, 18, -1); ctx.bezierCurveTo(19, 5, 6, 11, -8, .3); ctx.fill();
    ctx.fillStyle = rgba('#163e42', .5); ctx.beginPath(); ctx.moveTo(-2, -6); ctx.quadraticCurveTo(-2, 0, -4, 4); ctx.lineTo(-1, 4); ctx.quadraticCurveTo(0, 0, -2, -6); ctx.fill();
    ctx.fillStyle = '#f0e7a0'; ctx.beginPath(); ctx.arc(13, -2, 2.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#122d2d'; ctx.beginPath(); ctx.arc(13.8, -2.4, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff5c2'; ctx.beginPath(); ctx.arc(14.4, -3.1, .6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
  ripple(ctx, w, h, phase, d) {
    ctx.save(); ctx.translate(w / 2, h / 2 + Math.sin(phase) * 1.3); ctx.scale(d.size, d.size);
    const tail = Math.sin(phase - .7) * 5;
    ctx.fillStyle = d.fin; ctx.globalAlpha = .9; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(-14, -12 + tail, -20 + tail * .3, -7 + tail); ctx.lineTo(-15, 1 + tail*.3); ctx.lineTo(-21 + tail * .3, 8 + tail); ctx.quadraticCurveTo(-12, 5 + tail, -6, 3); ctx.fill();
    ctx.globalAlpha = .65; ctx.beginPath(); ctx.moveTo(1, -4); ctx.quadraticCurveTo(4, -14, 9, -8); ctx.fill(); ctx.beginPath(); ctx.moveTo(1, 4); ctx.quadraticCurveTo(3, 9, 8, 5); ctx.fill();
    const body = ctx.createLinearGradient(0, -8, 0, 8); body.addColorStop(0, '#3c8491'); body.addColorStop(.5, d.color); body.addColorStop(1, '#dce4c4'); ctx.fillStyle = body; ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.moveTo(-10, 0); ctx.bezierCurveTo(-5, -7, 10, -8, 18, -3); ctx.quadraticCurveTo(20, 2, 15, 4); ctx.bezierCurveTo(5, 8, -4, 6, -10, 0); ctx.fill();
    ctx.strokeStyle = rgba('#18495b', .65); ctx.lineWidth = 1.15; ctx.beginPath(); ctx.moveTo(-2, .4); ctx.quadraticCurveTo(2, 1, 6, .1); ctx.stroke();
    ctx.fillStyle = '#fae8bb'; ctx.beginPath(); ctx.arc(13.5, -2, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#112d33'; ctx.beginPath(); ctx.arc(14, -2.3, 1.4, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff5dc'; ctx.beginPath(); ctx.arc(14.4, -2.8, .6, 0, Math.PI*2); ctx.fill(); ctx.restore();
  },
  cardinal(ctx, w, h, phase, d) {
    ctx.save(); ctx.translate(w / 2, h / 2 + Math.sin(phase) * 1.4); ctx.scale(d.size, d.size);
    const tail = Math.sin(phase - .55) * 4;
    ctx.fillStyle = d.fin; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(-17, -4, -23, -14 + tail); ctx.quadraticCurveTo(-16, -6 + tail, -13, 0); ctx.quadraticCurveTo(-17, 7 + tail, -20, 12 + tail); ctx.quadraticCurveTo(-10, 5, -8, 2); ctx.fill();
    ctx.fillStyle = rgba(d.fin, .93); ctx.beginPath(); ctx.moveTo(-3, -7); ctx.quadraticCurveTo(3, -17 + Math.sin(phase) * .9, 9, -6); ctx.bezierCurveTo(4, -3, 1, -4, -3, -7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 5); ctx.quadraticCurveTo(3, 13, 10, 5); ctx.quadraticCurveTo(4, 7, 0, 5); ctx.fill();
    const body = ctx.createLinearGradient(-5, -10, 6, 8); body.addColorStop(0, '#d48b43'); body.addColorStop(.42, d.color); body.addColorStop(1, d.belly);
    ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(-12, 1); ctx.bezierCurveTo(-6, -10, 10, -11, 19, -2); ctx.quadraticCurveTo(21, 3, 14, 5); ctx.bezierCurveTo(6, 11, -5, 7, -12, 1); ctx.fill();
    // Hand painted gill and scales only under the dorsal light, never a wireframe-looking grid.
    ctx.strokeStyle = rgba('#92643f', .48); ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(8, -5); ctx.quadraticCurveTo(4, 0, 8, 4.5); ctx.stroke();
    ctx.strokeStyle = rgba('#ffe7b4', .36); ctx.lineWidth = .85;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-5 + i * 3, -1, 3.8, .27, .89); ctx.stroke(); }
    ctx.strokeStyle = rgba(d.fin, .55); ctx.beginPath(); ctx.moveTo(-12, 0.8); ctx.quadraticCurveTo(0, -1.3, 14, 1); ctx.lineWidth = .8; ctx.stroke();
    ctx.fillStyle = '#fff0c7'; ctx.beginPath(); ctx.arc(13.5, -3, 3.1, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#142d2d'; ctx.beginPath(); ctx.arc(14.2, -3.3, 1.7, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff9de'; ctx.beginPath(); ctx.arc(14.7, -3.9, .65, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = rgba('#8d502d', .67); ctx.lineWidth = .9; ctx.beginPath(); ctx.moveTo(18, 2); ctx.quadraticCurveTo(20, 2.6, 20, 4); ctx.stroke(); ctx.restore();
  },
};

/** Paper-cut limestone. Origin is bottom center; the warp blends edges into the shore. */
export const stonePainter = (ctx: CanvasRenderingContext2D, w: number, h: number, _t: number): void => {
  const path = () => { ctx.beginPath(); ctx.moveTo(w * .02, h * .08); ctx.quadraticCurveTo(w * .14, h * .52, w * .28, h * .56); ctx.quadraticCurveTo(w * .37, h * .44, w * .45, h * .66); ctx.quadraticCurveTo(w * .53, h * .51, w * .63, h * .37); ctx.quadraticCurveTo(w * .74, h * .52, w * .82, h * .61); ctx.quadraticCurveTo(w * .94, h * .47, w * .99, h * .16); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); };
  ctx.save(); const body = ctx.createLinearGradient(0, h * .35, w * .45, h); body.addColorStop(0, '#567c73'); body.addColorStop(.30, '#335e5c'); body.addColorStop(1, '#133837'); ctx.fillStyle = body; path(); ctx.fill();
  ctx.clip(); ctx.fillStyle = rgba('#173e40', .27); ctx.beginPath(); ctx.moveTo(0, h*.68); ctx.quadraticCurveTo(w*.40, h*.46, w*.68, h*.78); ctx.lineTo(w*.76, h); ctx.lineTo(0,h); ctx.fill();
  ctx.fillStyle = rgba('#a1c4a0', .15); ctx.beginPath(); ctx.moveTo(w*.26,h*.55); ctx.lineTo(w*.38, h*.44); ctx.lineTo(w*.47,h*.64); ctx.lineTo(w*.37, h*.65); ctx.lineTo(w*.31,h*.61); ctx.fill();
  ctx.strokeStyle = rgba('#afceb0', .16); ctx.lineWidth = 1.2; for(let x=0;x<12;x++) { ctx.beginPath(); ctx.moveTo(w*(.09+x*.072),h*(.66+x%3*.047)); ctx.lineTo(w*(.10+x*.071),h*(.72+x%3*.045)); ctx.stroke(); }
  ctx.restore();
};
export const frondPainter = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number): void => {
  ctx.save(); ctx.translate(w/2,h); ctx.lineCap = 'round';
  for(let i=0;i<5;i++) { const sway=Math.sin(t*.34+i*.83)*w*.046; const l=i===2?h*.98:h*(.69-i%3*.107); const x=i===2?0:(i-2)*w*.14; ctx.strokeStyle=i%2 ? '#50957e' : '#377a69'; ctx.lineWidth=Math.max(1.3, w*.014); ctx.beginPath(); ctx.moveTo(x,h); ctx.quadraticCurveTo(x+sway*.53,-l*.58,x+sway,-l); ctx.stroke();
    for(let j=1;j<6;j++) {const y=-l*j/6; const pos=x+sway*(j/6)**1.6; const len=w*(.10+Math.sin(j/6*Math.PI)*.085)*(1-i%3*.08); ctx.strokeStyle=i%2?'#64a48b':'#478572'; ctx.lineWidth=Math.max(.8,w*.008); ctx.beginPath(); ctx.moveTo(pos,y); ctx.quadraticCurveTo(pos+len*.55,y-len*.34,pos+len,y-len*.56); ctx.stroke(); ctx.beginPath();ctx.moveTo(pos,y);ctx.quadraticCurveTo(pos-len*.52,y-len*.42,pos-len*.80,y-len*.69);ctx.stroke(); }
  } ctx.restore();
};
export const rippleMake = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, alpha: number): void => { ctx.save(); ctx.strokeStyle = `rgba(191,231,215,${alpha*.74})`; ctx.lineWidth=1.1; ctx.beginPath(); ctx.ellipse(x,y,radius*1.55,radius*.42,0,0,Math.PI*2);ctx.stroke();ctx.restore(); };
