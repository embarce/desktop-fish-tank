import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow, getAllWindows } from '@tauri-apps/api/window';
import { load } from '@tauri-apps/plugin-store';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import type { Environment, Settings, ShelfOrigin, ShelfUpdate, ShelvedFile, Snapshot, TransferProgress } from './model';
import { blankSnapshot } from './tide';
import type { Layer, LayerState } from './model';

const IN_TAURI = '__TAURI_INTERNALS__' in window;
let previewLayer: LayerState = { effective: 'surfaces', requested: true, detail: 'app' };
export const MOCK_SNAPSHOT: Snapshot = { ...blankSnapshot(), revision: 1, cpuPercent: 24, memoryPercent: 46,
  diskFreePercent: 38, batteryPercent: 76, charging: false, sampledAt: new Date().toISOString(), platform: { os: 'browser', capabilities: [] } };
export const defaultSettings: Settings = { weather: null, sound: false, ambient: false, reducedMotion: false, autoWeather: false,
  forecastCity: '', contextHint: false, wear: false, keepAwake: false, autoStart: false, tankScale: 0.5 };
/** Mirrors `DEFAULT_TANK_SCALE` / `MIN_TANK_SCALE` / `MAX_TANK_SCALE` in `src-tauri/src/window.rs`. */
export const TANK_SCALE_DEFAULT = 0.5, TANK_SCALE_MIN = 0.45, TANK_SCALE_MAX = 1;
export function clampTankScale(scale: number): number {
  return Number.isFinite(scale) ? Math.min(TANK_SCALE_MAX, Math.max(TANK_SCALE_MIN, scale)) : TANK_SCALE_DEFAULT;
}
const mockFiles: ShelvedFile[] = [
  { id: 101, name: '周末茶会 · 灵感图.png', category: 'image', size: 3180000, origin: 'single', needsPermission: true },
  { id: 102, name: '阅读清单.md', category: 'document', size: 16400, origin: 'single', needsPermission: true },
  { id: 103, name: '泉水的呼吸 · 采样.wav', category: 'audio', size: 2800000, origin: 'single', needsPermission: true },
];

export function isTauri(): boolean { return IN_TAURI; }
export function reportUiIssue(stage: 'boot' | 'sample' | 'settings' | 'resource', error: unknown): void {
  const message = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
  if (isTauri()) void invoke('web_diagnostics', { level: stage, message });
  else console.error(message);
}

function previewTide(): Snapshot {
  const minute = new Date().getHours() * 60 + new Date().getMinutes();
  const cycle = Math.sin(minute * .021) * .5 + .5;
  return { ...MOCK_SNAPSHOT, revision: Date.now(), cpuPercent: Math.round(13 + cycle * 21), memoryPercent: Math.round(39 + cycle * 11), diskFreePercent: 38,
    batteryPercent: Math.max(24, 83 - Math.round(minute * .024)), sampledAt: new Date().toISOString() };
}
export async function getSnapshot(): Promise<Snapshot> {
  return isTauri() ? invoke<Snapshot>('snapshot') : previewTide();
}
export async function getEnvironment(): Promise<Environment> {
  return isTauri() ? invoke<Environment>('environment') : { weather: 'clear', hint: null, updatedAt: '' };
}
export async function saveSettings(settings: Settings): Promise<void> {
  if (isTauri()) { const store = await load('aquarium.json', { autoSave: false }); await store.set('settings', settings); await store.save(); }
  try { localStorage.setItem('lantern-tide-settings', JSON.stringify(settings)); } catch { /* storage denied in private browsing */ }
}
export async function readSettings(): Promise<Settings> {
  if (isTauri()) {
    try { const store = await load('aquarium.json', { autoSave: false }); return { ...defaultSettings, ...(await store.get<Partial<Settings>>('settings') ?? {}) }; }
    catch { return { ...defaultSettings }; }
  }
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem('lantern-tide-settings') ?? '{}') as Partial<Settings> }; }
  catch { return { ...defaultSettings }; }
}
export async function onSnapshot(callback: (s: Snapshot) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<Snapshot>('snapshot', event => callback(event.payload)) : async () => {};
}
export async function onShelf(callback: (s: ShelvedFile[]) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<ShelvedFile[]>('porter-shelf', event => callback(event.payload)) : async () => {};
}
export async function onProgress(callback: (p: TransferProgress) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<TransferProgress>('porter-progress', event => callback(event.payload)) : async () => {};
}
export async function sampleNow(): Promise<void> {
  if (isTauri()) { await invoke('sample_now'); return; }
  // The browser preview is a deterministic demo, not Firefox Screen Wake Lock / navigator stats.
  window.dispatchEvent(new CustomEvent('lantern-mock-sample'));
}
export async function readShelf(): Promise<ShelvedFile[]> {
  return isTauri() ? invoke<ShelvedFile[]>('shelf') : mockFiles.map(file => ({ ...file }));
}
export async function pasteFiles(origin: ShelfOrigin): Promise<ShelfUpdate> {
  if (isTauri()) return invoke<ShelfUpdate>('porter_pick', { origin });
  if (origin !== 'bulk') return { shelf: [], skipped: 0 };
  return { shelf: await readShelf(), skipped: 0 };
}
export async function stageFiles(ids: number[]): Promise<void> {
  if (isTauri()) { for (const id of ids) await invoke('porter_stage', { id }); return; }
  for (const id of ids) { const file = mockFiles.find(f => f.id === id); if (file) { file.needsPermission = true; window.dispatchEvent(new CustomEvent('lantern-mock-stage', { detail: id })); } }
}
export async function removeShelfFile(id: number): Promise<void> {
  if (isTauri()) { await invoke('porter_remove', { id }); return; }
  const index = mockFiles.findIndex(file => file.id === id);
  if (index >= 0) mockFiles.splice(index, 1);
}
export async function copyText(text: string): Promise<void> {
  if (isTauri()) { await writeText(text); return; }
  await navigator.clipboard.writeText(text);
}
export async function getWeather(city: string | null): Promise<Environment> {
  if (isTauri()) return invoke<Environment>('set_weather', { city });
  return { weather: city ? 'rain' : null, hint: city ? `${city} · 22°C` : null, updatedAt: '' };
}
export async function currentLayer(): Promise<LayerState> {
  if ((window as unknown as { __forceLayerRejected?: boolean }).__forceLayerRejected) throw new Error('layer permission denied');
  if (!isTauri()) return { ...previewLayer };
  return invoke<LayerState>('tank_layer_state');
}
export async function setLayer(layer: Layer): Promise<LayerState> {
  if (!isTauri()) { previewLayer = { effective: layer, requested: layer !== 'normal', detail: 'app' }; return { ...previewLayer }; }
  return invoke<LayerState>('set_tank_layer', { layer });
}
/** Resize and re-park the tank window. Returns the scale the native side actually applied. */
export async function setTankScale(scale: number): Promise<number> {
  if (!isTauri()) return clampTankScale(scale);
  return invoke<number>('set_tank_scale', { scale });
}
/** The settings window can change the size; the tank window follows through this event. */
export async function onTankScale(callback: (scale: number) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<number>('tank-scale', event => callback(event.payload)) : async () => {};
}
export async function windowAction(action: 'minimize' | 'close' | 'drag' | 'openSettings'): Promise<void> {
  if (!isTauri()) return;
  const current = getCurrentWindow();
  if (action === 'drag') { await current.startDragging(); return; }
  if (action === 'minimize') { await current.minimize(); return; }
  if (action === 'close') {
    if (current.label === 'settings') { await current.close(); return; }
    const settings = (await getAllWindows()).find(w => w.label === 'settings');
    if (settings && await settings.isVisible()) { await settings.setFocus(); return; }
    await current.close();
  }
  if (action === 'openSettings') {
    const settings = (await getAllWindows()).find(w => w.label === 'settings');
    if (settings) { if (await settings.isMinimized()) await settings.unminimize(); await settings.show(); await settings.setFocus(); }
  }
}
