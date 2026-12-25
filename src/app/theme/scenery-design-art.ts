/** Runtime art for local scenery schemes: a quiet water tint plus fixed-grid pixel props. */
import { SCENERY_THEMES, type SceneryDesign, type SceneryLayer, type SceneryProp } from '../domain/scenery-design';
import { LOGICAL_H, LOGICAL_W } from './art';

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Tint opaque water/reef pixels without covering transparent desktop areas. */
export function paintSceneryTheme(ctx: CanvasRenderingContext2D, design: SceneryDesign): void {
  if (design.theme === 'reef') return;
  const theme = SCENERY_THEMES[design.theme];
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = theme.overlay;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  ctx.restore();
}

function paintProp(ctx: CanvasRenderingContext2D, item: SceneryProp, time: number, accent: string): void {
  ctx.save();
  ctx.translate(Math.round(item.x), Math.round(item.y));
  ctx.scale(item.flip ? -item.scale : item.scale, item.scale);
  if (item.kind === 'shell') {
    rect(ctx, -5, 0, 10, 2, '#7d5a27'); rect(ctx, -6, -2, 12, 2, '#ffe6ab');
    rect(ctx, -4, -4, 8, 2, '#f2ca84'); rect(ctx, -2, -6, 4, 2, '#fff5d8');
    rect(ctx, -1, -3, 1, 3, '#e0b168'); rect(ctx, -3, -2, 1, 2, '#f7efd9'); rect(ctx, 2, -2, 1, 2, '#f7efd9');
  } else if (item.kind === 'starfish') {
    const color = '#f07a86', light = '#ffb3b9';
    rect(ctx, -1, -7, 2, 14, color); rect(ctx, -7, -1, 14, 2, color);
    rect(ctx, -3, -4, 2, 2, color); rect(ctx, 2, -4, 2, 2, color); rect(ctx, -3, 3, 2, 2, color); rect(ctx, 2, 3, 2, 2, color);
    rect(ctx, -1, -5, 1, 5, light); rect(ctx, -4, -1, 3, 1, light);
  } else if (item.kind === 'pebble') {
    rect(ctx, -7, 0, 14, 3, '#523630'); rect(ctx, -5, -2, 10, 3, '#91634f');
    rect(ctx, 3, -2, 5, 2, '#ad7f66'); rect(ctx, -3, -3, 4, 1, '#c9a184');
  } else if (item.kind === 'grass') {
    for (let i = 0; i < 5; i++) {
      const h = 8 + ((i * 5 + Math.round(item.x)) % 8), lean = Math.round(Math.sin(time * 1.3 + i + item.x * .03) * (i % 2 ? 1 : -1));
      rect(ctx, -5 + i * 2 + lean, -h, 1, h, i % 2 ? '#6fb457' : '#a8d77a'); rect(ctx, -5 + i * 2 + lean, -2, 1, 2, '#468a4e');
    }
  } else if (item.kind === 'coral-chip') {
    rect(ctx, -1, -11, 3, 12, '#8c67b0'); rect(ctx, -6, -8, 5, 2, '#d6b4e6'); rect(ctx, 2, -7, 6, 2, '#d6b4e6');
    rect(ctx, -8, -11, 2, 4, '#f0a1ab'); rect(ctx, 7, -10, 2, 4, '#f0a1ab'); rect(ctx, -5, -8, 1, 2, '#efd9f6'); rect(ctx, 4, -7, 1, 2, '#efd9f6');
  } else {
    const glow = .72 + Math.sin(time * 1.8 + item.x * .05) * .18;
    rect(ctx, -1, -14, 2, 15, '#734c3f'); rect(ctx, -4, -17, 8, 6, '#7d5a27');
    ctx.globalAlpha = Math.max(.45, glow); rect(ctx, -2, -15, 4, 3, accent); ctx.globalAlpha = 1;
    rect(ctx, -1, -14, 2, 1, '#fff5d8'); rect(ctx, -5, 1, 10, 2, '#523630');
  }
  ctx.restore();
}

export function paintSceneryProps(ctx: CanvasRenderingContext2D, design: SceneryDesign, time: number, layer: SceneryLayer): void {
  const palette = SCENERY_THEMES[design.theme];
  for (const item of design.props) if (item.layer === layer) paintProp(ctx, item, time, palette.accent);
}
