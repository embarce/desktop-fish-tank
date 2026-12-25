/** Runtime art for local scenery schemes: a quiet water tint plus fixed-grid pixel props. */
import { SCENERY_THEMES, type SceneryAsset, type SceneryDesign, type SceneryLayer, type SceneryObject, type SceneryProp } from '../domain/scenery-design';
import { LOGICAL_H, LOGICAL_W } from './art';

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

const customAssetCache = new Map<string, HTMLCanvasElement[]>();
const pendingAssets = new Map<string, Promise<void>>();

function assetKey(designId: string, asset: SceneryAsset): string {
  let hash = 2166136261;
  for (const frame of asset.frames) for (let i = 0; i < frame.length; i += Math.max(1, Math.floor(frame.length / 64))) hash = Math.imul(hash ^ frame.charCodeAt(i), 16777619);
  return `${designId}:${asset.id}:${hash >>> 0}`;
}

function loadAssetFrame(src: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => { const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; canvas.getContext('2d')!.drawImage(image, 0, 0); resolve(canvas); }; image.onerror = () => reject(new Error('造景素材帧无法解码')); image.src = src;
  });
}

/** Decode custom scenery frames once per design/asset hash before the next paint pass. */
export async function registerSceneryAssets(design: SceneryDesign): Promise<void> {
  for (const asset of design.customAssets ?? []) {
    const key = assetKey(design.id, asset);
    if (customAssetCache.has(key)) continue;
    let pending = pendingAssets.get(key);
    if (!pending) {
      pending = Promise.all(asset.frames.slice(0, 3).map(loadAssetFrame)).then(frames => { customAssetCache.set(key, frames); }).finally(() => pendingAssets.delete(key));
      pendingAssets.set(key, pending);
    }
    try { await pending; } catch { /* a broken imported asset stays invisible and never stops the reef */ }
  }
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
  for (const item of design.props) {
    if (item.layer !== layer) continue;
    if (item.kind === 'custom') {
      const asset = design.customAssets?.find(entry => entry.id === item.assetId); if (!asset) continue;
      const frames = customAssetCache.get(assetKey(design.id, asset)); if (!frames?.length) continue;
      const frame = frames[Math.abs(Math.floor(time * 2.4 + item.x * .03)) % frames.length]!;
      const w = frame.width * item.scale, h = frame.height * item.scale;
      ctx.save(); ctx.translate(Math.round(item.x), Math.round(item.y)); ctx.scale(item.flip ? -1 : 1, 1); ctx.imageSmoothingEnabled = false; ctx.drawImage(frame, -Math.round(w / 2), -Math.round(h / 2), w, h); ctx.restore();
    } else paintProp(ctx, item, time, palette.accent);
  }
}

function paintShipwreck(ctx: CanvasRenderingContext2D, item: SceneryObject, time: number): void {
  ctx.save();
  ctx.translate(Math.round(item.x), Math.round(item.y));
  ctx.scale(item.flip ? -item.scale : item.scale, item.scale);
  const rock = Math.round(Math.sin(time * .7 + item.x * .01));
  // Hull and keel: a stepped, broken fishing skiff resting on its side.
  rect(ctx, -35, 2 + rock, 70, 4, '#321f1c'); rect(ctx, -42, -2 + rock, 84, 5, '#523428');
  rect(ctx, -34, -8 + rock, 68, 7, '#694434'); rect(ctx, -28, -12 + rock, 54, 5, '#80563e');
  rect(ctx, -18, -15 + rock, 36, 4, '#93684a'); rect(ctx, -38, 6 + rock, 8, 5, '#321f1c'); rect(ctx, 30, 5 + rock, 10, 6, '#321f1c');
  rect(ctx, -30, -4 + rock, 60, 1, '#ad7f66'); rect(ctx, -24, 0 + rock, 44, 1, '#3b231f');
  // Broken mast and patched sail.
  rect(ctx, 4, -44 + rock, 3, 34, '#3b231f'); rect(ctx, 6, -44 + rock, 1, 32, '#93684a');
  rect(ctx, 7, -38 + rock, 18, 2, '#604033'); rect(ctx, 12, -36 + rock, 18, 13, '#d8c9a7'); rect(ctx, 10, -23 + rock, 22, 2, '#75513a');
  rect(ctx, 17, -34 + rock, 13, 9, '#c8ae84'); rect(ctx, 14, -31 + rock, 4, 4, '#93684a'); rect(ctx, 17, -27 + rock, 3, 2, '#604033');
  // Port holes, sea growth and a torn gap in the hull.
  for (const px of [-23, -7, 12, 26]) { rect(ctx, px, -5 + rock, 5, 4, '#2a1a1b'); rect(ctx, px + 1, -4 + rock, 3, 2, '#6d8790'); }
  rect(ctx, -12, -9 + rock, 10, 3, '#3c5960'); rect(ctx, -4, -8 + rock, 4, 6, '#1d1518');
  rect(ctx, -29, -11 + rock, 4, 2, '#6fb457'); rect(ctx, 23, -10 + rock, 5, 2, '#468a4e'); rect(ctx, 31, -1 + rock, 4, 3, '#a8d77a');
  // A little tide-mark beneath the wreck.
  rect(ctx, -40, 11 + rock, 80, 1, '#0a2128');
  ctx.restore();
}

export function paintSceneryObjects(ctx: CanvasRenderingContext2D, design: SceneryDesign, time: number, layer: SceneryLayer): void {
  for (const item of design.objects) if (item.enabled && item.kind === 'shipwreck' && item.layer === layer) paintShipwreck(ctx, item, time);
}
