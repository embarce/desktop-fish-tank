/**
 * Lantern Tide brand marks, authored on the same pixel grids as the aquarium.
 *
 * - `emblemPix()` / `emblemSvg()`: 16×16 "tide fish" tile used in the HUD, the
 *   settings title bar and the favicon.
 * - `appIconPix()`: 32×32 porthole app icon; `scripts/gen-logo.mjs` exports it
 *   to every Tauri icon size (nearest-neighbour, no smooth scaling).
 *
 * Palette stays inside the deep-sea HUD tokens: reef teal tile, sage porthole,
 * warm gold fish and mint tide lines.
 */
export interface LogoPix { w: number; h: number; data: Uint8ClampedArray; }

const C = {
  frame: '#3d7f88', tile: '#0f2c35', tile2: '#12333d', ink: '#081b21',
  ringHi: '#d6f3e2', ring: '#a4d2bc', ringMid: '#7fb9a8', ringLow: '#4f8b83',
  water: '#0f3540', waterHi: '#164653', waterDeep: '#0b2932',
  gold: '#f2ca84', hi: '#ffe6ab', mid: '#e8b76c', deep: '#c98f45', dark: '#96652d',
  eye: '#0a2128', glint: '#fff6dc', eyeLow: '#3b5a63',
  bubble: '#93e6cd', bubbleDim: '#5fc7b8',
  wave: '#43a7af', waveHi: '#8fe6d8',
} as const;

function putter(w: number, h: number): { px: Uint8ClampedArray; put: (x: number, y: number, hex: string) => void } {
  const px = new Uint8ClampedArray(w * h * 4);
  const put = (x: number, y: number, hex: string): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const n = Number.parseInt(hex.slice(1), 16), i = (y * w + x) * 4;
    px[i] = (n >> 16) & 255; px[i + 1] = (n >> 8) & 255; px[i + 2] = n & 255; px[i + 3] = 255;
  };
  return { px, put };
}

/* ------------------------------------------------------------------ *
 * 16×16 emblem: gold fish + forked tail + bubbles over mint tide dashes
 * on a chamfered deep-sea tile.
 * ------------------------------------------------------------------ */
function buildEmblem(): LogoPix {
  const W = 16, H = 16;
  const { px, put } = putter(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if ((x === 0 || x === 15) && (y === 0 || y === 15)) continue;
    if (x === 0 || x === 15 || y === 0 || y === 15) put(x, y, C.frame);
    else put(x, y, (x + y) % 6 === 0 ? C.tile2 : C.tile);
  }
  // forked tail (deep gold with a couple of lit pixels)
  for (const [x, y] of [[1, 6], [1, 7], [1, 9], [1, 10], [2, 6], [2, 7], [2, 8], [2, 9], [2, 10], [3, 7], [3, 8], [3, 9]] as const) put(x, y, C.deep);
  put(2, 7, C.mid); put(2, 9, C.mid); put(1, 6, C.gold); put(1, 10, C.gold);
  // dorsal fin
  for (const [x, y] of [[8, 4], [9, 4], [7, 5], [8, 5], [9, 5], [10, 5]] as const) put(x, y, C.deep);
  put(8, 3, C.gold); put(9, 3, C.deep); put(8, 4, C.gold); put(9, 4, C.mid);
  // body
  const body = [
    [6, 5], [7, 5], [8, 5], [9, 5], [10, 5], [11, 5],
    [5, 6], [6, 6], [7, 6], [8, 6], [9, 6], [10, 6], [11, 6], [12, 6],
    [4, 7], [5, 7], [6, 7], [7, 7], [8, 7], [9, 7], [12, 7], [13, 7],
    [4, 8], [5, 8], [6, 8], [7, 8], [8, 8], [9, 8], [12, 8], [13, 8],
    [4, 9], [5, 9], [6, 9], [7, 9], [8, 9], [9, 9], [10, 9], [11, 9], [12, 9], [13, 9],
    [5, 10], [6, 10], [7, 10], [8, 10], [9, 10], [10, 10], [11, 10], [12, 10],
    [6, 11], [7, 11], [8, 11], [9, 11], [10, 11],
  ] as const;
  for (const [x, y] of body) put(x, y, C.gold);
  for (const [x, y] of [[6, 5], [7, 5], [8, 5], [9, 5], [5, 6], [6, 6], [7, 6], [8, 6], [5, 7], [6, 7]] as const) put(x, y, C.hi);
  for (const [x, y] of [[11, 5], [12, 6], [13, 7]] as const) put(x, y, C.mid);
  for (const [x, y] of [[5, 10], [11, 10], [12, 10], [6, 11], [10, 11], [12, 9], [13, 9], [13, 8]] as const) put(x, y, C.deep);
  for (const [x, y] of [[7, 11], [8, 11], [9, 11]] as const) put(x, y, C.mid);
  // pectoral fin
  put(8, 8, C.mid); put(9, 8, C.mid); put(8, 9, C.deep); put(9, 9, C.deep);
  // eye with glint
  put(10, 7, C.eye); put(11, 7, C.eye); put(10, 8, C.eye); put(11, 8, C.eye);
  put(10, 7, C.glint); put(11, 8, C.eyeLow);
  // mouth
  put(13, 9, C.dark); put(12, 9, C.deep);
  // bubbles
  put(12, 4, C.bubble); put(13, 2, C.bubbleDim); put(11, 2, C.bubble);
  // tide dashes
  for (const x of [2, 3, 7, 8, 12, 13]) put(x, 12, C.wave);
  for (const x of [2, 7, 12]) put(x, 12, C.waveHi);
  for (const x of [4, 5, 9, 10, 14]) put(x, 13, C.wave);
  for (const x of [4, 9]) put(x, 13, C.waveHi);
  return { w: W, h: H, data: px };
}

/* ------------------------------------------------------------------ *
 * 32×32 app icon: the same fish through a sage porthole with gold
 * rivets, mint waves and bubbles, on a chamfered deep-sea tile.
 * ------------------------------------------------------------------ */
function buildAppIcon(): LogoPix {
  const W = 32, H = 32;
  const { px, put: rawPut } = putter(W, H);
  const cx = 15.5, cy = 15.5;
  const dist = (x: number, y: number): number => Math.hypot(x - cx, y - cy);
  const R_OUT = 14.3, R_EDGE = 13.5, R_RING_IN = 11.4, R_WATER = 10.4;

  const insetFor = (r: number): number => [5, 3, 2, 1][Math.min(r, 31 - r)] ?? 0;
  const inTile = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const ins = insetFor(y);
    return x >= ins && x < W - ins;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inTile(x, y)) continue;
    const edge = !inTile(x - 1, y) || !inTile(x + 1, y) || !inTile(x, y - 1) || !inTile(x, y + 1);
    if (edge) rawPut(x, y, C.frame);
    else rawPut(x, y, ((x + y) % 8 === 0 && (x + y) % 16 !== 0) ? C.tile2 : C.tile);
  }
  // porthole ring + water
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inTile(x, y)) continue;
    const edge = !inTile(x - 1, y) || !inTile(x + 1, y) || !inTile(x, y - 1) || !inTile(x, y + 1);
    if (edge) continue;
    const dx = x - cx, dy = y - cy, d = dist(x, y);
    if (d > R_OUT) continue;
    if (d > R_EDGE) { rawPut(x, y, C.ink); continue; }
    if (d > R_RING_IN) {
      const t = (dx + dy) / (d || 1);
      rawPut(x, y, t < -0.6 ? C.ringHi : t < 0.1 ? C.ring : t < 0.65 ? C.ringMid : C.ringLow);
      continue;
    }
    if (d > R_WATER) { rawPut(x, y, C.ink); continue; }
    const depth = (y - 5) / 21;
    rawPut(x, y, depth < 0.3 ? C.waterHi : depth < 0.72 ? C.water : C.waterDeep);
  }
  // gold rivets on the ring diagonals
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const rr = (R_EDGE + R_RING_IN) / 2, k = rr / Math.SQRT2;
    rawPut(cx + sx * k, cy + sy * k, C.gold);
  }
  // fish pixels never leak over the ring
  const put = (x: number, y: number, hex: string): void => { if (dist(x, y) <= R_WATER - 0.45) rawPut(x, y, hex); };

  // forked tail
  for (let x = 4; x <= 9; x++) for (let y = 10; y <= 20; y++) {
    const view: Record<number, boolean> = {
      9: y >= 13 && y <= 18,
      8: y >= 12 && y <= 19,
      7: y >= 11 && y <= 20 && !(y >= 15 && y <= 16),
      6: (y >= 11 && y <= 14) || (y >= 17 && y <= 20),
      5: (y >= 11 && y <= 13) || (y >= 18 && y <= 20),
    };
    if (!view[x]) continue;
    put(x, y, y <= 12 ? C.gold : y >= 18 ? C.dark : C.deep);
  }
  for (const [x, y] of [[9, 13], [8, 12], [7, 11], [6, 11], [9, 18], [8, 19], [7, 20], [6, 20]] as const) put(x, y, C.mid);
  for (const [x, y] of [[8, 13], [7, 12], [7, 19], [8, 18]] as const) put(x, y, C.gold);
  // dorsal fin
  for (const [x, y] of [[15, 8], [16, 8], [14, 9], [15, 9], [16, 9], [17, 9], [13, 10], [14, 10], [15, 10], [16, 10], [17, 10], [18, 10]] as const) put(x, y, C.deep);
  for (const [x, y] of [[15, 8], [16, 8], [14, 9], [15, 9]] as const) put(x, y, C.gold);
  put(15, 8, C.hi);
  // body
  const bcx = 16.6, bcy = 14.6, brx = 6.9, bry = 4.7;
  for (let y = 9; y <= 21; y++) for (let x = 9; x <= 26; x++) {
    const nx = (x - bcx) / brx, ny = (y - bcy) / bry;
    if (nx * nx + ny * ny > 1) continue;
    const light = (-nx * 0.55 - ny * 1.1);
    put(x, y, light > 0.44 ? C.hi : light > 0.02 ? C.gold : light > -0.5 ? C.mid : light > -0.82 ? C.deep : C.dark);
  }
  for (const [x, y] of [[12, 11], [13, 11], [14, 11], [19, 11], [20, 11], [11, 12], [12, 12]] as const) put(x, y, C.hi);
  // eye with glint
  for (const [x, y] of [[19, 13], [20, 13], [19, 14], [20, 14]] as const) put(x, y, C.eye);
  put(19, 13, C.glint); put(20, 14, C.eyeLow);
  // cheek + smile
  put(22, 14, C.deep); put(23, 15, C.mid); put(23, 16, C.deep); put(22, 16, C.deep);
  // pectoral fin
  for (const [x, y] of [[15, 16], [16, 16], [17, 17], [16, 17], [15, 17]] as const) put(x, y, C.deep);
  put(15, 16, C.mid); put(16, 16, C.mid);
  // diagonal tide dashes near the bottom of the water
  for (let y = 21; y <= 25; y++) for (let x = 5; x <= 26; x++) {
    if (dist(x, y) > R_WATER - 0.5) continue;
    const phase = (x + (y - 21) * 3) % 8;
    if (phase < 3) rawPut(x, y, phase === 1 ? C.waveHi : C.wave);
  }
  // bubbles
  for (const [x, y, col] of [[22, 8, C.bubble], [23, 10, C.bubbleDim], [21, 6, C.bubbleDim]] as const) {
    if (dist(x, y) <= R_WATER - 1.2) rawPut(x, y, col);
  }
  return { w: W, h: H, data: px };
}

let emblemCache: LogoPix | null = null;
let appIconCache: LogoPix | null = null;
export function emblemPix(): LogoPix { return emblemCache ?? (emblemCache = buildEmblem()); }
export function appIconPix(): LogoPix { return appIconCache ?? (appIconCache = buildAppIcon()); }

let emblemSvgCache: string | null = null;
/** Inline SVG of the 16×16 emblem at an integer CSS size (16 / 32 / 48 px). */
export function emblemSvg(size = 32): string {
  if (emblemSvgCache && size === 32) return emblemSvgCache;
  const pix = emblemPix();
  const runs = new Map<string, string>();
  for (let y = 0; y < pix.h; y++) {
    let x = 0;
    while (x < pix.w) {
      const i = (y * pix.w + x) * 4;
      if (pix.data[i + 3] === 0) { x++; continue; }
      const hex = '#' + [0, 1, 2].map(k => (pix.data[i + k] ?? 0).toString(16).padStart(2, '0')).join('');
      let end = x + 1;
      while (end < pix.w) {
        const j = (y * pix.w + end) * 4;
        if (pix.data[j + 3] === 0) break;
        const next = '#' + [0, 1, 2].map(k => (pix.data[j + k] ?? 0).toString(16).padStart(2, '0')).join('');
        if (next !== hex) break;
        end++;
      }
      runs.set(hex, (runs.get(hex) ?? '') + `M${x} ${y}h${end - x}v1h${x - end}z`);
      x = end;
    }
  }
  const paths = [...runs].map(([hex, d]) => `<path fill="${hex}" d="${d}"/>`).join('');
  const svg = `<svg class="brand-mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${paths}</svg>`;
  if (size === 32) emblemSvgCache = svg;
  return svg;
}

const CONCH_ICON: readonly string[] = [
  '................',
  '................',
  '...kkkkkkkkk....',
  '..kgggghhgggk...',
  '.kgghhppgggggk..',
  '.kghppggggggmk..',
  'kgghggggggggmk..',
  'kggggggggggmkk..',
  'kgggggkggddmmk..',
  '.kgggkkddkggmk..',
  '.kggggggggmmmk..',
  '..kggmmmmmmmk...',
  '...kdddddddk....',
  '....kkkkkkk.....',
  '................',
  '................',
];
const CONCH_COLORS: Record<string, string> = {
  k: '#5b3a22', d: '#a86b2f', m: '#d2923f', g: '#e9b457', h: '#f6d080', p: '#ffe7ad',
};
/** Original 16×16 pixel conch title icon, sharing the reef's golden palette. */
export function conchIconSvg(size = 24): string {
  const runs = new Map<string, string>();
  CONCH_ICON.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const key = row[x]!;
      if (!CONCH_COLORS[key]) { x++; continue; }
      let end = x + 1;
      while (end < row.length && row[end] === key) end++;
      runs.set(CONCH_COLORS[key], (runs.get(CONCH_COLORS[key]) ?? '') + `M${x} ${y}h${end - x}v1h${x - end}z`);
      x = end;
    }
  });
  const paths = [...runs].map(([hex, d]) => `<path fill="${hex}" d="${d}"/>`).join('');
  return `<svg class="conch-mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${paths}</svg>`;
}
