import { Application, Container, Graphics } from 'pixi.js';

const W = 320;
const H = 280;
const SCALE = 2;

export interface PixiAtmosphere {
  readonly canvas: HTMLCanvasElement;
  render(time: number, night: number, reducedMotion: boolean, waterEnabled: boolean): void;
  destroy(): void;
}

interface School { root: Container; x: number; y: number; speed: number; direction: 1 | -1; wave: number; }

function fishShape(color: number, size: number): Graphics {
  const fish = new Graphics();
  fish.poly([-8, 0, -4, -4, 2, -5, 8, -2, 10, 0, 7, 3, 1, 5, -5, 3]).fill({ color, alpha: .72 });
  fish.poly([-5, 0, -11, -4, -10, 4]).fill({ color, alpha: .64 });
  fish.poly([0, -4, 3, -7, 4, -3]).fill({ color, alpha: .55 });
  fish.circle(5, -1, 0.8).fill({ color: 0x9beaff, alpha: .6 });
  fish.scale.set(size);
  return fish;
}

function makeSchool(y: number, speed: number, direction: 1 | -1, size: number, count: number): School {
  const root = new Container();
  root.alpha = .62;
  root.scale.x = direction;
  for (let i = 0; i < count; i++) {
    const fish = fishShape(i % 3 === 0 ? 0x0d3c66 : 0x15537e, size * (i % 4 === 0 ? .82 : 1));
    fish.position.set((i % 4) * 15 + Math.floor(i / 4) * 8, Math.floor(i / 4) * 8 + (i % 2) * 2);
    root.addChild(fish);
  }
  return { root, x: -75 - (speed * 7), y, speed, direction, wave: y * .13 + speed * .31 };
}

export async function createPixiAtmosphere(): Promise<PixiAtmosphere> {
  const app = new Application();
  await app.init({ width: W, height: H, resolution: SCALE, preference: 'webgl', antialias: false, backgroundAlpha: 0, autoStart: false, sharedTicker: false });
  app.canvas.setAttribute('aria-hidden', 'true');
  app.canvas.className = 'pixi-atmosphere';

  const stage = new Container();
  const schoolLayer = new Container();
  const schools = [
    makeSchool(67, 8.4, 1, .53, 8),
    makeSchool(92, 11.3, 1, .38, 7),
    makeSchool(122, 6.1, -1, .31, 6),
  ];
  schools.forEach(s => schoolLayer.addChild(s.root));
  stage.addChild(schoolLayer);
  const rays = new Graphics();
  const current = new Graphics();
  const caustics = new Graphics();
  const bubbles = new Graphics();
  stage.addChild(rays, current, caustics, bubbles);

  return {
    canvas: app.canvas,
    render(time, night, reducedMotion, waterEnabled) {
      const phase = reducedMotion ? 0 : time;
      rays.clear();
      current.clear();
      caustics.clear();
      bubbles.clear();

      // A few off-axis sunbeams breathe at different rates, like light moving
      // through a surface above the tank. They stay translucent over wallpaper.
      for (let i = 0; waterEnabled && i < 3; i++) {
        const x = 38 + i * 111 + (reducedMotion ? 0 : Math.sin(phase * (.17 + i * .025) + i * 1.8) * 12);
        const drift = reducedMotion ? 0 : Math.sin(phase * .13 + i * 2.1) * 8;
        const reach = 92 + (i % 2) * 35;
        const pulse = .045 + (Math.sin(phase * (.38 + i * .04) + i) + 1) * .025;
        rays.poly([x - 5, 13, x + 7, 13, x + 22 + drift, reach, x - 21 + drift, reach]).fill({ color: 0xc4f5ff, alpha: pulse * (1 - night * .56) });
      }

      // Flow ribbons travel diagonally at different depths. Paired highlights
      // create a soft refracted edge while leaving gaps where the desktop reads.
      if (waterEnabled) {
        for (let i = 0; i < 9; i++) {
          const y = 43 + i * 22 + Math.sin(phase * .24 + i * 1.3) * (reducedMotion ? 0 : 3);
          const speed = 5.5 + (i % 3) * 2.1;
          const drift = reducedMotion ? 0 : (phase * speed + i * 51) % (W + 92);
          const x = drift - 46;
          const len = 27 + (i * 17) % 31;
          const bend = 2 + (i % 3) * 1.5;
          const alpha = (.045 + (Math.sin(phase * .32 + i * 1.7) + 1) * .018) * (1 - night * .5);
          current.moveTo(x, y).lineTo(x + len * .42, y - bend).lineTo(x + len, y - bend * .65).stroke({ color: i % 3 ? 0x86def2 : 0xc9f5fa, alpha, width: 1.2 });
          current.moveTo(x + len * .2, y + 2).lineTo(x + len * .72, y + 1).stroke({ color: 0x4eb9db, alpha: alpha * .72, width: 1 });
        }
        // A broken, gently travelling surface shimmer anchors the current.
        for (let i = 0; i < 13; i++) {
          const x = (i * 53 + (reducedMotion ? 0 : phase * 4.5)) % W;
          const y = 8 + (i % 3) + Math.sin(phase * .5 + i) * (reducedMotion ? 0 : 1.2);
          const len = 5 + (i % 4) * 2;
          const shimmer = .1 + (Math.sin(phase * .8 + i * 1.2) + 1) * .07;
          current.moveTo(x, y).lineTo(x + len, y - 1).stroke({ color: 0xe2fbff, alpha: shimmer, width: 1.2 });
        }
      }

      // Background fish move as three schools at different depths and speeds.
      for (const school of schools) {
        const travel = reducedMotion ? 0 : phase * school.speed;
        const wrapped = ((school.x + travel) % (W + 180) + W + 180) % (W + 180);
        school.root.x = reducedMotion
          ? school.direction === 1 ? 70 + school.y * .6 : 260 - school.y * .3
          : school.direction === 1 ? wrapped - 65 : W + 65 - wrapped;
        school.root.y = school.y + (reducedMotion ? 0 : Math.sin(phase * .55 + school.wave) * 3.2);
        school.root.alpha = .48 + (Math.sin(phase * .4 + school.wave) + 1) * .08;
      }

      // Caustics are small broken lattice fragments, travelling in a slow
      // cross-current. Their irregular bends avoid the old evenly spaced bars.
      for (let i = 0; waterEnabled && i < 7; i++) {
        const drift = reducedMotion ? 0 : phase * (2.2 + (i % 3) * .55);
        const x = ((i * 59 + drift) % (W + 46)) - 23;
        const y = 79 + (i % 4) * 38 + Math.sin(phase * .29 + i * 1.1) * (reducedMotion ? 0 : 3);
        const sway = Math.sin(phase * .22 + i * 2) * (reducedMotion ? 0 : 3);
        const alpha = (.08 + (Math.sin(phase * .55 + i * 1.4) + 1) * .032) * (1 - night * .48);
        caustics.moveTo(x - 8, y).lineTo(x - 4 + sway, y - 2).lineTo(x + 1, y - 1).lineTo(x + 5 + sway, y - 3).stroke({ color: 0xc6f2f0, alpha, width: 1.15 });
        caustics.moveTo(x - 2, y + 2).lineTo(x + 2 + sway, y + 3).stroke({ color: 0x78d7e0, alpha: alpha * .7, width: 1 });
      }

      // Loose bubble trails rise from several points and drift with the current.
      for (let i = 0; waterEnabled && i < 13; i++) {
        const rise = reducedMotion ? (i * 23) % 190 : (phase * (4.2 + i % 3) + i * 29) % 205;
        const origin = 27 + ((i * 71) % 266);
        const wobble = reducedMotion ? 0 : Math.sin(phase * .48 + i * 1.7) * (2 + i % 3);
        const x = origin + wobble - rise * .035;
        const y = 248 - rise;
        const radius = i % 4 === 0 ? 1.7 : i % 3 === 0 ? 1.3 : .9;
        bubbles.circle(x, y, radius).stroke({ color: 0xd8f7ff, alpha: .34 + (i % 3) * .04, width: 1 });
        if (radius > 1.2) bubbles.circle(x - .4, y - .45, .4).fill({ color: 0xffffff, alpha: .45 });
      }
      app.renderer.render(stage);
    },
    destroy() {
      app.destroy({ removeView: true }, { children: true, texture: true });
    },
  };
}
