/**
 * High-density 48-colour aquascape for the 320×280 logical canvas.
 *
 * The composition borrows the *craft* of the reference aquarium (organic
 * boulders, continuous sand bed, layered sea fans / staghorn / tube corals,
 * brass diving helmet, depth silhouettes) while keeping the desktop-pet
 * transparent perimeter and every gameplay anchor in `domain/scenery.ts`:
 *   cave mouth (164, 226), kelp roots x 47–92, pink coral perch (247, 186),
 *   conch (94, 204), clam (210, 220), ruin pillar x 206 (rises only while 阿曜 coils).
 *
 * `check-art.mjs` caps reef-base at 48 opaque colours and 0.12–0.70 coverage;
 * every fill below comes from the palette exported here.
 */

export interface Pix { w: number; h: number; data: Uint8ClampedArray }

export const REEF = {
  // outlines (4)
  ink: '#232b33', inkWarm: '#3a3034', inkWater: '#2c4351', inkRock: '#4a3630',
  // water / distant depth (5)
  waterD: '#144b63', waterM: '#1d6380', waterL: '#267e9c', waterHi: '#3799b2', foam: '#6bc5d1',
  // sand (6)
  sandDD: '#9c7454', sandD: '#bd926b', sandM: '#d7ad82', sand: '#e8c79a', sandL: '#f3dcb1', sandHi: '#fff0cc',
  // warm rock (6)
  brownDD: '#6b4d45', brownD: '#876354', brown: '#a57d69', brownM: '#8f735f', brownL: '#c19b82', brownHi: '#dbb99b',
  // blue-grey stone (5, brownM aliases brownD)
  blueDD: '#3f5c72', blueD: '#55768d', blue: '#7194aa', blueL: '#93b4c4', blueHi: '#bcd3dc',
  // kelp / seagrass / sea fans (7)
  kelpDD: '#2f5a4a', kelpD: '#3f7355', kelp: '#579263', kelpL: '#7ab46f', kelpHi: '#a8d282', fanD: '#3b6a63', fanL: '#6fa89b',
  // pink / salmon corals (6)
  pinkDD: '#8a4557', pinkD: '#b45c6b', pink: '#d47a82', pinkL: '#ee9ea1', pinkHi: '#ffc2b8', salmon: '#d98b64',
  // purple corals (4)
  purpleDD: '#654566', purpleD: '#8d6391', purple: '#b78cba', purpleL: '#dfbcdb',
  // brass / helmet (5)
  brassDD: '#5c3d21', brassD: '#8c5f2d', brass: '#bd8842', brassL: '#e5b55d', brassHi: '#ffe08e',
} as const;

const W = 320, H = 280;
type RGB = readonly [number, number, number];
type Point = readonly [number, number];
const rgbCache = new Map<string, RGB>();

function rgb(hex: string): RGB {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  const n = Number.parseInt(hex.slice(1), 16);
  const value: RGB = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, value);
  return value;
}

export function makePix(w = W, h = H): Pix { return { w, h, data: new Uint8ClampedArray(w * h * 4) }; }
function put(p: Pix, x: number, y: number, color: string): void {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return;
  const c = rgb(color), i = (y * p.w + x) * 4, d = p.data;
  d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
}
function pxOpaque(p: Pix, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false;
  return p.data[(y * p.w + x) * 4 + 3] === 255;
}
function rect(p: Pix, x: number, y: number, w: number, h: number, color: string, mask?: Pix): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    if (!mask || (xx >= 0 && yy >= 0 && xx < mask.w && yy < mask.h && mask.data[(yy * mask.w + xx) * 4 + 3] === 255)) put(p, xx, yy, color);
  }
}
function ellipse(p: Pix, cx: number, cy: number, rx: number, ry: number, color: string, mask?: Pix): void {
  if (rx <= 0 || ry <= 0) return;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    const dy = (y + .5 - cy) / ry; if (Math.abs(dy) > 1) continue;
    const span = rx * Math.sqrt(1 - dy * dy);
    for (let x = Math.floor(cx - span); x <= Math.ceil(cx + span); x++) {
      const dx = (x + .5 - cx) / rx; if (dx * dx + dy * dy > 1) continue;
      if (mask) { if (pxOpaque(mask, x, y)) put(p, x, y, color); } else put(p, x, y, color);
    }
  }
}
function poly(p: Pix, pts: readonly Point[], color: string, mask?: Pix): void {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of pts) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const yc = y + .5, xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.ceil(xs[i]! - .5), x1 = Math.floor(xs[i + 1]! - .5);
      for (let x = x0; x <= x1; x++) { if (!mask || pxOpaque(mask, x, y)) put(p, x, y, color); }
    }
  }
}
function line(p: Pix, x0: number, y0: number, x1: number, y1: number, color: string, thick = 1, mask?: Pix): void {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  const lo = -Math.floor((thick - 1) / 2), hi = Math.ceil((thick - 1) / 2);
  for (let guard = 0; guard < 2000; guard++) {
    for (let oy = lo; oy <= hi; oy++) for (let ox = lo; ox <= hi; ox++) {
      if (ox * ox + oy * oy <= (thick * thick) / 2 + .5) {
        if (!mask || pxOpaque(mask, x0 + ox, y0 + oy)) put(p, x0 + ox, y0 + oy, color);
      }
    }
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
function outline(p: Pix, color: string): void {
  const marks: number[] = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (pxOpaque(p, x, y)) continue;
    if (pxOpaque(p, x - 1, y) || pxOpaque(p, x + 1, y) || pxOpaque(p, x, y - 1) || pxOpaque(p, x, y + 1)) marks.push(x, y);
  }
  for (let i = 0; i < marks.length; i += 2) put(p, marks[i]!, marks[i + 1]!, color);
}
function blit(dst: Pix, src: Pix, ox = 0, oy = 0): void {
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    const i = (y * src.w + x) * 4; if (src.data[i + 3] !== 255) continue;
    const tx = x + ox, ty = y + oy; if (tx < 0 || ty < 0 || tx >= dst.w || ty >= dst.h) continue;
    const t = (ty * dst.w + tx) * 4;
    dst.data[t] = src.data[i]!; dst.data[t + 1] = src.data[i + 1]!; dst.data[t + 2] = src.data[i + 2]!; dst.data[t + 3] = 255;
  }
}
function scatter(seed: number, n: number, loop: (i: number, x: number, y: number) => void, x0: number, x1: number, y0: number, y1: number): void {
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) >>> 0; const x = x0 + (s % (x1 - x0));
    s = (s * 1664525 + 1013904223) >>> 0; const y = y0 + (s % (y1 - y0));
    loop(i, x, y);
  }
}

/** Irregular, hand-hewn ellipse: gives rocks and shells a natural silhouette. */
function organicEllipse(p: Pix, cx: number, cy: number, rx: number, ry: number, color: string, seed: number, amp = .11): void {
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
    const dy = (y + .5 - cy) / ry; if (Math.abs(dy) > 1) continue;
    const taper = Math.sqrt(1 - dy * dy);
    const wobble = 1 + amp * (Math.sin(dy * 6.3 + seed) * .6 + Math.sin(dy * 13.1 - seed * 1.7) * .4);
    const span = rx * taper * wobble;
    rect(p, Math.round(cx - span), y, Math.round(span * 2) + 1, 1, color);
  }
}

interface RockPal { ink: string; dark: string; mid: string; light: string; hi: string; }

/** A rounded, stepped boulder with top-left light, right/bottom shadow, cracks and moss. */
function boulder(p: Pix, cx: number, cy: number, rx: number, ry: number, pal: RockPal, seed: number, cap?: string): void {
  const g = makePix();
  organicEllipse(g, cx, cy, rx, ry, pal.mid, seed, .16);
  rect(g, cx - rx - 2, cy - ry - 2, rx * 2 + 4, Math.round(ry * .48), pal.light, g);
  rect(g, cx - rx - 2, cy - ry - 2, Math.round(rx * 1.15), Math.round(ry * .24), pal.hi, g);
  rect(g, cx + Math.round(rx * .28), cy - ry - 2, rx + 3, ry * 2 + 4, pal.dark, g);
  rect(g, cx - rx - 2, cy + Math.round(ry * .42), rx * 2 + 4, ry + 3, pal.dark, g);
  rect(g, cx - rx - 2, cy + Math.round(ry * .8), rx * 2 + 4, ry + 3, pal.ink, g);
  if (cap) {
    rect(g, cx - rx - 2, cy - ry - 2, rx * 2 + 4, 3, cap, g);
    rect(g, cx - Math.round(rx * .7), cy - ry - 3, Math.round(rx * 1.3), 2, REEF.sandHi, g);
  }
  // stepped sedimentary ledges & cracks
  const step = Math.max(4, Math.round(ry * .28));
  for (let i = 1; i <= 2; i++) {
    const yy = cy - ry + step * i;
    const half = Math.round(rx * (1 - i * .16));
    rect(g, cx - half, yy, Math.round(half * 1.15), 1, pal.hi, g);
    rect(g, cx - half, yy + 1, half * 2, 1, pal.ink, g);
  }
  line(g, cx - rx * .55, cy - ry * .12, cx - rx * .1, cy - ry * .04, pal.dark, 1, g);
  line(g, cx - rx * .1, cy - ry * .04, cx + rx * .2, cy + ry * .16, pal.ink, 1, g);
  line(g, cx + rx * .12, cy - ry * .5, cx + rx * .3, cy - ry * .26, pal.dark, 1, g);
  // algae / coralline speckles on the lit shoulder
  scatter(seed * 31 + 7, 18, (i, x, y) => {
    if (!pxOpaque(g, x, y)) return;
    put(g, x, y, i % 5 === 0 ? REEF.pinkD : i % 5 === 1 ? REEF.pinkL : i % 5 === 2 ? REEF.kelpHi : i % 5 === 3 ? REEF.kelpD : REEF.kelp);
  }, Math.round(cx - rx * .75), Math.round(cx + rx * .35), Math.round(cy - ry), Math.round(cy - ry * .35));
  outline(g, pal.ink);
  blit(p, g);
}

/** Background cliffs and distant fan silhouettes: low contrast, cool and dithered at the rim. */
function drawBackdrop(p: Pix): void {
  const g = makePix();
  // Left stepped cliff, receding into the water
  poly(g, [[0, 132], [10, 130], [10, 144], [22, 144], [22, 158], [36, 158], [36, 174], [50, 174], [50, 196], [62, 196], [62, 224], [0, 232]], REEF.waterM);
  poly(g, [[0, 136], [10, 134], [10, 148], [22, 148], [22, 162], [36, 162], [36, 178], [50, 178], [50, 200], [62, 200], [62, 224], [0, 232]], REEF.waterD, g);
  rect(g, 0, 132, 10, 2, REEF.waterL, g); rect(g, 22, 158, 14, 2, REEF.waterL, g);
  rect(g, 50, 196, 12, 2, REEF.waterL, g);
  // Right stepped cliff, slightly taller
  poly(g, [[320, 108], [308, 108], [308, 126], [294, 126], [294, 144], [280, 144], [280, 164], [268, 164], [268, 184], [256, 184], [256, 212], [320, 232]], REEF.waterM);
  poly(g, [[320, 114], [308, 114], [308, 130], [294, 130], [294, 148], [280, 148], [280, 168], [268, 168], [268, 188], [256, 188], [256, 212], [320, 232]], REEF.waterD, g);
  rect(g, 308, 108, 12, 2, REEF.waterL, g); rect(g, 280, 164, 12, 2, REEF.waterL, g);
  // Facet shading & crevices so the cliff reads as rock, not flat UI bars
  scatter(51, 60, (i, x, y) => {
    if (!pxOpaque(g, x, y)) return;
    put(g, x, y, i % 3 === 0 ? REEF.waterM : i % 3 === 1 ? REEF.inkWater : REEF.waterD);
  }, 0, 64, 132, 228);
  scatter(57, 60, (i, x, y) => {
    if (!pxOpaque(g, x, y)) return;
    put(g, x, y, i % 3 === 0 ? REEF.waterM : i % 3 === 1 ? REEF.inkWater : REEF.waterD);
  }, 256, 320, 108, 228);
  // Dither away the outer 6 columns so the cliffs dissolve into the wallpaper
  for (let y = 0; y < H; y++) for (let x = 0; x < 7; x++) {
    if (pxOpaque(g, x, y) && ((x + y) & 1) === 0) g.data[(y * W + x) * 4 + 3] = 0;
    if (pxOpaque(g, W - 1 - x, y) && ((x + y) & 1) === 0) g.data[(y * W + W - 1 - x) * 4 + 3] = 0;
  }
  // Mid-distance ridge behind the central mound
  poly(g, [[86, 224], [104, 204], [124, 198], [146, 190], [188, 190], [214, 198], [236, 212], [248, 224]], REEF.waterD);
  rect(g, 122, 198, 26, 2, REEF.waterM, g); rect(g, 188, 191, 22, 2, REEF.waterM, g);
  // Distant sea fan & kelp silhouettes on the cliffs (near-monochrome)
  const silhouetteFan = (ox: number, oy: number, s: number, seed: number): void => {
    const branch = (x: number, y: number, a: number, len: number, d: number, k: number): void => {
      const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
      line(g, ox + x * s, oy + y * s, ox + nx * s, oy + ny * s, REEF.inkWater, d > 2 ? 2 : 1);
      if (d === 0) return;
      branch(nx, ny, a - .34, len * .72, d - 1, k + 1);
      branch(nx, ny, a + .34, len * .72, d - 1, k + 2);
    };
    branch(0, 0, -Math.PI / 2, 11, 3, seed);
  };
  silhouetteFan(18, 178, .95, 1);
  silhouetteFan(292, 160, 1.05, 3);
  silhouetteFan(274, 200, .7, 5);
  for (let i = 0; i < 5; i++) {
    const bx = 8 + i * 8;
    line(g, bx, 218, bx + Math.sin(i * 1.4) * 3, 186 - (i % 3) * 8, REEF.inkWater, 2);
  }
  blit(p, g);
}

/** Undulating continuous sand bed with stepped depth bands and a rocky underside. */
function drawSand(p: Pix): void {
  const top = (x: number): number => {
    const edge = Math.max(0, 1 - Math.abs(x - 160) / 154);
    return Math.round(236 - edge * 8 + Math.sin(x * .043 + .6) * 2.4 + Math.sin(x * .11) * 1.3);
  };
  const bottom = (x: number): number => {
    const edge = Math.max(0, 1 - Math.abs(x - 160) / 154);
    return Math.round(266 - (1 - edge) * 10 + Math.sin(x * .06 + 1.4) * 1.4);
  };
  for (let x = 8; x <= 312; x++) {
    const t = top(x), b = bottom(x);
    for (let y = t; y <= b; y++) {
      const k = (y - t) / Math.max(1, b - t);
      let color: string;
      if (k < .08) color = REEF.sandHi;
      else if (k < .28) color = REEF.sandL;
      else if (k < .58) color = REEF.sand;
      else if (k < .80) color = REEF.sandM;
      else if (k < .94) color = REEF.sandD;
      else color = REEF.sandDD;
      // ordered dither along band boundaries for a hand-crafted stepped feel
      if ((color === REEF.sandHi || color === REEF.sandL || color === REEF.sandM || color === REEF.sandD) && ((x + y) & 1) === 0 && k > .04 && k < .96) {
        if (color === REEF.sandHi) color = REEF.sandL;
        else if (color === REEF.sandL) color = REEF.sand;
        else if (color === REEF.sandM) color = REEF.sand;
        else color = REEF.sandM;
      }
      put(p, x, y, color);
    }
    // rocky underside lip gives the floating island real thickness
    rect(p, x, b + 1, 1, 3, REEF.blueD);
    rect(p, x, b + 4, 1, 2, REEF.inkWater);
  }
  // sand grains & coarse rubble
  scatter(19, 110, (i, x, y) => {
    const t = top(x), b = bottom(x);
    if (y < t + 2 || y > b - 2) return;
    put(p, x, y, i % 5 === 0 ? REEF.sandHi : i % 5 === 1 ? REEF.sandD : i % 5 === 2 ? REEF.sandDD : i % 5 === 3 ? REEF.brownHi : REEF.sandL);
  }, 12, 308, 226, 268);
}

/** Organic rock formations, including the cave mouth that matches CAVE_CLIP. */
function drawRocks(p: Pix): void {
  const bluePal: RockPal = { ink: REEF.inkWater, dark: REEF.blueD, mid: REEF.blue, light: REEF.blueL, hi: REEF.blueHi };
  const brownPal: RockPal = { ink: REEF.inkRock, dark: REEF.brownD, mid: REEF.brown, light: REEF.brownL, hi: REEF.brownHi };
  const taupePal: RockPal = { ink: REEF.inkRock, dark: REEF.brownDD, mid: REEF.brownM, light: REEF.brown, hi: REEF.brownL };

  // Left cluster: tall stacked blue-grey outcrop supporting the conch and kelp
  boulder(p, 82, 198, 27, 36, bluePal, 1.2, REEF.sandL);
  boulder(p, 56, 224, 25, 24, bluePal, 2.7, REEF.sand);
  boulder(p, 101, 222, 20, 22, taupePal, 3.9);
  boulder(p, 46, 242, 18, 13, bluePal, 4.4);
  // Mossy ledge on the left stack
  ellipse(p, 74, 165, 14, 3, REEF.kelpD);
  ellipse(p, 72, 164, 10, 2, REEF.kelpL);

  // Central brown arch: overlapping craggy ledges, no flat rectangular cap
  boulder(p, 162, 208, 56, 24, taupePal, 5.1, REEF.sand);
  boulder(p, 140, 196, 32, 16, brownPal, 6.3);
  boulder(p, 186, 198, 30, 17, taupePal, 6.9);
  boulder(p, 208, 214, 22, 18, brownPal, 7.2);
  boulder(p, 118, 218, 20, 15, taupePal, 7.8);
  // layered strata lines & crevices across the arch
  line(p, 118, 202, 148, 200, REEF.brownD, 1);
  line(p, 184, 199, 214, 203, REEF.brownD, 1);
  line(p, 124, 212, 144, 211, REEF.brownDD, 1);
  line(p, 194, 209, 222, 212, REEF.brownDD, 1);
  line(p, 148, 184, 174, 183, REEF.brownHi, 1);
  // Cave opening — exact geometry for CAVE_CLIP (164, 226, rx 10.8, ry 14.2)
  ellipse(p, 164, 226, 15.5, 17.5, REEF.brownD);
  ellipse(p, 164, 226, 14, 16, REEF.brownL);
  ellipse(p, 164, 226, 12.5, 15, REEF.brownHi);
  ellipse(p, 164, 226, 11.4, 14.8, REEF.brownD);
  ellipse(p, 164, 226, 10.8, 14.2, REEF.ink);
  ellipse(p, 164, 224, 8, 10, REEF.inkWarm);
  rect(p, 157, 238, 14, 3, REEF.sandM);
  rect(p, 159, 239, 10, 2, REEF.sandL);
  // moss & fern tufts on the arch shoulders
  scatter(33, 34, (i, x, y) => {
    if (!pxOpaque(p, x, y)) return;
    put(p, x, y, i % 5 === 0 ? REEF.pinkD : i % 5 === 1 ? REEF.kelpHi : i % 5 === 2 ? REEF.kelpD : REEF.kelp);
  }, 118, 208, 178, 196);

  // Right cluster: warm ledges beneath the pink staghorn and tube corals
  boulder(p, 238, 224, 27, 19, bluePal, 8.6, REEF.sand);
  boulder(p, 271, 234, 26, 16, taupePal, 9.4);
  boulder(p, 218, 240, 18, 12, brownPal, 10.1);

  // Foreground stones with top-lit caps
  const stones: readonly [number, number, number, number, RockPal, number][] = [
    [34, 252, 10, 5, bluePal, 11], [64, 257, 8, 4, taupePal, 12], [126, 257, 9, 4, bluePal, 13],
    [148, 263, 6, 3, bluePal, 14], [205, 257, 8, 4, taupePal, 15], [248, 261, 9, 4, bluePal, 16],
    [292, 250, 7, 4, taupePal, 17],
  ];
  for (const [x, y, rx, ry, pal, seed] of stones) boulder(p, x, y, rx, ry, pal, seed);
}

/** Gorgonian sea fan: curved radial ribs with dense, fine cross-twigging. */
function seaFan(p: Pix, ox: number, oy: number, s: number, hue: 'mint' | 'purple' | 'pink', seed: number): void {
  const g = makePix();
  const c = hue === 'mint'
    ? { dark: REEF.fanD, mid: REEF.fanL, hi: REEF.kelpHi }
    : hue === 'purple'
      ? { dark: REEF.purpleD, mid: REEF.purple, hi: REEF.purpleL }
      : { dark: REEF.pinkD, mid: REEF.pink, hi: REEF.pinkHi };
  const ribs = 7;
  for (let i = 0; i < ribs; i++) {
    const u = (i / (ribs - 1)) * 2 - 1;
    const a = -Math.PI / 2 + u * .74 + Math.sin(seed + i * 1.7) * .05;
    const len = (i === 0 || i === ribs - 1 ? 20 : 27 + (i % 3) * 3) * s;
    const x0 = ox + u * 2 * s, y0 = oy;
    let px = x0, py = y0;
    for (let seg = 1; seg <= 3; seg++) {
      const k = seg / 3;
      const aa = a + u * .16 * k;
      const nx = x0 + Math.cos(aa) * len * k, ny = y0 + Math.sin(aa) * len * k;
      line(g, px, py, nx, ny, c.dark, seg === 1 ? 2 : 1);
      px = nx; py = ny;
      for (const side of [-1, 1]) {
        const ta = aa + side * (.42 + (i % 3) * .05);
        const tlen = (7 + (seg % 2) * 3) * s * (1 - k * .3);
        const tx = px + Math.cos(ta) * tlen, ty = py + Math.sin(ta) * tlen;
        line(g, px, py, tx, ty, c.mid, 1);
        put(g, Math.round(tx), Math.round(ty), c.hi);
        if (seg === 3 && (i + side) % 2 === 0) {
          const ta2 = ta + side * .32;
          const tx2 = tx + Math.cos(ta2) * tlen * .55, ty2 = ty + Math.sin(ta2) * tlen * .55;
          line(g, tx, ty, tx2, ty2, c.mid, 1);
          put(g, Math.round(tx2), Math.round(ty2), c.hi);
        }
      }
    }
    put(g, Math.round(px), Math.round(py), c.hi);
  }
  blit(p, g);
}

/** Rounded, tapered staghorn coral; the pink crown reaches the perch at (247, 186). */
function staghorn(p: Pix, ox: number, oy: number, s: number, hue: 'pink' | 'salmon' | 'red'): void {
  const g = makePix();
  const c = hue === 'pink'
    ? { hi: REEF.pinkHi, l: REEF.pinkL, b: REEF.pink, d: REEF.pinkD, o: REEF.pinkDD }
    : hue === 'salmon'
      ? { hi: REEF.sandHi, l: REEF.salmon, b: REEF.salmon, d: REEF.brown, o: REEF.brownDD }
      : { hi: REEF.pinkHi, l: REEF.pink, b: REEF.pinkD, d: REEF.pinkDD, o: REEF.brownDD };
  // Tapered cylindrical branch with a shaded flank, lit rim and rounded bud.
  const branch = (x0: number, y0: number, x1: number, y1: number, r0: number, r1: number): void => {
    const steps = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) * s));
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const cx = ox + (x0 + (x1 - x0) * k) * s;
      const cy = oy + (y0 + (y1 - y0) * k) * s;
      const r = Math.max(1, Math.round((r0 + (r1 - r0) * k) * s));
      ellipse(g, cx, cy, r, r, c.d);
      ellipse(g, cx - .45, cy - .35, Math.max(.9, r - .7), Math.max(.9, r - .7), c.b);
      if (r >= 2) {
        rect(g, Math.round(cx - r), Math.round(cy - r * .6), 1, Math.max(1, r), c.l);
        put(g, Math.round(cx - r + 1), Math.round(cy - r), c.hi);
      }
    }
    const tx = ox + x1 * s, ty = oy + y1 * s, tr = Math.max(1, Math.round(r1 * s));
    ellipse(g, tx, ty, tr + .4, tr + .4, c.l);
    put(g, Math.round(tx - tr * .3), Math.round(ty - tr * .4), c.hi);
  };
  branch(0, 0, 0, -22, 3.4, 2.4);
  branch(0, -10, -11, -20, 2.4, 1.8); branch(-11, -20, -15, -36, 1.8, 1.2);
  branch(0, -14, 12, -24, 2.5, 1.8); branch(12, -24, 16, -42, 1.8, 1.2);
  branch(0, -22, -2, -40, 2.2, 1.2);
  branch(12, -24, 23, -30, 1.6, 1); branch(-11, -20, -22, -25, 1.6, 1);
  branch(-2, -30, -8, -36, 1.2, .9); branch(8, -30, 9, -38, 1.2, .9);
  outline(g, c.o);
  blit(p, g);
}

/** Organ-pipe tube coral: slightly bent stems, growth rings and slanted oval mouths. */
function tubeCoral(p: Pix, ox: number, oy: number, hue: 'purple' | 'gold', seed: number): void {
  const g = makePix();
  const c = hue === 'purple'
    ? { hi: REEF.purpleL, l: REEF.purple, b: REEF.purpleD, d: REEF.purpleDD, o: REEF.ink }
    : { hi: REEF.brassHi, l: REEF.brassL, b: REEF.salmon, d: REEF.brassD, o: REEF.inkWarm };
  const tubes: readonly [number, number, number, number][] = [
    [-11, 0, 18 + (seed % 5), -1], [-4, 2, 26 + (seed % 7), 1],
    [4, 1, 21 + (seed % 6), -1], [11, 0, 14 + (seed % 4), 1],
  ];
  for (const [dx, dy, h, lean] of tubes) {
    const x = ox + dx, base = oy + dy, top = base - h;
    for (let y = top; y < base; y++) {
      const k = (y - top) / h;
      const cx = Math.round(x + lean * (1 - k) * 2);
      rect(g, cx, y, 7, 1, c.b);
      rect(g, cx, y, 2, 1, c.l);
      rect(g, cx + 5, y, 2, 1, c.d);
      if (y % 7 === 0) rect(g, cx + 1, y, 5, 1, c.d);
    }
    const mx = Math.round(x + lean * 2) + 3;
    ellipse(g, mx, top, 4.2, 2.6, c.hi);
    ellipse(g, mx, top + .3, 3.0, 1.8, c.b);
    ellipse(g, mx, top + .4, 2.2, 1.2, c.d);
    put(g, mx - 1, top, c.o);
  }
  ellipse(g, ox, oy + 3, 15, 4, c.d);
  outline(g, c.o);
  blit(p, g);
}

/** Rounded brain coral with winding maze grooves and pale ridges. */
function brainCoral(p: Pix, cx: number, cy: number, rx: number, ry: number): void {
  const g = makePix();
  organicEllipse(g, cx, cy, rx, ry, REEF.brown, 2.3, .06);
  rect(g, cx - rx, cy - ry, rx * 2, Math.round(ry * .5), REEF.brownL, g);
  rect(g, cx - rx, cy - ry, Math.round(rx * 1.1), Math.round(ry * .26), REEF.sandM, g);
  rect(g, cx + Math.round(rx * .4), cy - ry, rx, ry * 2, REEF.brownD, g);
  const grooves: readonly (readonly number[])[] = [
    [-7, -3, -3, -4, 0, -2], [1, -5, 5, -4, 7, -1], [-6, 0, -2, -1, 2, 1],
    [3, 0, 7, 1, 6, 3], [-5, 3, -1, 2, 2, 4], [-2, -6, 1, -6, 3, -5],
  ];
  for (const path of grooves) {
    for (let i = 0; i + 3 < path.length; i += 2) {
      line(g, cx + path[i]!, cy + path[i + 1]!, cx + path[i + 2]!, cy + path[i + 3]!, REEF.brownDD, 1, g);
    }
  }
  line(g, cx - 6, cy - 4, cx - 3, cy - 5, REEF.brownHi, 1, g);
  line(g, cx + 2, cy - 3, cx + 5, cy - 2, REEF.brownHi, 1, g);
  outline(g, REEF.inkRock);
  blit(p, g);
}

/** Soft anemone with fine, curved tentacles and bright tips. */
function anemone(p: Pix, cx: number, cy: number, r: number, hue: 'green' | 'pink'): void {
  const dark = hue === 'green' ? REEF.kelpD : REEF.pinkD;
  const mid = hue === 'green' ? REEF.kelp : REEF.pink;
  const hi = hue === 'green' ? REEF.kelpHi : REEF.pinkHi;
  ellipse(p, cx, cy, r * .8, 3, dark);
  for (let i = -5; i <= 5; i++) {
    const a = -Math.PI / 2 + i * .18;
    const len = r * (.75 + ((i * 7 + 16) % 5) * .07);
    const bx = cx + i * 1.1, by = cy - 1;
    const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len;
    const mx = (bx + ex) / 2 + Math.sin(i * 1.9) * 1.6, my = (by + ey) / 2;
    line(p, bx, by, mx, my, dark, 1);
    line(p, mx, my, ex, ey, mid, 1);
    put(p, Math.round(ex), Math.round(ey), hi);
  }
}

/** Weathered brass diving helmet: the hand-crafted focal prop on the sand. */
function divingHelmet(p: Pix, cx: number, baseY: number): void {
  const g = makePix();
  const cy = baseY - 16;
  // corselet / collar
  poly(g, [[cx - 13, baseY], [cx - 13, baseY - 4], [cx - 9, baseY - 7], [cx + 9, baseY - 7], [cx + 13, baseY - 4], [cx + 13, baseY]], REEF.brassD);
  rect(g, cx - 11, baseY - 6, 22, 2, REEF.brassL);
  rect(g, cx - 13, baseY - 2, 26, 2, REEF.brassDD);
  for (const dx of [-10, -5, 0, 5, 10]) put(g, cx + dx, baseY - 4, REEF.brassHi);
  // dome
  organicEllipse(g, cx, cy, 11, 12, REEF.brass, 3.4, .04);
  rect(g, cx - 10, cy - 11, 12, 5, REEF.brassL, g);
  rect(g, cx - 7, cy - 11, 7, 3, REEF.brassHi, g);
  rect(g, cx + 4, cy - 11, 8, 22, REEF.brassD, g);
  rect(g, cx + 8, cy - 9, 4, 18, REEF.brassDD, g);
  // top valve & side bolts
  rect(g, cx - 2, cy - 14, 5, 3, REEF.brassD);
  rect(g, cx - 1, cy - 15, 3, 2, REEF.brassHi);
  // main porthole
  ellipse(g, cx, cy, 6, 6, REEF.brassHi);
  ellipse(g, cx, cy, 5, 5, REEF.brassDD);
  ellipse(g, cx, cy, 4, 4, REEF.waterD);
  ellipse(g, cx - 1, cy - 1, 2, 2, REEF.waterL);
  put(g, cx - 2, cy - 2, REEF.foam);
  line(g, cx - 3, cy, cx + 3, cy, REEF.brassDD, 1);
  line(g, cx, cy - 3, cx, cy + 3, REEF.brassDD, 1);
  // side portholes
  ellipse(g, cx - 9, cy + 1, 2, 2, REEF.brassHi);
  put(g, cx - 9, cy + 1, REEF.waterD);
  ellipse(g, cx + 9, cy + 1, 2, 2, REEF.brassL);
  put(g, cx + 9, cy + 1, REEF.waterD);
  // algae & barnacles growing on the helmet
  put(g, cx - 7, cy - 10, REEF.kelpD); put(g, cx - 6, cy - 11, REEF.kelpL);
  put(g, cx + 6, cy + 6, REEF.kelp); put(g, cx + 7, cy + 7, REEF.kelpD);
  put(g, cx - 8, cy + 7, REEF.pinkL); put(g, cx - 9, cy + 8, REEF.pinkD);
  outline(g, REEF.inkWarm);
  blit(p, g);
}

/** Starfish, small scallop shells and shell fragments scattered on the sand. */
function drawShells(p: Pix): void {
  // Starfish kept at (177, 255) — the familiar foreground landmark
  const cx = 177, cy = 255, outer = 8, inner = 3.4, pts: Point[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner, a = -Math.PI / 2 + i * Math.PI / 5;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * .92]);
  }
  const star = makePix();
  poly(star, pts, REEF.pink);
  line(star, cx - 1, cy - 4, cx - 1, cy - 6, REEF.pinkHi, 1);
  line(star, cx - 4, cy + 1, cx - 6, cy + 2, REEF.pinkHi, 1);
  rect(star, cx - 1, cy, 2, 2, REEF.pinkHi);
  put(star, cx + 3, cy + 1, REEF.pinkDD); put(star, cx - 1, cy + 4, REEF.pinkDD); put(star, cx + 1, cy - 3, REEF.pinkDD);
  outline(star, REEF.inkRock);
  blit(p, star);

  // Small scallop shells
  const scallop = (x: number, y: number, s: number): void => {
    const g = makePix();
    ellipse(g, x, y, 5 * s, 3 * s, REEF.sandHi);
    rect(g, x - 5 * s, y, 10 * s, 2 * s, REEF.sandM);
    for (let i = -2; i <= 2; i++) line(g, x, y + 2 * s, x + i * 2 * s, y - 2 * s, REEF.sandD, 1);
    outline(g, REEF.brownD);
    blit(p, g);
  };
  scallop(86, 258, 1); scallop(212, 262, .9); scallop(270, 256, .8);
  // shell fragments
  for (const [x, y] of [[118, 250], [146, 249], [198, 249], [237, 251], [64, 246], [294, 245]] as Point[]) {
    put(p, x, y, REEF.sandHi); put(p, x + 1, y, REEF.pinkHi); put(p, x, y + 1, REEF.sandD);
  }
}

/** Assemble the complete static aquascape in deterministic order. */
export function buildReefPix(): Pix {
  const p = makePix();
  drawBackdrop(p);
  drawSand(p);
  drawRocks(p);
  // Back flora: sea fans and distant soft corals
  seaFan(p, 58, 224, .95, 'mint', 1);
  seaFan(p, 202, 216, .88, 'purple', 2);
  seaFan(p, 286, 232, .72, 'mint', 4);
  // Mid flora: staghorn corals, brain coral, tube corals, anemones
  staghorn(p, 66, 238, .72, 'salmon');
  staghorn(p, 247, 234, 1.12, 'pink');
  staghorn(p, 226, 240, .66, 'red');
  brainCoral(p, 196, 246, 11, 7);
  tubeCoral(p, 268, 244, 'purple', 3);
  tubeCoral(p, 286, 246, 'gold', 1);
  anemone(p, 148, 244, 7, 'green');
  anemone(p, 218, 240, 6, 'pink');
  anemone(p, 38, 247, 6, 'green');
  // Focal brass diving helmet + shells
  divingHelmet(p, 112, 246);
  drawShells(p);
  return p;
}
