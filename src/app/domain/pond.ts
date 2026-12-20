import { fishPainters, fishes, type FishKind, type Stage } from '../theme/art';

/** Simulation never reads the clock inside physics, so it can be tested at any tempo. */
export interface Fish { id: number; kind: FishKind; x: number; y: number; vx: number; vy: number; size: number; phase: number; stage: Stage; rest: number; }
export interface Pellet { id: number; x: number; y: number; rest: boolean; }
export interface Ripple { x: number; y: number; age: number; size: number; }
export class Pond {
  fish: Fish[] = []; pellets: Pellet[] = []; ripples: Ripple[] = []; sway = 0; next = 1; taps = 0;
  constructor() { this.reset(); }
  reset(): void {
    this.fish = fishes.flatMap((_design, k) => Array.from({ length: 3 }, (_, i) => this.makeFish(k, i)));
    this.pellets = []; this.ripples = []; this.taps = 0;
  }
  /** Fish layout is mirrored across the bowl so the school gets out of the way of its reed lights. */
  private makeFish(kind: number, index: number): Fish {
    const design = fishes[kind]!; const i = kind * 3 + index;
    const homes = [[.59, .43], [.49, .55], [.32, .34], [.64, .52], [.53, .62], [.40, .41], [.49, .37], [.68, .36], [.42, .66]];
    const [x, y] = homes[i]!;
    return { id: this.next++, kind: design.glyph, x: x!, y: y!, vx: (design.speed * (index % 2 === 0 ? 1 : -1)) * 1.25, vy: .16, size: design.size, phase: i * 2.6, stage: 'calm', rest: 0 };
  }
  feed(count = 3): void {
    if (this.pellets.length >= 14) return;
    for (let i = 0; i < count && this.pellets.length < 14; i++) {
      const x = .53 + Math.floor(this.pellets.length / count) * .016 + (i - 1) * .01;
      const y = .49 + i * .012;
      this.pellets.push({ id: this.next++, x, y, rest: false }); this.ripples.push({ x, y: .28, age: 0, size: .21 });
    }
  }
  focusNearest(x: number, y: number): { name: string; latin: string; blurb: string } {
    let best = this.fish[0]!; let distance = Infinity;
    for (const fish of this.fish) { const d = Math.hypot(fish.x - x, fish.y + .042 - y); if (d < distance) { distance = d; best = fish; } }
    return fishes.find(d => d.glyph === best.kind)!;
  }
  tap(x: number, y: number): void {
    this.ripples.push({ x, y, age: 0, size: .22 }); this.taps++;
    for (const fish of this.fish) { const dx = fish.x - x, dy = fish.y - y; const d = Math.hypot(dx, dy); if (d < .12 && d > .002) { fish.vx += dx / d * .27; fish.vy += dy / d * .19; } }
  }
  step(dt: number, tempo: 'calm' | 'busy' | 'surge', asleep: boolean, reducedMotion: boolean): void {
    const safeDt = Math.min(dt, .09); this.sway += safeDt; const speed = reducedMotion ? .16 : tempo === 'surge' ? 1.72 : tempo === 'busy' ? 1.24 : asleep ? .45 : 1;
    for (const fish of this.fish) {
      const design = fishes.find(d => d.glyph === fish.kind)!; fish.stage = asleep ? 'asleep' : tempo;
      let steerX = 0, steerY = 0;
      // A tidal current: enough diversity to look alive, always contained within the warm glass.
      const time = this.sway * .31 + fish.id * 1.26;
      const homeX = .52 + Math.sin(time * .58) * .16 + Math.sin(time * 1.3 + fish.id) * .035;
      const homeY = .48 + Math.sin(time * .8 + fish.id * .27) * .135;
      // The front seat of the glass is near the rocks; the water column is gently asymmetric.
      steerX += (homeX - fish.x) * 2.9 - (.65 - design.depth) * .71;
      steerY += (homeY - fish.y) * 2.2;
      let target = this.pellets.find(p => p.rest && !this.fish.some(f => f.id < p.id && f.x === p.x && f.y === p.y));
      if (target && !asleep) {
        const dx = target.x - fish.x, dy = target.y + .044 - fish.y; const d = Math.hypot(dx, dy);
        if (d > .040) { steerX += dx / d * 2.3; steerY += dy / d * 2.3; }
        else { this.pellets = this.pellets.filter(p => p !== target); this.ripples.push({ x: fish.x, y: fish.y + .025, age: 0, size: .075 + Math.random() * .026 }); target = undefined; }
      }
      if (asleep) { steerX *= .45; steerY = (homeY + .032 - fish.y) * .57; }
      const maxSpeed = (asleep ? .25 : reducedMotion ? .42 : .66 + design.speed * .29) * (tempo === 'surge' && !asleep ? 1.25 : 1);
      const ax = steerX * speed * 1.09, ay = steerY * speed;
      fish.vx += ax * safeDt; fish.vy += ay * safeDt;
      fish.vx *= Math.pow(.85, safeDt); fish.vy *= Math.pow(.85, safeDt);
      const velocity = Math.hypot(fish.vx, fish.vy); if (velocity > maxSpeed) { fish.vx *= maxSpeed / velocity; fish.vy *= maxSpeed / velocity; }
      fish.x += fish.vx * safeDt; fish.y += fish.vy * safeDt;
      const rx = fish.x - .50, ry = fish.y - .52, rr = Math.hypot(rx * 1.03, ry);
      if (!Number.isFinite(rr)) { fish.x = .5; fish.y = .48; fish.vx = 0; fish.vy = 0; }
      else if (rr > .425) {
        // Reflect against the bowl's inner glass at a safe radius for every pose.
        const nx = rx * 1.03 / rr, ny = ry / rr;
        fish.x = .50 + nx * .425 / 1.03; fish.y = .52 + ny * .425;
        const dot = fish.vx * nx + fish.vy * ny;
        if (dot > 0) { fish.vx -= nx * dot * 1.80; fish.vy -= ny * dot * 1.80; }
      }
      fish.x = Math.max(.273, Math.min(.774, fish.x)); fish.y = Math.max(.31, Math.min(.733, fish.y));
      fish.phase += safeDt * (asleep ? 1.15 : 4 + velocity * 5.4);
    }
    // A cap keeps an unattended self-running tank calm; no pressure state adds fish or crashes the UI.
    if (this.pellets.length > 14) this.pellets.splice(0, this.pellets.length - 14);
    for (const p of this.pellets) { if (!p.rest) { p.y += safeDt * .30; if (p.y >= .569) { p.y = .569; p.rest = true; this.ripples.push({ x: p.x, y: p.y, age: 0, size: .055 }); } } }
    for (const r of this.ripples) r.age += safeDt;
    this.ripples = this.ripples.filter(r => r.age < 1.8);
  }
  paint(ctx: CanvasRenderingContext2D, w: number, h: number, sky: string): void {
    for (const fish of this.fish) {
      const design = fishes.find(d => d.glyph === fish.kind)!;
      ctx.save(); ctx.translate(fish.x * w, fish.y * h); const dir = fish.vx < -.025 ? -1 : fish.vx > .025 ? 1 : 1;
      ctx.rotate(Math.max(-.65, Math.min(.65, Math.atan2(fish.vy, Math.abs(fish.vx) + .27))) * dir);
      ctx.scale(dir, 1); ctx.globalAlpha = .60 + .32 * design.depth; const b = 29 * fish.size * (w / 646);
      fishPainters[fish.kind](ctx, b + 33, b + 25, fish.phase, design, fish.stage); ctx.restore();
    }
    void sky;
  }
}
