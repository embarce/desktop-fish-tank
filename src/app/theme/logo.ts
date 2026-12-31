/**
 * Lantern Tide brand marks, authored on the same pixel grids and palette tokens
 * as the deep-sea UI (`src/styles/index.css`).
 *
 * - `emblemPix()` / `emblemSvg()`: 16×16 "tide lantern" tile — a glowing golden
 *   lantern over reef-cyan tide lines on an abyss-navy glass tile — used in the
 *   HUD brand plate, panel title bars and the favicon.
 * - `appIconPix()`: 32×32 porthole app icon — the same lantern seen through an
 *   ocean-blue porthole with pearl rivets, a coral sprig and tide waves;
 *   `scripts/gen-logo.mjs` exports it to every Tauri icon size
 *   (nearest-neighbour, no smooth scaling).
 *
 * Palette: abyss navy tile (`#081521` → `#102435`), ocean/reef rim (`#54B9D3`,
 * `#8CD9D1`), champagne-pearl lantern (`#E9C47A` → `#FFFBE8`), a coral flame
 * accent (`#F08A72`) and reef-cyan tide dashes.
 */
export interface LogoPix { w: number; h: number; data: Uint8ClampedArray; }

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
 * 16×16 emblem: the tide lantern.
 * A chamfered abyss tile with an ocean-blue glass rim; inside, a small
 * golden lantern (handle ring, cap, eight-pixel glass body with a coral
 * flame and base) floats above two rows of reef-cyan tide dashes.
 * ------------------------------------------------------------------ */
function buildEmblem(): LogoPix {
  const W = 16, H = 16;
  const { px, put } = putter(W, H);
  const C = {
    rimHi: '#8cd9d1', rim: '#4aa9c6', rimMid: '#2f86a3', rimLo: '#1f5f79',
    tileA: '#0b1d2e', tileB: '#081521', tileC: '#0e2336',
    halo1: '#0e2438', halo2: '#12314a',
    goldHi: '#fff3cf', gold: '#e9c47a', goldMid: '#c8964f', goldDeep: '#9a6a30', goldDark: '#6b4620',
    glow: '#fff8e6', flame: '#ffcf7a', coral: '#f08a72',
    wave: '#3b9db8', waveHi: '#8cd9d1', waveLo: '#246f89',
    bubble: '#8cd9d1', bubbleDim: '#54b9d3',
  };
  // 2px chamfer: corners cut for a soft rounded-square pixel tile.
  const cut = (x: number, y: number): boolean =>
    ((x === 0 || x === 15) && (y === 0 || y === 15))
    || ((x === 1 || x === 14) && (y === 0 || y === 15))
    || ((x === 0 || x === 15) && (y === 1 || y === 14));
  const isEdge = (x: number, y: number): boolean => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || cut(nx, ny)) return true;
    }
    return false;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (cut(x, y)) continue;
    if (isEdge(x, y)) {
      let col = C.rimMid;
      if (y === 0) col = x >= 5 && x <= 10 ? C.rimHi : C.rim;
      else if (y === 1 && x >= 2 && x <= 13) col = (x >= 4 && x <= 9) ? C.rimHi : C.rim;
      else if (x === 0 && y <= 4) col = y <= 2 ? C.rimHi : C.rim;
      else if (x === 1 && y >= 2 && y <= 4) col = C.rim;
      else if (y >= 13 || (x >= 13 && y >= 9)) col = C.rimLo;
      else if (x === 0 || x === 1) col = C.rimMid;
      else if (x === 15 || (x === 14 && y >= 8)) col = C.rimMid;
      else if (y === 0 || y === 1) col = C.rim;
      put(x, y, col);
      continue;
    }
    let col: string = C.tileB;
    if (y <= 3) col = C.tileC;
    else if (y <= 6) col = ((x + y) % 5 === 0) ? C.tileB : C.tileA;
    put(x, y, col);
  }
  // soft halo behind the lantern so it reads as a light source in deep water
  for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
    if (isEdge(x, y)) continue;
    const d = Math.hypot(x - 7.5, y - 7.2);
    if (d <= 3.4) put(x, y, C.halo2);
    else if (d <= 4.6) put(x, y, C.halo1);
  }
  // handle ring
  put(7, 2, C.goldMid); put(8, 2, C.goldHi);
  put(6, 3, C.goldMid); put(9, 3, C.goldMid);
  // cap
  put(5, 4, C.goldDeep); put(6, 4, C.gold); put(7, 4, C.goldHi); put(8, 4, C.goldHi); put(9, 4, C.gold); put(10, 4, C.goldDeep);
  // body: dark outer rim, gold frame, warm glass (8 wide, rows 5..10)
  for (const y of [5, 6, 7, 8, 9, 10]) {
    put(4, y, C.goldDark); put(11, y, C.goldDark);
    put(5, y, C.gold); put(10, y, C.gold);
    put(6, y, C.goldHi); put(9, y, C.goldHi);
  }
  put(5, 5, C.goldHi); put(10, 5, C.goldDeep);
  put(5, 10, C.goldMid); put(10, 10, C.goldMid);
  const glass = [
    ['#ffe9b0', '#ffe9b0'],
    ['#fff3cf', '#fff3cf'],
    ['#ffd98a', '#fffbe8'],
    ['#f0a565', '#ffd98a'],
    ['#fff3cf', '#fff3cf'],
    ['#ffe9b0', '#ffe9b0'],
  ] as const;
  for (let r = 0; r < glass.length; r++) { put(7, 5 + r, glass[r]![0]); put(8, 5 + r, glass[r]![1]); }
  // base
  put(5, 11, C.goldDeep); put(6, 11, C.gold); put(7, 11, C.goldHi); put(8, 11, C.goldHi); put(9, 11, C.gold); put(10, 11, C.goldDeep);
  // bubbles (right side with a single dim glint on the left)
  put(12, 3, C.bubble); put(13, 5, C.bubbleDim); put(3, 4, C.bubbleDim);
  // tide dashes
  for (const x of [2, 3, 7, 8, 12, 13]) put(x, 12, C.wave);
  for (const x of [2, 7, 12]) put(x, 12, C.waveHi);
  for (const x of [4, 5, 9, 10, 14]) put(x, 13, C.waveLo);
  for (const x of [4, 9]) put(x, 13, C.wave);
  for (const x of [3, 6, 11]) put(x, 14, C.waveLo);
  return { w: W, h: H, data: px };
}

/* ------------------------------------------------------------------ *
 * 32×32 app icon: the tide lantern through a porthole.
 * Rounded abyss tile with an ocean rim, a porthole ring lit from the top
 * left, pearl-gold rivets, deep water with diagonal light shafts, the
 * lantern at centre (handle ring, roof, framed glass with flame, base),
 * tide waves, a coral sprig and a few bubbles.
 * ------------------------------------------------------------------ */
function buildAppIcon(): LogoPix {
  const W = 32, H = 32;
  const { px, put: rawPut } = putter(W, H);
  const cx = 15.5, cy = 15.5;
  const dist = (x: number, y: number): number => Math.hypot(x - cx, y - cy);
  const R_OUT = 14.4, R_EDGE = 13.6, R_RING_IN = 11.5, R_WATER = 10.5;
  const C = {
    rimHi: '#8cd9d1', rim: '#54b9d3', rimMid: '#3b9db8', rimLo: '#1f5f79',
    ink: '#030b12',
    tile: '#081521', tile2: '#0c2032', tile3: '#102435',
    ringHi: '#b7ebe5', ring: '#7fd2e2', ringMid: '#54b9d3', ringLow: '#2f86a3', ringDeep: '#1d5670',
    waterHi: '#173a52', water: '#102b40', waterDeep: '#0a1c2c', shaft: '#1c4058',
    halo1: '#183a50', halo2: '#1f4157', halo3: '#284d61',
    goldHi: '#fff3cf', gold: '#e9c47a', goldMid: '#c8964f', goldDeep: '#9a6a30', goldDark: '#6b4620',
    glassEdge: '#f4cf85', glass: '#ffe9b0', glow: '#fff3cf', glowHi: '#fffbe8', flame: '#ffc56b', flameMid: '#ffd98a', coral: '#f08a72',
    wave: '#54b9d3', waveHi: '#8cd9d1', waveLo: '#2f86a3', waveDeep: '#1f6480',
  };
  const insetFor = (r: number): number => [6, 3, 2, 1][Math.min(r, 31 - r)] ?? 0;
  const inTile = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const ins = insetFor(y);
    return x >= ins && x < W - ins;
  };
  const tileEdge = (x: number, y: number): boolean =>
    !inTile(x - 1, y) || !inTile(x + 1, y) || !inTile(x, y - 1) || !inTile(x, y + 1);
  // tile: abyss glass with a rim lit from the top left
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inTile(x, y)) continue;
    if (tileEdge(x, y)) {
      let col: string = C.rimMid;
      if (y <= 1 && x >= 6 && x <= 25) col = (y === 0 || x <= 20) ? C.rim : C.rimMid;
      else if (y === 1 && x >= 3 && x <= 28) col = x <= 18 ? C.rim : C.rimMid;
      else if (x <= 2 && y <= 8) col = (y <= 3 || x <= 1) ? C.rim : C.rimMid;
      else if (x >= 29 && y >= 22) col = C.rimLo;
      else if (y >= 29) col = C.rimLo;
      else if (x >= 28 && y >= 12) col = C.rimMid;
      rawPut(x, y, col);
    } else {
      let col: string = C.tile;
      if (y <= 5) col = ((x + y) % 7 === 0) ? C.tile : C.tile2;
      else if ((x + y) % 9 === 0) col = C.tile2;
      rawPut(x, y, col);
    }
  }
  // inner bevel line for a glass-tile feel
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inTile(x, y) || tileEdge(x, y)) continue;
    const edge2 = !inTile(x - 2, y) || !inTile(x + 2, y) || !inTile(x, y - 2) || !inTile(x, y + 2);
    if (edge2 && x > 3 && x < 28 && y > 3 && y < 28 && dist(x, y) > R_OUT + 0.6) rawPut(x, y, C.tile3);
  }
  // porthole: dark outline, lit ring, inner ink, deep water
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inTile(x, y) || tileEdge(x, y)) continue;
    const dx = x - cx, dy = y - cy, d = dist(x, y);
    if (d > R_OUT) continue;
    if (d > R_EDGE) { rawPut(x, y, C.ink); continue; }
    if (d > R_RING_IN) {
      const t = (dx + dy) / (d || 1);
      rawPut(x, y, t < -0.62 ? C.ringHi : t < -0.05 ? C.ring : t < 0.42 ? C.ringMid : t < 0.82 ? C.ringLow : C.ringDeep);
      continue;
    }
    if (d > R_WATER) { rawPut(x, y, C.ink); continue; }
    const depth = (y - 4.5) / 21.5;
    rawPut(x, y, depth < 0.3 ? C.waterHi : depth < 0.7 ? C.water : C.waterDeep);
  }
  // diagonal light shafts through the water
  for (let y = 5; y <= 24; y++) for (let x = 5; x <= 26; x++) {
    if (dist(x, y) > R_WATER - 0.4) continue;
    const s = (x - 14) - (y - 5) * 0.95;
    if (Math.abs(s + 1) < 0.6 || Math.abs(s - 6.5) < 0.55) rawPut(x, y, C.shaft);
  }
  // pearl-gold rivets on the ring diagonals
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
    const rr = (R_EDGE + R_RING_IN) / 2, k = rr / Math.SQRT2;
    rawPut(cx + sx * k, cy + sy * k, C.gold);
  }
  // warm halo behind the lantern, clipped to the water disc
  const outer = (x: number, y: number, hex: string): void => { if (dist(x, y) <= R_WATER - 0.45) rawPut(x, y, hex); };
  for (let y = 4; y <= 27; y++) for (let x = 4; x <= 27; x++) {
    if (dist(x, y) > R_WATER - 0.45) continue;
    const hd = Math.hypot(x - 15.5, y - 14.0);
    if (hd <= 4.6) outer(x, y, C.halo3);
    else if (hd <= 6.2) outer(x, y, C.halo2);
    else if (hd <= 7.8) outer(x, y, C.halo1);
  }
  // lantern pixels and bubbles never leak over the ring
  const put = (x: number, y: number, hex: string): void => { if (dist(x, y) <= R_WATER - 0.45) rawPut(x, y, hex); };
  // handle ring
  put(15, 5, C.gold); put(16, 5, C.goldHi);
  put(14, 6, C.goldMid); put(17, 6, C.goldMid);
  put(15, 6, C.ink); put(16, 6, C.ink);
  // roof
  for (let x = 12; x <= 19; x++) put(x, 7, x === 12 || x === 19 ? C.goldDeep : (x === 14 || x === 15 ? C.goldHi : C.gold));
  for (let x = 10; x <= 21; x++) {
    const col = x === 10 || x === 21 ? C.goldDark : x === 11 || x === 20 ? C.goldDeep : (x <= 13 ? C.goldHi : x >= 18 ? C.goldMid : C.gold);
    put(x, 8, col);
  }
  // body: dark outer rim, gold frame, warm glass (rows 9..19, tapered at the ends)
  for (let y = 9; y <= 19; y++) {
    const taper = y === 9 || y === 19;
    const xL = taper ? 11 : 10, xR = taper ? 20 : 21;
    put(xL, y, C.goldDark); put(xR, y, C.goldDark);
    put(xL + 1, y, C.gold); put(xR - 1, y, C.gold);
    put(xL + 2, y, C.glassEdge); put(xR - 2, y, C.glassEdge);
    for (let x = xL + 3; x <= xR - 3; x++) put(x, y, C.glass);
    if (y <= 10) { put(xL + 1, y, C.goldHi); put(xL + 2, y, C.goldHi); }
    if (y >= 18) put(xR - 1, y, C.goldMid);
  }
  // glass core glow and top/bottom light bands
  for (let y = 11; y <= 17; y++) for (let x = 13; x <= 18; x++) put(x, y, C.glow);
  for (const y of [10, 18]) for (let x = 13; x <= 18; x++) put(x, y, x === 13 || x === 18 ? C.glass : C.glow);
  // lantern flame: coral heart, bright core, warm fringe
  const flame: readonly (readonly [number, number, string])[] = [
    [12, 15, C.flame], [12, 16, C.flameMid],
    [13, 14, C.flameMid], [13, 15, C.coral], [13, 16, C.flame], [13, 17, C.flameMid],
    [14, 14, C.flameMid], [14, 15, C.flame], [14, 16, C.glowHi], [14, 17, C.flame],
    [15, 13, C.flame], [15, 14, C.glowHi], [15, 15, C.glowHi], [15, 16, C.glowHi], [15, 17, C.flame], [15, 18, C.flameMid],
    [16, 13, C.flameMid], [16, 14, C.glowHi], [16, 15, C.glowHi], [16, 16, C.flameMid], [16, 17, C.flameMid],
  ];
  for (const [x, y, col] of flame) put(x, y, col);
  // base
  for (let x = 11; x <= 20; x++) put(x, 20, x === 11 || x === 20 ? C.goldDark : x === 12 || x === 19 ? C.gold : (x === 15 || x === 16 ? C.goldHi : C.goldMid));
  for (let x = 13; x <= 18; x++) put(x, 21, x === 13 || x === 18 ? C.goldDeep : C.goldMid);
  // tiny coral sprig by the reef line
  put(9, 20, '#ffb09c'); put(9, 21, C.coral); put(10, 21, C.coral); put(8, 21, '#c96a58'); put(10, 22, '#c96a58');
  // tide waves
  const waveA: readonly (readonly [number, number])[] = [
    [6, 23], [7, 23], [8, 23], [9, 23], [10, 24], [11, 24], [12, 23], [13, 23], [14, 23], [15, 23], [16, 24], [17, 24],
    [18, 23], [19, 23], [20, 23], [21, 23], [22, 24], [23, 24], [24, 23], [25, 23],
  ];
  for (const [x, y] of waveA) {
    const hi = (x + y) % 5 === 0 || x === 13 || x === 19;
    rawPut(x, y, y === 24 ? C.waveLo : (hi ? C.waveHi : C.wave));
  }
  const waveB: readonly (readonly [number, number])[] = [
    [8, 25], [9, 25], [10, 25], [12, 26], [13, 26], [14, 25], [17, 25], [18, 25], [19, 26], [20, 26], [21, 25], [22, 25],
  ];
  for (const [x, y] of waveB) rawPut(x, y, y === 26 ? C.waveDeep : C.waveLo);
  // lantern reflection glints under the base
  put(15, 22, C.goldDeep); put(16, 22, C.goldDeep); put(14, 24, C.goldDeep); put(17, 24, C.goldDeep);
  // bubbles
  for (const [x, y, col] of [[22, 9, C.waveHi], [23, 12, C.wave], [9, 12, C.waveLo]] as const) {
    if (dist(x, y) <= R_WATER - 0.8) rawPut(x, y, col);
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
