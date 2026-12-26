/** Local-only sprite authoring helpers. Nothing here performs network I/O. */
import type { BehaviorTemplate } from '../domain/species';

export const FORGE_SIZE = 32;
export const FORGE_PALETTE = ['#0a2128', '#143842', '#2c6b76', '#93e6cd', '#f7efd9', '#ffe6ab', '#f2ca84', '#f07a86', '#e17f93', '#d6b4e6', '#8c67b0', '#a8d77a', '#6fb457', '#7193c5', '#f59b62', '#ffffff'] as const;

function hashSeed(seed: number): () => number { let value = (seed >>> 0) || 1; return () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 0x100000000; }; }
function hexRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : '93e6cd';
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function put(data: ImageData, x: number, y: number, rgb: readonly [number, number, number]): void {
  x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= data.width || y >= data.height) return;
  const i = (y * data.width + x) * 4; data.data[i] = rgb[0]; data.data[i + 1] = rgb[1]; data.data[i + 2] = rgb[2]; data.data[i + 3] = 255;
}
function disc(data: ImageData, cx: number, cy: number, rx: number, ry: number, rgb: readonly [number, number, number]): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    const dx = (x - cx) / Math.max(.1, rx), dy = (y - cy) / Math.max(.1, ry); if (dx * dx + dy * dy <= 1) put(data, x, y, rgb);
  }
}
function addOutline(data: ImageData, rgb: readonly [number, number, number]): void {
  const copy = new Uint8ClampedArray(data.data);
  for (let y = 1; y < data.height - 1; y++) for (let x = 1; x < data.width - 1; x++) {
    const i = (y * data.width + x) * 4; if (copy[i + 3]) continue;
    if (copy[i - 4 + 3] || copy[i + 4 + 3] || copy[i - data.width * 4 + 3] || copy[i + data.width * 4 + 3]) put(data, x, y, rgb);
  }
}

function drawGenerated(frame: number, seed: number, template: BehaviorTemplate, accent: string): ImageData {
  const random = hashSeed(seed * 31 + frame * 17 + 3);
  const image = new ImageData(FORGE_SIZE, FORGE_SIZE);
  const ink: [number, number, number] = [4, 22, 27];
  const body: [number, number, number] = hexRgb(accent);
  const light: [number, number, number] = [247, 239, 217];
  const shade: [number, number, number] = [20, 56, 66];
  const bob = frame === 0 ? -1 : frame === 1 ? 1 : 0;
  if (template === 'hover-fish') {
    disc(image, 15, 16 + bob, 8, 7, ink); disc(image, 15, 16 + bob, 7, 6, body); disc(image, 17, 12 + bob, 3, 2, light);
    for (let i = 0; i < 4; i++) disc(image, 23 + (i % 2), 12 + bob + (frame === 0 ? i : 3 - i), 1.2, 1.2, shade);
  } else if (template === 'bottom-walker') {
    disc(image, 16, 18 + bob, 9, 6, ink); disc(image, 16, 18 + bob, 8, 5, body); disc(image, 16, 18 + bob, 5, 3, shade);
    put(image, 8 + (frame === 1 ? 1 : 0), 21 + bob, light); put(image, 24 - (frame === 1 ? 1 : 0), 21 + bob, light);
  } else if (template === 'octopus') {
    disc(image, 16, 13 + bob, 6, 6, ink); disc(image, 16, 13 + bob, 5, 5, body);
    for (let i = 0; i < 5; i++) for (let y = 16; y < 25; y++) put(image, 10 + i * 3 + Math.round(Math.sin(y * .7 + frame * 1.7 + i) * (y - 15) * .18), y + bob, i % 2 ? light : body);
  } else if (template === 'serpent') {
    for (let x = 6; x < 26; x++) {
      const y = 16 + Math.sin((x - 6) * .38 + frame * 2.1) * 4 + bob;
      disc(image, x, y, 2.2, 2.4, ink); disc(image, x, y, 1.6, 1.8, (x + frame) % 5 === 0 ? light : body);
    }
    disc(image, 26, 14 + bob, 3, 3, body);
  } else {
    // Swimmer: compact original sprite built from the same sea palette.
    disc(image, 16, 10 + bob, 4, 4, ink); disc(image, 16, 10 + bob, 3, 3, light);
    for (let y = 14; y < 23; y++) for (let x = 12; x < 20; x++) put(image, x, y + bob, body);
    put(image, 11 + (frame === 0 ? 0 : 1), 16 + bob, light); put(image, 20 - (frame === 1 ? 0 : 1), 16 + bob, light);
    put(image, 13, 23 + bob, shade); put(image, 18, 23 + bob, shade);
  }
  // Pattern and eye give every seed a distinct but constrained silhouette.
  for (let i = 0; i < 5; i++) if (random() > .42) put(image, 8 + Math.floor(random() * 15), 10 + Math.floor(random() * 12), i % 2 ? light : shade);
  put(image, 19, 12 + bob, ink); put(image, 19, 12 + bob, light);
  addOutline(image, ink);
  return image;
}

function imageToCanvas(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  canvas.getContext('2d')!.putImageData(image, 0, 0); return canvas;
}

export function generatedFrames(seed: number, template: BehaviorTemplate, accent: string): string[] {
  return [0, 1, 2].map(frame => imageToCanvas(drawGenerated(frame, seed, template, accent)).toDataURL('image/png'));
}

function nearestPalette(r: number, g: number, b: number): readonly [number, number, number] {
  let best: readonly [number, number, number] = hexRgb(FORGE_PALETTE[0]); let distance = Infinity;
  for (const color of FORGE_PALETTE) {
    const candidate = hexRgb(color), d = (r - candidate[0]) ** 2 + (g - candidate[1]) ** 2 + (b - candidate[2]) ** 2;
    if (d < distance) { distance = d; best = candidate; }
  }
  return best;
}

function quantize(data: ImageData): void {
  for (let i = 0; i < data.data.length; i += 4) {
    if (data.data[i + 3]! < 128) { data.data[i + 3] = 0; continue; }
    const color = nearestPalette(data.data[i]!, data.data[i + 1]!, data.data[i + 2]!);
    data.data[i] = color[0]; data.data[i + 1] = color[1]; data.data[i + 2] = color[2]; data.data[i + 3] = 255;
  }
}

function shifted(source: HTMLCanvasElement, dy: number, dx = 0, size = FORGE_SIZE): string {
  const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d')!; ctx.imageSmoothingEnabled = false; ctx.drawImage(source, dx, dy);
  return canvas.toDataURL('image/png');
}

export interface ImportedSprite { width: number; height: number; frames: string[]; note: string }

/** Decode a bounded local image, strip a simple solid backdrop, pixelize it and derive a safe three-frame sway. */
export async function readSpriteFile(file: File, targetSize = FORGE_SIZE): Promise<ImportedSprite> {
  if (!/^image\/(png|webp|jpeg)$/i.test(file.type)) throw new Error('只支持 PNG、WebP 或 JPEG 图片');
  if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20 MiB；请先缩小后再导入');
  const size = Math.max(24, Math.min(64, Math.round(targetSize)));
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width > 8192 || bitmap.height > 8192) throw new Error('图片尺寸超过 8192 像素');
    const work = document.createElement('canvas'); work.width = 128; work.height = 128;
    const wctx = work.getContext('2d')!; wctx.imageSmoothingEnabled = true;
    const fit = Math.min(120 / bitmap.width, 120 / bitmap.height);
    const dw = Math.max(1, Math.round(bitmap.width * fit)), dh = Math.max(1, Math.round(bitmap.height * fit));
    wctx.drawImage(bitmap, Math.round((128 - dw) / 2), Math.round((128 - dh) / 2), dw, dh);
    const image = wctx.getImageData(0, 0, 128, 128);
    const corners = [0, 127, 127 * 128, 127 * 128 + 127];
    let br = 0, bg = 0, bb = 0, count = 0;
    for (const p of corners) { const i = p * 4; if ((image.data[i + 3] ?? 0) > 200) { br += image.data[i]!; bg += image.data[i + 1]!; bb += image.data[i + 2]!; count++; } }
    if (count) { br /= count; bg /= count; bb /= count; }
    let minX = 128, maxX = -1, minY = 128, maxY = -1;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const i = (y * 128 + x) * 4; const d = Math.hypot(image.data[i]! - br, image.data[i + 1]! - bg, image.data[i + 2]! - bb);
      if (image.data[i + 3]! < 48 || (count > 0 && d < 42)) { image.data[i + 3] = 0; continue; }
      if (image.data[i + 3]! < 128) image.data[i + 3] = 0;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (maxX < minX || maxY < minY) throw new Error('没有从图片里找到主体；可以用编辑器手动画或换一张背景更清楚的图');
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const scale = Math.min((size - 4) / bw, (size - 4) / bh);
    const out = document.createElement('canvas'); out.width = size; out.height = size;
    const octx = out.getContext('2d')!; octx.imageSmoothingEnabled = false;
    octx.drawImage(work, minX, minY, bw, bh, Math.round((size - bw * scale) / 2), Math.round((size - bh * scale) / 2), Math.max(1, Math.round(bw * scale)), Math.max(1, Math.round(bh * scale)));
    const pixels = octx.getImageData(0, 0, size, size); quantize(pixels); octx.putImageData(pixels, 0, 0);
    return { width: size, height: size, frames: [shifted(out, -1, 0, size), shifted(out, 1, 0, size), shifted(out, 0, 0, size)], note: '已按本机规则抠去近似纯色背景并量化为 16 色像素；可继续在编辑器中修边。' };
  } finally { bitmap.close(); }
}

export function blankFrames(): string[] {
  return Array.from({ length: 3 }, () => { const canvas = document.createElement('canvas'); canvas.width = FORGE_SIZE; canvas.height = FORGE_SIZE; return canvas.toDataURL('image/png'); });
}

export function drawPixel(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, erase = false): void {
  ctx.clearRect(x, y, 1, 1); if (!erase) { ctx.fillStyle = color; ctx.fillRect(x, y, 1, 1); }
}

export function addPixelOutline(ctx: CanvasRenderingContext2D, color = '#04161b'): void {
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height); const source = new Uint8ClampedArray(image.data); const rgb = hexRgb(color);
  const opaque = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < image.width && y < image.height && source[(y * image.width + x) * 4 + 3]! > 0;
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const i = (y * image.width + x) * 4; if (source[i + 3]) continue;
    if (opaque(x - 1, y) || opaque(x + 1, y) || opaque(x, y - 1) || opaque(x, y + 1)) { image.data[i] = rgb[0]; image.data[i + 1] = rgb[1]; image.data[i + 2] = rgb[2]; image.data[i + 3] = 255; }
  }
  ctx.putImageData(image, 0, 0);
}
