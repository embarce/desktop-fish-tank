/** Browser-only sprite compilation for evolved built-in forms and user PNG frames. */
import { creaturePix, hasRuntimeSprite, registerRuntimeSprite, type Pix } from './art';
import type { CompiledResidentVisual, FormArt, FormDefinition, FormStyle } from '../domain/species';

const STYLE_TINT: Record<FormStyle, [number, number, number] | null> = {
  base: null,
  bright: [18, 20, 12],
  crown: [34, 18, 6],
  armor: [10, 8, 2],
  spirit: [14, 8, 28],
  coral: [26, 4, 18],
  abyss: [4, 6, 30],
  gold: [38, 24, 2],
  jade: [2, 24, 18],
  ember: [38, 6, -10],
};

function clampByte(value: number): number { return Math.max(0, Math.min(255, Math.round(value))); }

/** Apply a small deterministic palette shift without smoothing or alpha changes. */
function restylePix(source: Pix, style: FormStyle, scale: number): Pix {
  const tint = STYLE_TINT[style];
  const data = new Uint8ClampedArray(source.data);
  if (tint) {
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      data[i] = clampByte(data[i]! + tint[0]);
      data[i + 1] = clampByte(data[i + 1]! + tint[1]);
      data[i + 2] = clampByte(data[i + 2]! + tint[2]);
    }
  }
  const decorated: Pix = { w: source.w, h: source.h, data };
  if (style === 'crown' || style === 'spirit' || style === 'coral') {
    // A three-pixel crest sits inside the neutral top edge of every frame.
    const marks: readonly (readonly [number, number])[] = [[.42, .12], [.5, .06], [.58, .12]];
    for (const [rx, ry] of marks) put( decorated, Math.round(decorated.w * rx), Math.round(decorated.h * ry), style === 'coral' ? 'coral' : style === 'spirit' ? 'violet' : 'gold');
  }
  if (style === 'armor' || style === 'abyss' || style === 'jade') {
    for (let i = 0; i < 4; i++) put(decorated, Math.round(decorated.w * (.28 + i * .13)), Math.round(decorated.h * .68), style === 'jade' ? 'mint' : 'slate');
  }
  if (style === 'gold' || style === 'ember' || style === 'bright') {
    for (let i = 0; i < 3; i++) put(decorated, Math.round(decorated.w * (.32 + i * .16)), Math.round(decorated.h * .76), style === 'ember' ? 'coral' : 'gold');
  }
  if (Math.abs(scale - 1) < .001) return decorated;
  const w = Math.max(1, Math.round(decorated.w * scale)), h = Math.max(1, Math.round(decorated.h * scale));
  const scaled: Pix = { w, h, data: new Uint8ClampedArray(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(decorated.w - 1, Math.floor(x / scale));
    const sy = Math.min(decorated.h - 1, Math.floor(y / scale));
    const src = (sy * decorated.w + sx) * 4, dst = (y * w + x) * 4;
    scaled.data[dst] = decorated.data[src]!; scaled.data[dst + 1] = decorated.data[src + 1]!;
    scaled.data[dst + 2] = decorated.data[src + 2]!; scaled.data[dst + 3] = decorated.data[src + 3]!;
  }
  return scaled;
}

function put(pix: Pix, x: number, y: number, color: 'gold' | 'coral' | 'violet' | 'mint' | 'slate'): void {
  if (x < 0 || y < 0 || x >= pix.w || y >= pix.h) return;
  const rgb = color === 'gold' ? [255, 217, 102] : color === 'coral' ? [240, 122, 134] : color === 'violet' ? [180, 143, 210] : color === 'mint' ? [147, 230, 205] : [127, 163, 154];
  const i = (y * pix.w + x) * 4;
  pix.data[i] = rgb[0]!; pix.data[i + 1] = rgb[1]!; pix.data[i + 2] = rgb[2]!; pix.data[i + 3] = 255;
}

function pixCanvas(pix: Pix): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = pix.w; canvas.height = pix.h;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(pix.w, pix.h); image.data.set(pix.data); ctx.putImageData(image, 0, 0);
  canvas.dataset['width'] = String(pix.w); canvas.dataset['height'] = String(pix.h);
  return canvas;
}

export function builtinFormFrames(art: Extract<FormArt, { kind: 'builtin' }>): HTMLCanvasElement[] {
  const frames: HTMLCanvasElement[] = [];
  for (let frame = 0; frame < 3; frame++) {
    let pix = creaturePix(art.baseKind, frame, art.koiStage);
    if (art.style !== 'base' || (art.scale ?? 1) !== 1) pix = restylePix(pix, art.style, art.scale ?? 1);
    frames.push(pixCanvas(pix));
  }
  return frames;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('PNG 帧无法解码'));
    image.src = src;
  });
}

async function customFrames(art: Extract<FormArt, { kind: 'custom' }>, scale = 1): Promise<HTMLCanvasElement[]> {
  const frames: HTMLCanvasElement[] = [];
  for (const src of art.frames.slice(0, 3)) {
    const image = await loadImage(src);
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(art.width * scale)); canvas.height = Math.max(1, Math.round(art.height * scale));
    const ctx = canvas.getContext('2d')!; ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, art.width, art.height);
    frames.push(canvas);
  }
  while (frames.length < 3 && frames[0]) frames.push(frames[frames.length % frames.length]!);
  return frames;
}

/** Register one compiled resident visual for the Pond renderer. Missing custom art falls back cleanly. */
export async function registerCompiledVisual(visual: CompiledResidentVisual): Promise<void> {
  if (hasRuntimeSprite(visual.spriteKey)) return;
  if (visual.customFrames) {
    try {
      const frames = await customFrames({ kind: 'custom', width: visual.customWidth ?? 32, height: visual.customHeight ?? 32, frames: visual.customFrames }, visual.scale);
      registerRuntimeSprite(visual.spriteKey, frames);
    } catch (error) { console.warn('[species] custom sprite unavailable', error); }
    return;
  }
  registerRuntimeSprite(visual.spriteKey, builtinFormFrames({ kind: 'builtin', baseKind: visual.baseKind, style: visual.style, scale: visual.scale, koiStage: visual.koiStage }));
}

export async function previewFormCanvas(form: FormDefinition, frame = 2, scale = 3): Promise<HTMLCanvasElement> {
  const frames = form.art.kind === 'custom' ? await customFrames(form.art).catch(() => []) : builtinFormFrames(form.art);
  const source = frames[Math.min(frames.length - 1, Math.max(0, frame))];
  const fallbackW = form.art.kind === 'custom' ? form.art.width : 32;
  const fallbackH = form.art.kind === 'custom' ? form.art.height : 24;
  const output = document.createElement('canvas');
  output.width = (source?.width ?? fallbackW) * scale; output.height = (source?.height ?? fallbackH) * scale;
  const ctx = output.getContext('2d')!; ctx.imageSmoothingEnabled = false;
  if (source) ctx.drawImage(source, 0, 0, output.width, output.height);
  else {
    ctx.fillStyle = '#1d4c57'; ctx.fillRect(2, 2, output.width - 4, output.height - 4);
    ctx.fillStyle = '#93e6cd'; ctx.fillRect(output.width / 2 - 6, output.height / 2 - 4, 12, 8);
  }
  return output;
}
