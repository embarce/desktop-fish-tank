import { drawBubble, drawFish, drawPellet, drawRipple, creatureDesign, type CreatureKind, type Stage, LOGICAL_W, LOGICAL_H } from '../theme/art';
import { clampResidentSelection, DEFAULT_FISH_ROSTER, residentRoster, residentSelectionKey, type ResidentSelection, type ResidentSpecies } from './model';

/** All positions are logical pixels on the 320×280 pixel grid. */
export const SWIM = { xMin: 14, xMax: 306, yMin: 61, yMax: 231 } as const;
export const PELLET_LAND_Y = 226;
/** Feeding model: appetite thresholds, foraging cap and slow sinking. */
const HUNGER_SEEK = .5;          // willing to chase fresh food above this appetite
const HUNGER_SCROUNGE = .08;     // old food on the reef tempts even nearly full fish
const HUNGER_REGEN = 1 / 34;     // appetite regained per second awake
const BITE_HUNGER = .5;          // appetite spent on one pellet
const REST_PATIENCE = 4.0;       // seconds a pellet lies on the reef before it is easy pickings
const MAX_FORAGERS = 3;          // only a few fish chase any one feeding at a time
const PELLET_FALL_ACCEL = 16;
const PELLET_FALL_MAX = 23;
const PELLET_START_VY = 9;

const HOMES: readonly (readonly [number, number])[] = [
  [104, 132], [138, 108], [116, 166],
  [178, 112], [210, 146],
  [84, 108], [244, 122],
  [204, 172],
  [158, 144],
];
/** Half extents of each fish's home territory that wandering waypoints are picked from. */
const ORBITS: readonly (readonly [number, number])[] = [
  [58, 40], [56, 38], [52, 36],
  [60, 42], [58, 40],
  [50, 36], [44, 34],
  [42, 32],
  [56, 40],
];
/** Where each fish rests near the reef after 23:00 (same order as HOMES). */
const SLEEP_SPOTS: readonly (readonly [number, number])[] = [
  [78, 194], [112, 188], [96, 204],
  [152, 196], [196, 184],
  [64, 182], [238, 194],
  [214, 204],
  [166, 190],
];
/** The guardian dragon roams a wide central territory and sleeps above the reef arch. */
const DRAGON_HOME: readonly [number, number] = [156, 126];
const DRAGON_ORBIT: readonly [number, number] = [74, 42];
const DRAGON_SLEEP: readonly [number, number] = [132, 190];

export interface Fish {
  id: number; kind: CreatureKind; x: number; y: number;
  /** Heading in radians; +x is right, +y is down. */
  angle: number; speed: number; size: number;
  /** Tail beat phase (cycles) and how strongly the tail is beating right now. */
  beat: number; intensity: number;
  stage: Stage; dir: 1 | -1; turnHold: number;
  hx: number; hy: number; rx: number; ry: number;
  sx: number; sy: number;
  startle: number; fleeX: number; fleeY: number;
  /** Current wandering waypoint, time budget and deterministic pick counter. */
  gx: number; gy: number; goalTime: number; goalN: number;
  burstRate: number; burstOffset: number;
  /** Appetite 0..1: rises slowly, drops sharply after eating. */
  hunger: number;
  /** Pellet id currently targeted (kept for hysteresis while foraging), 0 when grazing. */
  target: number;
}
export interface Pellet {
  id: number; x: number; y: number; rest: boolean;
  /** Seconds since spawning and since landing on the reef. */
  age: number; restAge: number;
  /** Sink speed and drift phase for the lazy sway while falling. */
  vy: number; phase: number; drift: number;
}
export interface Ripple { x: number; y: number; age: number; size: number; }
export interface Bubble { x: number; y: number; vy: number; wobble: number; size: number; age: number; life: number; }
/** Golden aura flecks trailing behind the guardian dragon. */
export interface Spark { x: number; y: number; age: number; life: number; drift: number; }

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

interface Slot { home: readonly [number, number]; orbit: readonly [number, number]; sleep: readonly [number, number]; }

/** Home, roaming territory and bedtime spot for each non-dragon resident of the current roster. */
function rosterSlots(roster: readonly ResidentSpecies[]): Slot[] {
  const kinds = roster.filter(kind => kind !== 'dragon');
  // The default nine-fish school keeps its hand-tuned reef lanes.
  if (kinds.length === DEFAULT_FISH_ROSTER.length && kinds.every((kind, i) => kind === DEFAULT_FISH_ROSTER[i])) {
    return HOMES.map((home, i) => ({ home, orbit: ORBITS[i]!, sleep: SLEEP_SPOTS[i]! }));
  }
  // A lone resident gets a wide central territory so the single-fish tank still feels alive.
  if (kinds.length === 1) return [{ home: [184, 166], orbit: [84, 42], sleep: [170, 196] }];
  const count = kinds.length;
  const lanes = Math.max(1, Math.ceil(count / 2));
  return Array.from({ length: count }, (_, i) => {
    const lane = i % lanes, row = Math.floor(i / lanes);
    const hx = clamp(86 + (lane / Math.max(1, lanes - 1)) * 148 + (row ? 12 : -10) + Math.sin(i * 1.7) * 6, 72, 248);
    const hy = clamp(112 + row * 34 + ((i * 7) % 3) * 8 + Math.sin(i * 2.3) * 8, 96, 176);
    const sx = clamp(76 + ((i * 53 + 17) % 164), 72, 246);
    const sy = 186 + ((i * 29) % 14);
    return { home: [Math.round(hx), Math.round(hy)] as const, orbit: [50, 34] as const, sleep: [Math.round(sx), Math.round(sy)] as const };
  });
}
const DRAGON_SLOT: Slot = { home: DRAGON_HOME, orbit: DRAGON_ORBIT, sleep: DRAGON_SLEEP };

export class Pond {
  fish: Fish[] = []; pellets: Pellet[] = []; ripples: Ripple[] = []; bubbles: Bubble[] = []; sparks: Spark[] = [];
  sway = 0; next = 1; taps = 0;
  private bubbleClock = 0;
  private sparkClock = 0;
  private selection: ResidentSelection = clampResidentSelection(undefined);

  constructor(selection: ResidentSelection = clampResidentSelection(undefined)) {
    this.selection = clampResidentSelection(selection);
    this.reset();
  }

  /** Current selection and the concrete resident roster (the guardian dragon appears only when selected). */
  residents(): { selection: ResidentSelection; roster: readonly ResidentSpecies[] } {
    const selection = clampResidentSelection(this.selection);
    return { selection, roster: residentRoster(selection) };
  }

  /** Swap the school when the user changes the fish selection without draining the water. */
  setResidents(selection: ResidentSelection): void {
    const next = clampResidentSelection(selection);
    if (residentSelectionKey(next) === residentSelectionKey(this.selection)) return;
    this.selection = next;
    this.fish = this.buildSchool();
    this.sparks = []; this.sparkClock = 0;
  }

  reset(): void {
    this.fish = this.buildSchool();
    this.pellets = []; this.ripples = []; this.bubbles = []; this.sparks = []; this.taps = 0; this.bubbleClock = 0; this.sparkClock = 0;
  }

  private buildSchool(): Fish[] {
    const roster = residentRoster(this.selection);
    const slots = rosterSlots(roster);
    let slot = 0;
    // The guardian dragon 阿曜 gets its wide central territory whenever the selection includes it.
    return roster.map((kind, index) => kind === 'dragon'
      ? this.makeCreature('dragon', index, DRAGON_SLOT)
      : this.makeCreature(kind, index, slots[slot++]!));
  }

  private makeCreature(kind: CreatureKind, index: number, slot: Slot): Fish {
    const design = creatureDesign(kind);
    const [hx, hy] = slot.home; const [rx, ry] = slot.orbit; const [sx, sy] = slot.sleep;
    const big = design.size > 1.2;
    const angle = kind === 'dragon' ? (index % 2 === 0 ? -.1 : Math.PI + .1) : index % 2 === 0 ? (index % 4 === 0 ? -.16 : .14) : Math.PI + (index % 4 === 3 ? .15 : -.13);
    const fish: Fish = {
      id: this.next++, kind, x: hx, y: hy, angle, speed: (18 + design.speed * 7) * (big ? .92 : .8), size: design.size,
      beat: index * .67, intensity: .5, stage: 'calm', dir: Math.cos(angle) >= 0 ? 1 : -1, turnHold: 0,
      hx, hy, rx, ry, sx, sy, startle: 0, fleeX: 0, fleeY: 0,
      gx: hx, gy: hy, goalTime: 0, goalN: index * 3 + 1,
      burstRate: .26 + (index % 5) * .017, burstOffset: (index * .381 + .13) % 1,
      hunger: .46 + ((index * 3 + 2) % 7) * .085, target: 0,
    };
    this.pickGoal(fish);
    return fish;
  }

  /** Pick a fresh far-away waypoint inside this fish's home territory (deterministic, no RNG).
   *  Several candidates are sampled and the farthest wins, so swims are long lazy arcs
   *  across the territory instead of tiny hops that would flip facing every couple of seconds. */
  private pickGoal(fish: Fish): void {
    let bestX = fish.gx, bestY = fish.gy, bestScore = -Infinity;
    const yLo = SWIM.yMin + 16, yHi = SWIM.yMax - 24;
    for (let attempt = 0; attempt < 3; attempt++) {
      fish.goalN++;
      const h1 = Math.sin(fish.id * 12.9898 + fish.goalN * 78.233 + 1.7) * 43758.5453;
      const h2 = Math.sin(fish.id * 39.346 + fish.goalN * 11.135 + 4.2) * 23421.631;
      const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
      const gx = clamp(fish.hx + (r1 * 2 - 1) * fish.rx, 36, 284);
      const gy = clamp(fish.hy + (r2 * 2 - 1) * fish.ry, yLo, yHi);
      const score = Math.hypot(gx - fish.x, gy - fish.y);
      if (score > bestScore) { bestScore = score; bestX = gx; bestY = gy; }
    }
    fish.gx = bestX; fish.gy = bestY;
    fish.goalTime = 6.0 + (((fish.id * 7 + fish.goalN * 3) % 4) * .7);
  }

  feed(count = 4): void {
    const room = Math.max(0, 14 - this.pellets.length);
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const id = this.next++;
      // A small pinch: each pellet sinks slowly with its own lazy sway and a slightly different pace,
      // so fish can pick them off mid-water before any reach the reef.
      const x = clamp(160 + (i - (count - 1) / 2) * 12 + ((id * 7) % 5) - 2, 48, 272);
      this.pellets.push({
        id, x, y: 61 + i * 2.5, rest: false, age: 0, restAge: 0,
        vy: PELLET_START_VY + (id % 3), phase: id * 1.37, drift: Math.sin(id * 2.1) * 4,
      });
    }
    if (n > 0) this.ripples.push({ x: 160, y: 62, age: 0, size: 12 });
  }

  /** Match hungry fish to food: only a handful of keen fish get a target, falling pellets are
   *  preferred, and each fish keeps its target while it is still the best bid (hysteresis). */
  private claimFood(asleep: boolean): Map<number, Pellet> {
    const claims = new Map<number, Pellet>();
    if (asleep || this.pellets.length === 0) {
      for (const fish of this.fish) fish.target = 0;
      return claims;
    }
    const bids: { fish: Fish; food: Pellet; score: number }[] = [];
    for (const fish of this.fish) {
      if (fish.startle > 0) continue;
      for (const food of this.pellets) {
        const scrounging = food.rest && food.restAge > REST_PATIENCE;
        const need = scrounging ? HUNGER_SCROUNGE : HUNGER_SEEK;
        if (fish.hunger <= need) continue;
        const d = Math.hypot(food.x - fish.x, food.y - fish.y);
        const notice = 118 + fish.hunger * 68 + (fish.size - 1) * 32 + (scrounging ? 46 : 0);
        if (d > notice) continue;
        // falling pellets draw first; a pellet that has waited on the reef becomes steadily easier
        const restPenalty = food.rest ? Math.max(0, 48 - Math.max(0, food.restAge - 1.2) * 10) : 0;
        const loyalty = fish.target === food.id ? -26 : 0;
        const score = d + restPenalty + loyalty - fish.hunger * 34 + (fish.kind === 'dragon' ? 22 : 0);
        bids.push({ fish, food, score });
      }
    }
    bids.sort((a, b) => a.score - b.score || a.fish.id - b.fish.id || a.food.id - b.food.id);
    const taken = new Set<number>();
    const limit = Math.min(MAX_FORAGERS, this.pellets.length);
    for (const bid of bids) {
      if (claims.size >= limit) break;
      if (claims.has(bid.fish.id) || taken.has(bid.food.id)) continue;
      claims.set(bid.fish.id, bid.food);
      taken.add(bid.food.id);
    }
    for (const fish of this.fish) fish.target = claims.get(fish.id)?.id ?? 0;
    return claims;
  }

  private swallow(fish: Fish, food: Pellet): void {
    this.pellets = this.pellets.filter(p => p !== food);
    this.ripples.push({ x: food.x, y: food.y, age: 0, size: 6 });
    this.addBubble(food.x + 2, food.y - 5);
    fish.hunger = Math.max(0, fish.hunger - BITE_HUNGER);
    fish.target = 0;
    fish.speed *= .55;
  }

  focusNearest(x: number, y: number): { name: string; latin: string; blurb: string } {
    let best = this.fish[0]!; let distance = Infinity;
    for (const fish of this.fish) { const d = Math.hypot(fish.x - x, fish.y - y); if (d < distance) { distance = d; best = fish; } }
    return creatureDesign(best.kind);
  }

  tap(x: number, y: number): void {
    this.ripples.push({ x, y, age: 0, size: 15 });
    this.taps++;
    for (let i = 0; i < 3; i++) this.addBubble(x + (i - 1) * 5, y + (i % 2) * 3);
    for (const fish of this.fish) {
      const reach = 56 + (fish.size - 1) * 16;
      const dx = fish.x - x, dy = fish.y - y; const d = Math.hypot(dx, dy);
      if (d < reach) {
        // startle away from the tap; back off with a little sideways arc
        const nx = d > .5 ? dx / d : Math.cos(fish.angle), ny = d > .5 ? dy / d : Math.sin(fish.angle);
        const side = fish.id % 2 === 0 ? 1 : -1; const arc = .35 * side;
        fish.fleeX = nx * Math.cos(arc) - ny * Math.sin(arc);
        fish.fleeY = nx * Math.sin(arc) + ny * Math.cos(arc);
        fish.startle = .65 + (fish.id % 3) * .12;
        fish.turnHold = 0;
      }
    }
  }

  private addBubble(x: number, y: number, size = Math.random() < .3 ? 2 : 1): void {
    if (this.bubbles.length > 36) return;
    this.bubbles.push({ x, y, vy: 13 + Math.random() * 10, wobble: Math.random() * TAU, size, age: 0, life: 1.6 + Math.random() * 1.2 });
  }

  step(dt: number, tempo: 'calm' | 'busy' | 'surge', asleep: boolean, reducedMotion: boolean): void {
    const safeDt = clamp(dt, 0, .09);
    this.sway += safeDt;
    const pace = reducedMotion ? .3 : tempo === 'surge' ? 1.55 : tempo === 'busy' ? 1.18 : 1;
    const sleeping = asleep && !reducedMotion;

    // Only a few hungry fish react to a feeding; falling pellets can be caught mid-water.
    const claims = this.claimFood(asleep);

    for (const fish of this.fish) {
      const design = creatureDesign(fish.kind);
      fish.stage = asleep ? 'asleep' : tempo;
      fish.startle = Math.max(0, fish.startle - safeDt);
      fish.turnHold = Math.max(0, fish.turnHold - safeDt);
      fish.hunger = Math.min(1, fish.hunger + safeDt * HUNGER_REGEN * (asleep ? .25 : 1));

      const wakeCruise = (18 + design.speed * 7) * pace;
      const cruise = wakeCruise * (sleeping ? .42 : 1);
      const food = claims.get(fish.id);
      const chasing = !!food && !asleep && fish.startle <= 0;

      /* ---- desired steering direction (dx, dy) ---- */
      let dx = 0, dy = 0;
      let turnRate = (2.1 + design.speed * .32) * (tempo === 'surge' ? 1.28 : tempo === 'busy' ? 1.12 : 1);
      let targetSpeed = cruise;
      let burstPulse = 0;
      let effortExtra = 0;

      if (fish.startle > 0) {
        // dart away along a slight arc; big calm creatures startle a bit less frantically
        const wob = Math.sin(this.sway * 8.5 + fish.id * 1.3) * .22;
        dx = fish.fleeX * Math.cos(wob) - fish.fleeY * Math.sin(wob);
        dy = fish.fleeX * Math.sin(wob) + fish.fleeY * Math.cos(wob);
        turnRate = 7.0; targetSpeed = wakeCruise * (fish.size > 1.2 ? 1.7 : 2.0); burstPulse = .95; effortExtra = 1;
      } else if (chasing && food) {
        const fx = food.x - fish.x, fy = food.y - fish.y; const fd = Math.hypot(fx, fy) || 1;
        dx = fx / fd; dy = fy / fd;
        turnRate = 5.0; burstPulse = .8; effortExtra = 1;
        targetSpeed = cruise * (fd < 24 ? .5 + .55 * (fd / 24) : 1.5);
      } else {
        // Patrol: swim sweeping arcs from one far-away waypoint to the next.
        // Steering toward a goal well ahead keeps paths long and turns infrequent,
        // unlike homing on a nearby point which would spin a tight circle.
        let tx: number, ty: number;
        if (sleeping) {
          tx = fish.sx + Math.sin(this.sway * .21 + fish.id * 1.9) * 13;
          ty = fish.sy + Math.sin(this.sway * .30 + fish.id * 2.7) * 5;
          turnRate = 1.1;
        } else {
          fish.goalTime -= safeDt;
          if (fish.goalTime <= 0 || Math.hypot(fish.gx - fish.x, fish.gy - fish.y) < 20) this.pickGoal(fish);
          tx = fish.gx; ty = fish.gy;
        }
        let vx0 = tx - fish.x, vy0 = ty - fish.y; let d = Math.hypot(vx0, vy0);
        if (d < .001) { vx0 = Math.cos(fish.angle); vy0 = Math.sin(fish.angle); d = 1; }
        const ux = vx0 / d, uy = vy0 / d;
        // lazy S-curve drift so straight runs never look ruler-straight
        const wobble = sleeping ? 0 : Math.sin(this.sway * .62 + fish.id * 1.7) * .20 + Math.sin(this.sway * 1.27 + fish.id * .6) * .10;
        dx = ux - uy * wobble; dy = uy + ux * wobble;

        // loose same-species schooling (never while resting); the dragon roams alone
        if (!sleeping) {
          let ax = 0, ay = 0, cx = 0, cy = 0, n = 0;
          for (const other of this.fish) {
            if (other === fish || other.kind !== fish.kind) continue;
            const od = Math.hypot(other.x - fish.x, other.y - fish.y);
            if (od < 72) { ax += Math.cos(other.angle); ay += Math.sin(other.angle); cx += other.x - fish.x; cy += other.y - fish.y; n++; }
          }
          if (n) { const w = .26 / n; dx += ax * w + (cx / 72) * .28; dy += ay * w + (cy / 72) * .28; }
        }

        // burst-and-coast envelope: a few strong tail beats, then a long quiet glide
        const cycle = (((this.sway * fish.burstRate + fish.burstOffset) % 1) + 1) % 1;
        burstPulse = cycle < .36 ? Math.pow(Math.sin(Math.PI * cycle / .36), 1.35) : 0;
        targetSpeed = cruise * (sleeping ? .58 + .28 * burstPulse : .62 + .92 * burstPulse);
      }

      /* ---- personal space: scales with sprite size so the dragon keeps a wider berth ---- */
      for (const other of this.fish) {
        if (other === fish) continue;
        const ox = fish.x - other.x, oy = fish.y - other.y; const od = Math.hypot(ox, oy);
        const reach = 15 * (fish.size + other.size);
        if (od > .01 && od < reach) { const push = ((reach - od) / reach) * 2.0; dx += ox / od * push; dy += oy / od * push; }
      }
      /* ---- soft walls: turn away early so the arc feels voluntary ---- */
      const wall = chasing ? .34 : 1;
      const leftWall = 52 + (fish.size - 1) * 16, rightWall = SWIM.xMax - 38 - (fish.size - 1) * 18;
      const topWall = SWIM.yMin + 30 + (fish.size - 1) * 6, bottomWall = SWIM.yMax - 16 - (fish.size - 1) * 6;
      if (fish.x < leftWall) dx += ((leftWall - fish.x) / 38) * 1.9 * wall;
      if (fish.x > rightWall) dx -= ((fish.x - rightWall) / 38) * 1.9 * wall;
      if (fish.y < topWall) dy += ((topWall - fish.y) / 30) * 1.9;
      if (fish.y > bottomWall) dy -= ((fish.y - bottomWall) / 16) * 1.7 * (chasing ? .3 : 1);

      /* ---- smooth turn toward the desired heading ---- */
      if (Math.abs(dx) + Math.abs(dy) < 1e-5) { dx = Math.cos(fish.angle); dy = Math.sin(fish.angle); }
      const want = Math.atan2(dy, dx);
      let delta = want - fish.angle;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      const maxTurn = turnRate * safeDt;
      fish.angle += clamp(delta * Math.min(1, safeDt * 5.2), -maxTurn, maxTurn);
      if (fish.angle > Math.PI) fish.angle -= TAU; else if (fish.angle < -Math.PI) fish.angle += TAU;
      const steerEffort = Math.min(1, Math.abs(delta) / .8);

      /* ---- speed eases in, coasts down gently ---- */
      const accel = targetSpeed > fish.speed ? 3.6 : 1.75;
      fish.speed += (targetSpeed - fish.speed) * Math.min(1, safeDt * accel);
      fish.speed = clamp(fish.speed, 2.5, Math.max(cruise * 1.5, targetSpeed * 1.22 + 3));

      fish.x += Math.cos(fish.angle) * fish.speed * safeDt;
      fish.y += Math.sin(fish.angle) * fish.speed * safeDt;

      // hard safety bounds: clamp position only; the soft walls already rotate the heading
      // smoothly, so never snap-flip the angle here (that would look like a teleport-turn).
      fish.x = clamp(fish.x, SWIM.xMin, SWIM.xMax);
      fish.y = clamp(fish.y, SWIM.yMin, SWIM.yMax);
      if (!Number.isFinite(fish.x + fish.y + fish.angle + fish.speed)) {
        fish.x = fish.hx; fish.y = fish.hy; fish.angle = fish.dir === 1 ? 0 : Math.PI; fish.speed = cruise; fish.startle = 0;
      }

      /* ---- facing hysteresis: wait until mostly horizontal before flipping ---- */
      const cx = Math.cos(fish.angle);
      const nextDir: 1 | -1 = cx > .2 ? 1 : cx < -.2 ? -1 : fish.dir;
      if (nextDir !== fish.dir) { fish.dir = nextDir; fish.turnHold = .13; }

      /* ---- tail beat: swing fast while bursting/turning, hold neutral on a glide ---- */
      let intensity = Math.max(burstPulse, effortExtra, steerEffort * .55);
      if (sleeping) intensity *= .5;
      if (fish.speed < cruise * .45) intensity = Math.max(intensity, .45);
      const cadence = reducedMotion ? 1.4 : (1.75 + burstPulse * 2.3 + steerEffort * .8 + effortExtra * 1.2) * (sleeping ? .48 : 1);
      if (intensity > .16) fish.beat = (fish.beat + safeDt * cadence) % 1;
      fish.intensity = intensity;

      /* ---- eating: snap at a claimed pellet, or opportunistically at anything drifting past a hungry mouth ---- */
      if (!asleep && fish.startle <= 0 && this.pellets.length) {
        const biteRadius = 8.5 + (fish.size - 1) * 4;
        let eaten: Pellet | null = null;
        if (food && this.pellets.includes(food) && Math.hypot(fish.x - food.x, fish.y - food.y) < biteRadius + 2.5) eaten = food;
        else if (!chasing && fish.hunger > .22) {
          for (const p of this.pellets) {
            if (Math.hypot(fish.x - p.x, fish.y - p.y) < biteRadius) { eaten = p; break; }
          }
        }
        if (eaten) this.swallow(fish, eaten);
      }
    }

    // Soft position relaxation: steering keeps fish apart early, this guarantees
    // two sprites never sit on the same spot when they cross or share a pellet.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.fish.length; i++) for (let j = i + 1; j < this.fish.length; j++) {
        const a = this.fish[i]!, b = this.fish[j]!;
        let ox = b.x - a.x, oy = b.y - a.y; let d = Math.hypot(ox, oy);
        const minD = 12.5 * (a.size + b.size);
        if (d >= minD) continue;
        if (d < .01) { ox = Math.cos(a.angle + 1.3); oy = Math.sin(a.angle + 1.3); d = 1; }
        const push = (minD - d) * .5;
        a.x -= ox / d * push; a.y -= oy / d * push;
        b.x += ox / d * push; b.y += oy / d * push;
      }
    }
    for (const fish of this.fish) {
      fish.x = clamp(fish.x, SWIM.xMin, SWIM.xMax); fish.y = clamp(fish.y, SWIM.yMin, SWIM.yMax);
    }

    if (this.pellets.length > 14) this.pellets.splice(0, this.pellets.length - 14);
    for (const p of this.pellets) {
      p.age += safeDt;
      if (p.rest) { p.restAge += safeDt; continue; }
      p.vy = Math.min(PELLET_FALL_MAX, p.vy + safeDt * PELLET_FALL_ACCEL);
      p.y += p.vy * safeDt;
      p.x = clamp(p.x + (Math.sin(p.age * 2.3 + p.phase) * 7 + p.drift) * safeDt, 20, 300);
      if (p.y >= PELLET_LAND_Y) {
        p.y = PELLET_LAND_Y; p.rest = true; p.restAge = 0; p.vy = 0;
        this.ripples.push({ x: p.x, y: p.y + 1, age: 0, size: 5 });
      }
    }
    for (const r of this.ripples) r.age += safeDt;
    this.ripples = this.ripples.filter(r => r.age < .85);

    // dragon aura: golden flecks drift up behind the guardian (never while reduced motion)
    this.sparkClock += safeDt;
    const dragon = this.fish.find(f => f.kind === 'dragon');
    const sparkEvery = sleeping || reducedMotion ? 1.1 : tempo === 'surge' ? .26 : .44;
    if (dragon && !reducedMotion && this.sparkClock >= sparkEvery) {
      this.sparkClock = 0;
      const back = 17 + Math.random() * 8;
      this.sparks.push({
        x: clamp(dragon.x - Math.cos(dragon.angle) * back + (Math.random() - .5) * 8, 6, LOGICAL_W - 6),
        y: clamp(dragon.y - Math.sin(dragon.angle) * back + (Math.random() - .5) * 6 - 2, 34, LOGICAL_H - 12),
        age: 0, life: .7 + Math.random() * .5, drift: (Math.random() - .5) * 10,
      });
      if (this.sparks.length > 16) this.sparks.splice(0, this.sparks.length - 16);
    }
    for (const s of this.sparks) { s.age += safeDt; s.y -= safeDt * 7; s.x += Math.sin(s.age * 9 + s.drift) * safeDt * 5; }
    this.sparks = this.sparks.filter(s => s.age < s.life);

    for (const b of this.bubbles) { b.age += safeDt; b.y -= b.vy * safeDt; b.x += Math.sin(b.age * 3 + b.wobble) * safeDt * 5; }
    this.bubbles = this.bubbles.filter(b => b.age < b.life && b.y > 30);

    // ambient bubbles: calmer when resting, livelier when the machine is busy
    this.bubbleClock += safeDt;
    const interval = sleeping || reducedMotion ? 2.6 : tempo === 'surge' ? .38 : tempo === 'busy' ? .7 : 1.35;
    if (this.bubbleClock >= interval) {
      this.bubbleClock = 0;
      const fish = this.fish[Math.floor(Math.random() * this.fish.length)]!;
      this.addBubble(fish.x + Math.cos(fish.angle) * 9, fish.y + Math.sin(fish.angle) * 6 - 2, Math.random() < .22 ? 2 : 1);
      if (tempo === 'surge' && Math.random() < .5) this.addBubble(140 + Math.random() * 50, 228, 1);
    }
  }

  /** Paint residents, pellets, ripples, bubbles and dragon sparks in logical pixel coordinates. */
  paint(ctx: CanvasRenderingContext2D): void {
    const ordered = [...this.fish].sort((a, b) => a.y - b.y);
    for (const fish of ordered) {
      const swing = Math.sin(fish.beat * TAU);
      // 0 up-stroke, 1 down-stroke, 2 neutral glide (also used while flipping facing)
      const frame = fish.turnHold > 0 || fish.intensity < .16 || Math.abs(swing) < .34 ? 2 : swing > 0 ? 0 : 1;
      drawFish(ctx, fish.kind, Math.round(fish.x), Math.round(fish.y), fish.dir === 1, frame);
    }
    for (const s of this.sparks) {
      const k = 1 - s.age / s.life;
      const x = Math.round(s.x), y = Math.round(s.y);
      ctx.fillStyle = `rgba(255,226,138,${Math.min(1, k * 1.4)})`;
      ctx.fillRect(x, y, k > .55 ? 2 : 1, k > .55 ? 2 : 1);
      if (k > .6) {
        ctx.fillStyle = `rgba(255,246,205,${(k - .6) * 1.4})`;
        ctx.fillRect(x - 1, y + (k > .8 ? 0 : 1), 1, 1);
        ctx.fillRect(x + 2, y + (k > .8 ? 1 : 0), 1, 1);
      }
    }
    for (const p of this.pellets) drawPellet(ctx, p.x, p.y);
    for (const r of this.ripples) {
      const k = r.age / .85; const radius = 3 + r.size * (1 - (1 - k) * (1 - k));
      drawRipple(ctx, r.x, r.y, radius, Math.max(0, (1 - k) * .7));
    }
    for (const b of this.bubbles) {
      const fade = Math.min(1, (b.life - b.age) * 2.2);
      drawBubble(ctx, b.x, b.y, b.size, .75 * fade);
    }
  }
}

/** Exposed for tests and layout checks. */
export const POND_LOGICAL_WIDTH = LOGICAL_W;
