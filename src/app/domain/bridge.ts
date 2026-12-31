import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow, getAllWindows } from '@tauri-apps/api/window';
import { load } from '@tauri-apps/plugin-store';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import type { ClipboardEntry, ClipboardState, ConchAnswer, ConchFailure, ConchMessage, ConchStatus, DbStats, Environment, KoiState, LanguagePreference, MemoryRelief, MetricPoint, Settings, ShelfOrigin, ShelfUpdate, ShelvedFile, Snapshot, TransferProgress, WeatherPlace, WeatherState } from './model';
import type { CompanionState } from './companion';
import { blankSnapshot } from './tide';
import { clampResidentSelection, DEFAULT_RESIDENT_SELECTION, residentSelectionFromTheme, type Layer, type LayerState } from './model';
import type { ThermalState } from './model';
import {
  SYSTEM_SPECIES, advanceOpenTime, emptyState, markFirstLaunch, migrateLegacy, normalizeCodexState, recordCare, type CareEventKind,
  type CodexState,
} from './species';
import { defaultSceneryWorkspace, normalizeSceneryWorkspace, type SceneryWorkspace } from './scenery-design';
import { defaultEchoState, normalizeEchoState, type EchoState } from './focus';
import { defaultSoundMix, normalizeSoundMix } from './sound';
import type { FishWhisperModelFacts } from './daily-fish';
import type { ClipboardPromptTask } from './clipboard-quick';

const IN_TAURI = '__TAURI_INTERNALS__' in window;
let previewLayer: LayerState = { effective: 'surfaces', requested: true, detail: 'app' };
export const MOCK_SNAPSHOT: Snapshot = { ...blankSnapshot(), revision: 1, cpuPercent: 24, gpuPercent: 17,
  networkDownBps: 184320, networkUpBps: 24576, memoryPercent: 46,
  diskFreePercent: 38, batteryPercent: 76, charging: false, deviceTempC: null, thermalState: null, fanRpmPercent: null,
  sampledAt: new Date().toISOString(), platform: { os: 'browser', capabilities: ['preview', 'temperature', 'thermal-state', 'battery', 'fan'] } };
export const defaultSettings: Settings = { weather: null, sound: false, ambient: false, reducedMotion: false, autoWeather: true,
  forecastCity: '', contextHint: false, wear: false, keepAwake: false, autoStart: false, hardwareMapping: true, tankScale: 0.5, railCollapsed: false,
  showWater: true, showClock: true, nightLamp: true, interactionIntensity: 'standard', rapportBehavior: true, autoLocateIp: true, locationSource: 'ip',
  topBarHidden: false, language: 'system', soundMix: defaultSoundMix(), clipboardQuick: true, typingCompanion: false, fishWhisper: true, fishWhisperModel: false,
  tankResidents: clampResidentSelection(DEFAULT_RESIDENT_SELECTION) };
type LegacySettings = Partial<Settings> & { tankTheme?: unknown; dragon?: unknown };
/** Old stores lack the newer fields (or still carry tankTheme / dragon); heal them so stale preferences never break the tank.
 *  Legacy `dragon: false` migrates into a selection without the dragon species; the default includes it. */
function normalizeSettings(raw: LegacySettings | null | undefined): Settings {
  // Nothing stored yet: a fresh tank. It gets the new default (five fish plus the koi, dragon locked).
  if (!raw) return { ...defaultSettings };
  const merged = { ...defaultSettings, ...(raw ?? {}) } as Settings & { tankTheme?: unknown; dragon?: unknown };
  const residents = raw && raw.tankResidents !== undefined
    ? clampResidentSelection(raw.tankResidents)
    : residentSelectionFromTheme(raw?.tankTheme, raw?.dragon !== false);
  const { tankTheme: _legacyTheme, dragon: _legacyDragon, ...rest } = merged;
  return { ...(rest as Settings), autoWeather: merged.autoWeather !== false, hardwareMapping: merged.hardwareMapping !== false, tankScale: clampTankScale(merged.tankScale), topBarHidden: merged.topBarHidden === true, language: clampLanguage(merged.language), soundMix: normalizeSoundMix(merged.soundMix), clipboardQuick: raw.clipboardQuick !== false, typingCompanion: merged.typingCompanion === true, fishWhisper: merged.fishWhisper !== false, fishWhisperModel: merged.fishWhisperModel === true, nightLamp: merged.nightLamp !== false, interactionIntensity: merged.interactionIntensity === 'quiet' || merged.interactionIntensity === 'active' ? merged.interactionIntensity : 'standard', rapportBehavior: merged.rapportBehavior !== false, autoLocateIp: merged.autoLocateIp !== false, locationSource: merged.locationSource === 'manual' || merged.locationSource === 'precise' ? merged.locationSource : 'ip', tankResidents: residents };
}
function clampLanguage(value: unknown): LanguagePreference { return value === 'zh-CN' || value === 'en' ? value : 'system'; }
/** Mirrors `DEFAULT_TANK_SCALE` / `MIN_TANK_SCALE` / `MAX_TANK_SCALE` in `src-tauri/src/window.rs`.
 * Pixel art stays crisp at integer scales, so the two presets are 0.5 (desktop pet, 320×280)
 * and 1 (640×560); in-between persisted values snap to the nearest preset. */
export const TANK_SCALE_DEFAULT = 0.5, TANK_SCALE_MIN = 0.5, TANK_SCALE_MAX = 1;
/** The drawer uses the full 640×560 layout; the saved tank preset is preserved. */
export const SHELF_SCALE = 1;
export function clampTankScale(scale: number): number {
  if (!Number.isFinite(scale)) return TANK_SCALE_DEFAULT;
  return scale >= 0.75 ? TANK_SCALE_MAX : TANK_SCALE_MIN;
}
const mockFiles: ShelvedFile[] = [
  { id: 101, name: '周末茶会 · 灵感图.png', category: 'image', size: 3180000, origin: 'single', needsPermission: true },
  { id: 102, name: '阅读清单.md', category: 'document', size: 16400, origin: 'single', needsPermission: true },
  { id: 103, name: '泉水的呼吸 · 采样.wav', category: 'audio', size: 2800000, origin: 'single', needsPermission: true },
];

export function isTauri(): boolean { return IN_TAURI; }
export function reportUiIssue(stage: 'boot' | 'sample' | 'settings' | 'resource' | 'conch', error: unknown): void {
  const message = `${stage}: ${error instanceof Error ? error.message : String(error)}`;
  if (isTauri()) void invoke('web_diagnostics', { level: stage, message });
  else console.error(message);
}

/** Browser preview only: `?cpu=&memory=&temp=&thermal=&battery=&charging=&disk=` simulate labelled readings. */
function previewNumber(params: URLSearchParams, key: string): number | null | undefined {
  if (!params.has(key)) return undefined;
  const raw = params.get(key)?.trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
function previewTide(): Snapshot {
  const minute = new Date().getHours() * 60 + new Date().getMinutes();
  const cycle = Math.sin(minute * .021) * .5 + .5;
  const params = new URLSearchParams(location.search);
  const cpu = previewNumber(params, 'cpu');
  const memory = previewNumber(params, 'memory');
  const disk = previewNumber(params, 'disk');
  const battery = previewNumber(params, 'battery');
  const temp = previewNumber(params, 'temp');
  const fan = previewNumber(params, 'fan');
  const thermalRaw = params.get('thermal');
  const thermal = thermalRaw === 'nominal' || thermalRaw === 'fair' || thermalRaw === 'serious' || thermalRaw === 'critical'
    ? thermalRaw as ThermalState : null;
  const chargingRaw = params.get('charging');
  const charging = chargingRaw === null ? undefined : chargingRaw === '1' || chargingRaw === 'true' ? true : chargingRaw === '0' || chargingRaw === 'false' ? false : undefined;
  const errors = params.has('tempFail') ? ['temperature'] : [];
  return { ...MOCK_SNAPSHOT, revision: Date.now(),
    cpuPercent: cpu === undefined ? Math.round(13 + cycle * 21) : cpu,
    gpuPercent: Math.round(8 + cycle * 29),
    networkDownBps: Math.round(12000 + cycle * 260000),
    networkUpBps: Math.round(2000 + cycle * 42000),
    memoryPercent: memory === undefined ? Math.round(39 + cycle * 11) : memory,
    diskFreePercent: disk === undefined ? 38 : disk,
    batteryPercent: battery === undefined ? Math.max(24, 83 - Math.round(minute * .024)) : battery,
    charging: charging === undefined ? false : charging,
    deviceTempC: temp === undefined ? null : temp,
    thermalState: thermal,
    fanRpmPercent: fan === undefined ? null : fan,
    errors, sampledAt: new Date().toISOString() };
}
export async function getSnapshot(): Promise<Snapshot> {
  return isTauri() ? invoke<Snapshot>('snapshot') : previewTide();
}
export async function getEnvironment(): Promise<Environment> {
  return isTauri() ? invoke<Environment>('environment') : { weather: 'clear', hint: null, updatedAt: '' };
}
export async function getSystemLanguages(): Promise<string[]> {
  if (isTauri()) { try { return await invoke<string[]>('system_locale'); } catch { return []; } }
  return typeof navigator !== 'undefined' && navigator.languages?.length ? [...navigator.languages] : [typeof navigator !== 'undefined' ? navigator.language : 'en'];
}

export async function getEchoState(): Promise<EchoState> {
  if (isTauri()) return normalizeEchoState(await invoke<EchoState>('echo_state'));
  try { return normalizeEchoState(JSON.parse(localStorage.getItem('lantern-tide-echo') ?? 'null')); }
  catch { return defaultEchoState(); }
}

export async function saveEchoState(echo: EchoState): Promise<void> {
  const next = normalizeEchoState(echo);
  if (isTauri()) { await invoke('echo_save', { echo: next }); return; }
  try { localStorage.setItem('lantern-tide-echo', JSON.stringify(next)); } catch { /* preview only */ }
}
let mockMetricsCleared = false;
/** Browser preview only: a deterministic rolling curve so the chart and labels can be checked. */
export function mockMetricHistory(count = 48): MetricPoint[] {
  if (mockMetricsCleared) return [];
  const now = Date.now();
  const diskParam = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('disk') : null;
  const previewDisk = diskParam !== null && diskParam.trim() !== '' && Number.isFinite(Number(diskParam)) ? Number(diskParam) : 38;
  return Array.from({ length: count }, (_, index) => {
    const phase = (index + (now / 5000)) * .21;
    return {
      sampledAt: new Date(now - (count - 1 - index) * 5000).toISOString(),
      cpuPercent: Math.round((24 + Math.sin(phase) * 14 + Math.sin(phase * 2.7) * 6) * 10) / 10,
      memoryPercent: Math.round((44 + Math.sin(phase * .6 + 1) * 7) * 10) / 10,
      diskFreePercent: previewDisk,
    };
  });
}
export async function getMetricsHistory(limit = 120): Promise<MetricPoint[]> {
  return isTauri() ? invoke<MetricPoint[]>('metrics_history', { limit }) : mockMetricHistory().slice(-limit);
}
export async function clearMetricsHistory(): Promise<number> {
  if (isTauri()) return invoke<number>('metrics_clear_history');
  const previous = mockMetricsCleared ? 0 : mockMetricHistory().length;
  mockMetricsCleared = true;
  return previous;
}
export async function getStorageStats(): Promise<DbStats> {
  return isTauri() ? invoke<DbStats>('storage_stats') : { dbBytes: 48128, metricsRows: mockMetricHistory().length, clipboardRows: mockClipboard.length, shelfRows: mockFiles.length };
}
/** Best-effort memory tidy; the native side reports measured values, never a promise. */
export async function relieveMemory(): Promise<MemoryRelief> {
  if (isTauri()) return invoke<MemoryRelief>('relieve_memory');
  await new Promise(resolve => setTimeout(resolve, 160));
  return { beforeAvailableBytes: 2684354560, afterAvailableBytes: 2919235584, releasedBytes: 234881024, processReleasedBytes: 4194304, purge: 'permission-denied' };
}
let mockClipboard: ClipboardEntry[] = [
  { id: 3, preview: '潮汐窗 · 周五交付清单：系统状态曲线、剪贴板历史与文件中转。', byteLen: 93, createdAt: '2026-12-21T11:42:00Z' },
  { id: 2, preview: 'https://open-meteo.com/en/docs', byteLen: 31, createdAt: '2026-12-21T10:18:00Z' },
  { id: 1, preview: 'git status --short && npm run check', byteLen: 36, createdAt: '2026-12-21T09:05:00Z' },
];
let mockClipboardPaused = false;
function mockClipboardState(): ClipboardState { return { paused: mockClipboardPaused, count: mockClipboard.length, watching: true }; }
export async function getClipboardState(): Promise<ClipboardState> {
  return isTauri() ? invoke<ClipboardState>('clipboard_state') : mockClipboardState();
}
export async function getClipboardHistory(limit = 100): Promise<ClipboardEntry[]> {
  return isTauri() ? invoke<ClipboardEntry[]>('clipboard_history', { limit }) : mockClipboard.slice(0, limit).map(row => ({ ...row }));
}
export async function copyClipboardEntry(id: number): Promise<void> {
  if (isTauri()) { await invoke('clipboard_copy', { id }); return; }
  const entry = mockClipboard.find(row => row.id === id);
  if (!entry) throw new Error('这条剪贴板记录已不存在');
  try { await navigator.clipboard?.writeText(entry.preview); } catch { /* preview only; clipboard permission may be denied */ }
}
export async function quickClipboardAction(id: number, task: ClipboardPromptTask, locale: string): Promise<ConchAnswer> {
  if (isTauri()) return invoke<ConchAnswer>('clipboard_quick_action', { id, task, locale });
  await new Promise(resolve => setTimeout(resolve, 300));
  const entry = mockClipboard.find(row => row.id === id);
  const source = entry?.preview ?? 'A small demo passage from the clipboard.';
  const result = task === 'translate' ? `[demo translation] ${source}` : task === 'explain' ? `[demo explanation] ${source}` : task === 'summarize' ? `[demo summary] ${source}` : `[demo reply] ${source}`;
  if (navigator.clipboard) { try { await navigator.clipboard.writeText(result); } catch { /* preview permission */ } }
  return { text: result, truncated: false };
}
export async function deleteClipboardEntry(id: number): Promise<boolean> {
  if (isTauri()) return invoke<boolean>('clipboard_delete', { id });
  const before = mockClipboard.length; mockClipboard = mockClipboard.filter(row => row.id !== id); return mockClipboard.length !== before;
}
export async function clearClipboardHistory(): Promise<number> {
  if (isTauri()) return invoke<number>('clipboard_clear_history');
  const count = mockClipboard.length; mockClipboard = []; return count;
}
export async function clearSystemClipboard(): Promise<void> {
  if (isTauri()) { await invoke('clipboard_clear_system'); return; }
}
export async function setClipboardPaused(paused: boolean): Promise<ClipboardState> {
  if (isTauri()) return invoke<ClipboardState>('clipboard_set_paused', { paused });
  mockClipboardPaused = paused; return mockClipboardState();
}
export async function onClipboardHistory(callback: (rows: ClipboardEntry[]) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<ClipboardEntry[]>('clipboard-history', event => callback(event.payload));
  const handler = (event: Event) => callback((event as CustomEvent<ClipboardEntry[]>).detail ?? []);
  window.addEventListener('lantern-clipboard-history', handler);
  return () => window.removeEventListener('lantern-clipboard-history', handler);
}
export async function saveSettings(settings: Settings): Promise<void> {
  const next = normalizeSettings(settings);
  if (isTauri()) {
    const store = await load('aquarium.json', { autoSave: false });
    await store.set('settings', next); await store.save();
    // Let any open tank window swap its residents immediately.
    try { await invoke('notify_settings', { settings: next }); } catch (e) { reportUiIssue('settings', e); }
  }
  try { localStorage.setItem('lantern-tide-settings', JSON.stringify(next)); } catch { /* storage denied in private browsing */ }
}
/** Tanks that already had the guardian dragon keep it unlocked: the lock is for tanks that never had one. */
async function keepExistingDragonUnlocked(settings: Settings): Promise<void> {
  if (!settings.tankResidents.species.includes('dragon')) return;
  try { if (!(await koiState()).unlocked) await koiUnlock(); } catch (e) { reportUiIssue('settings', e); }
}
export async function readSettings(): Promise<Settings> {
  if (isTauri()) {
    try { const store = await load('aquarium.json', { autoSave: false }); const next = normalizeSettings(await store.get<LegacySettings>('settings')); await keepExistingDragonUnlocked(next); return next; }
    catch { return { ...defaultSettings }; }
  }
  try { const next = normalizeSettings(JSON.parse(localStorage.getItem('lantern-tide-settings') ?? 'null') as LegacySettings | null); await keepExistingDragonUnlocked(next); return next; }
  catch { return { ...defaultSettings }; }
}

/* ---- Dragon-seed koi, the guardian dragon's lock, and companion counters ---- */

/** Browser preview only: `?koiMinutes=58` fast-forwards the koi, `?runMinutes=135` today's open time. */
function previewMinutes(key: string): number {
  const value = Number(new URLSearchParams(location.search).get(key));
  return Number.isFinite(value) && value > 0 ? value : 0;
}
let mockKoi: KoiState = { seconds: 0, unlocked: false };
/** The koi's open-tank seconds and whether a koi has ever ascended. */
export async function koiState(): Promise<KoiState> {
  if (isTauri()) return invoke<KoiState>('koi_state');
  const minutes = previewMinutes('koiMinutes');
  if (minutes) mockKoi = { ...mockKoi, seconds: minutes * 60 };
  return { ...mockKoi };
}
export async function koiProgress(seconds: number): Promise<void> {
  const value = Math.max(0, Math.floor(seconds));
  if (isTauri()) { await invoke('koi_progress', { seconds: value }); return; }
  mockKoi = { ...mockKoi, seconds: value };
}
export async function koiClear(): Promise<void> {
  if (isTauri()) { await invoke('koi_clear'); return; }
  mockKoi = { ...mockKoi, seconds: 0 };
}
/** A koi leapt the gate: unlock the guardian dragon and drop the koi's progress. */
export async function koiUnlock(): Promise<void> {
  if (isTauri()) { await invoke('koi_unlock'); return; }
  mockKoi = { seconds: 0, unlocked: true };
}
export async function onKoiChanged(callback: () => void): Promise<UnlistenFn> {
  return isTauri() ? listen('koi-changed', () => callback()) : async () => {};
}
/** Permanently unlocked koi can be prepared for one replay from the settings window. */
export async function prepareKoiLeap(): Promise<void> {
  if (isTauri()) { await invoke('prepare_koi_leap'); return; }
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('lantern-tide-events');
  channel.postMessage({ type: 'koi-leap-prepared' });
  channel.close();
}
export async function onKoiLeapPrepared(callback: () => void): Promise<UnlistenFn> {
  if (isTauri()) return listen('koi-leap-prepared', () => callback());
  if (typeof BroadcastChannel === 'undefined') return async () => {};
  const channel = new BroadcastChannel('lantern-tide-events');
  const handler = (event: MessageEvent) => { if (event.data?.type === 'koi-leap-prepared') callback(); };
  channel.addEventListener('message', handler);
  return () => { channel.removeEventListener('message', handler); channel.close(); };
}
let mockCompanion: CompanionState = { firstLaunchAt: new Date(Date.now() - 11 * 86400_000).toISOString(), runSeconds: 86 * 3600 + 20 * 60, openDays: 9, todaySeconds: 0, lastOpenDay: '' };
export async function companionState(): Promise<CompanionState> {
  if (isTauri()) return invoke<CompanionState>('companion_state');
  const minutes = previewMinutes('runMinutes');
  return minutes > 0
    ? { ...mockCompanion, todaySeconds: minutes * 60, lastOpenDay: new Date().toLocaleDateString('en-CA') }
    : { ...mockCompanion };
}
export async function companionProgress(state: CompanionState): Promise<void> {
  const progress = { runSeconds: Math.floor(state.runSeconds), openDays: state.openDays, todaySeconds: Math.floor(state.todaySeconds), lastOpenDay: state.lastOpenDay };
  if (isTauri()) { await invoke('companion_progress', { progress }); return; }
  mockCompanion = { ...mockCompanion, ...progress };
}
/** Live preference changes: native settings broadcast an event; browser previews share localStorage. */
export async function onSettingsChanged(callback: (settings: Partial<Settings>) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<Partial<Settings>>('settings-changed', event => callback(event.payload));
  const onStorage = (event: StorageEvent) => {
    if (event.key !== 'lantern-tide-settings' || !event.newValue) return;
    try { callback(JSON.parse(event.newValue) as Partial<Settings>); } catch { /* ignore malformed payloads */ }
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
export async function onSnapshot(callback: (s: Snapshot) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<Snapshot>('snapshot', event => callback(event.payload));
  // Labelled browser preview: emit a fresh simulated snapshot every 5 s so confirmation rules can be previewed.
  const timer = window.setInterval(() => callback(previewTide()), 5000);
  return () => window.clearInterval(timer);
}
/** Notify the native window when the compact shelf is shown or dismissed. */
export async function presentShelf(open: boolean): Promise<void> {
  if (isTauri()) await invoke('set_shelf_open', { open });
}
/** Let native clicks pass through the transparent loft band above the tank while no modal sheet covers it. */
export async function setLoftPassthrough(armed: boolean): Promise<void> {
  if (isTauri()) await invoke('set_loft_passthrough', { armed });
}
export async function onTankLayer(callback: (state: LayerState) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<LayerState>('tank-layer', event => callback(event.payload)) : async () => {};
}
export async function onShelf(callback: (s: ShelvedFile[]) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<ShelvedFile[]>('porter-shelf', event => callback(event.payload)) : async () => {};
}
export interface PorterDropNotice { accepted: boolean; count: number; skipped: number; }
export async function onPorterDrag(callback: (active: boolean, count: number) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<{ active: boolean; count: number }>('porter-drag', event => callback(event.payload.active, event.payload.count));
  const handler = (event: Event) => { const detail = (event as CustomEvent<{ active?: boolean; count?: number }>).detail; callback(detail?.active === true, Number(detail?.count) || 0); };
  window.addEventListener('lantern-porter-drag', handler);
  return () => window.removeEventListener('lantern-porter-drag', handler);
}
export async function onPorterDrop(callback: (notice: PorterDropNotice) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<PorterDropNotice>('porter-drop', event => callback(event.payload));
  const handler = (event: Event) => { const detail = (event as CustomEvent<PorterDropNotice>).detail; callback({ accepted: detail?.accepted === true, count: Number(detail?.count) || 0, skipped: Number(detail?.skipped) || 0 }); };
  window.addEventListener('lantern-porter-drop', handler);
  return () => window.removeEventListener('lantern-porter-drop', handler);
}

export interface TypingStatus { enabled: boolean; active: boolean; }
export async function typingStatus(): Promise<TypingStatus> {
  if (isTauri()) return invoke<TypingStatus>('typing_status');
  return { enabled: false, active: false };
}
export async function setTypingEnabled(enabled: boolean): Promise<TypingStatus> {
  if (isTauri()) return invoke<TypingStatus>('typing_set_enabled', { enabled });
  return { enabled, active: false };
}
export async function setTypingActive(active: boolean): Promise<void> {
  if (isTauri()) await invoke('typing_set_active', { active });
}
export interface TypingMilestonePayload {
  count: number;
  rhythm: 'idle' | 'steady' | 'brisk';
  volume: 'calm' | 'some' | 'swell';
  bloom: boolean;
}
export async function onTypingMilestone(callback: (payload: TypingMilestonePayload) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<TypingMilestonePayload>('typing-milestone', event => callback(event.payload));
  const handler = (event: Event) => callback((event as CustomEvent<TypingMilestonePayload>).detail ?? { count: 1, rhythm: 'steady', volume: 'some', bloom: false });
  window.addEventListener('lantern-typing-milestone', handler);
  return () => window.removeEventListener('lantern-typing-milestone', handler);
}
export async function onProgress(callback: (p: TransferProgress) => void): Promise<UnlistenFn> {
  return isTauri() ? listen<TransferProgress>('porter-progress', event => callback(event.payload)) : async () => {};
}
/** "files" when the system pasteboard currently holds file URLs, "other" otherwise. */
export async function clipboardKind(): Promise<'files' | 'other'> {
  if (!isTauri()) return 'other';
  return invoke<'files' | 'other'>('clipboard_kind');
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
/** Copy staged files as real system files, preserving extensions. */
export async function copyShelfFiles(ids: number[]): Promise<void> {
  if (isTauri()) { await invoke('porter_copy', { ids }); return; }
  throw new Error('浏览器预览无法发布文件到系统剪贴板，请使用桌面版。');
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
const previewWeatherKind = (): WeatherState['kind'] => {
  const value = new URLSearchParams(location.search).get('weather');
  return value === 'clear' || value === 'cloudy' || value === 'rain' || value === 'fog' || value === 'snow' || value === 'wind' || value === 'storm' ? value : 'unknown';
};
/** Coarse city-level place from the caller's public IP (desktop only; preview returns a demo place). */
export async function weatherLocateIp(): Promise<WeatherPlace> {
  if (isTauri()) return invoke<WeatherPlace>('weather_locate_ip');
  return { name: '杭州', admin1: '浙江', country: '中国', latitude: 30.25, longitude: 120.17 };
}
export async function weatherGeocode(query: string): Promise<WeatherPlace[]> {
  if (isTauri()) return invoke<WeatherPlace[]>('weather_geocode', { query });
  const name = query.trim() || '预览城市';
  return [
    { name, admin1: '演示省', country: '中国', latitude: 30.25, longitude: 120.17 },
    { name, admin1: '演示市', country: '中国', latitude: 39.9, longitude: 116.4 },
  ];
}
export async function weatherSetPlace(place: WeatherPlace): Promise<WeatherState> {
  if (isTauri()) return invoke<WeatherState>('weather_set_place', { place });
  const kind = previewWeatherKind() === 'unknown' ? 'rain' : previewWeatherKind();
  return { kind, intensity: 0.8, isDay: true, temperatureC: 22, place, fetchedAtSecs: Math.floor(Date.now() / 1000) };
}
export async function weatherState(): Promise<WeatherState> {
  if (isTauri()) return invoke<WeatherState>('weather_state');
  const kind = previewWeatherKind();
  return kind === 'unknown'
    ? { kind: 'unknown', intensity: 0, isDay: true, temperatureC: null, place: null, fetchedAtSecs: 0 }
    : { kind, intensity: 0.8, isDay: true, temperatureC: 22, place: null, fetchedAtSecs: Math.floor(Date.now() / 1000) };
}

/** Keep the native instant-drag monitor in sync with the pointer's hover target. */
export async function armTankDrag(allowed: boolean): Promise<void> {
  if (isTauri()) await invoke('arm_tank_drag', { allowed });
}
/** Non-macOS drag fallback; macOS starts the drag synchronously in the native monitor. */
export async function beginTankDrag(): Promise<void> {
  if (isTauri()) await invoke('begin_tank_drag');
}
export interface TankDragRegion { x: number; y: number; width: number; height: number }
/** Sync the native macOS drag hit-test with the real DOM affordances. */
export async function setTankDragRegions(regions: TankDragRegion[]): Promise<void> {
  if (isTauri()) await invoke('set_tank_drag_regions', { regions });
}
export async function windowAction(action: 'minimize' | 'close' | 'drag' | 'openSettings' | 'openClient'): Promise<void> {
  if (!isTauri()) {
    if (action === 'openClient') window.open('?view=client', '_blank');
    return;
  }
  if (action === 'openClient') { await invoke('open_client_window'); return; }
  const current = getCurrentWindow();
  if (action === 'drag') { await current.startDragging(); return; }
  if (action === 'minimize') { await current.minimize(); return; }
  if (action === 'close') {
    if (current.label === 'settings' || current.label === 'species' || current.label === 'client') { await current.close(); return; }
    const settings = (await getAllWindows()).find(w => w.label === 'settings');
    if (settings && await settings.isVisible()) { await settings.setFocus(); return; }
    await current.close();
  }
  if (action === 'openSettings') {
    const settings = (await getAllWindows()).find(w => w.label === 'settings');
    if (settings) { if (await settings.isMinimized()) await settings.unminimize(); await settings.show(); await settings.setFocus(); }
  }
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

/* ---- Magic conch: local credential status and official OpenAI Responses API ---- */

export const DEFAULT_CONCH_BASE_URL = 'https://api.openai.com/v1';
export const CONCH_INPUT_LIMIT = 500;
export const CONCH_MAX_IMAGES = 3;
const conchPreview = () => new URLSearchParams(location.search).get('conchDemo') === '1';
export const conchDemoMode = () => !isTauri() && conchPreview();
export const CONCH_DEFAULT_MAX_TOKENS = 2048;
export function mockConchStatus(): ConchStatus {
  return conchPreview()
    ? { configured: true, baseUrl: DEFAULT_CONCH_BASE_URL, model: '演示模型', maxTokens: CONCH_DEFAULT_MAX_TOKENS, temperature: null, state: 'connected', note: '浏览器预览为演示状态' }
    : { configured: false, baseUrl: null, model: null, maxTokens: CONCH_DEFAULT_MAX_TOKENS, temperature: null, state: 'unconfigured', note: null };
}
export async function getConchStatus(): Promise<ConchStatus> {
  return isTauri() ? invoke<ConchStatus>('conch_status') : mockConchStatus();
}
export async function fetchConchModels(baseUrl: string, apiKey: string): Promise<string[]> {
  if (!isTauri()) throw { code: 'demo-only', message: '浏览器预览不接收真实密钥，也不直连外部服务。' } as ConchFailure;
  return invoke<string[]>('conch_models', { baseUrl, apiKey });
}
export async function saveConchConfig(baseUrl: string, apiKey: string, model: string, maxTokens: number, temperature: number | null): Promise<ConchStatus> {
  if (!isTauri()) throw { code: 'demo-only', message: '浏览器预览不保存真实密钥；请在桌面版里配置。' } as ConchFailure;
  return invoke<ConchStatus>('conch_save_config', { baseUrl, apiKey, model, maxTokens, temperature });
}
export async function removeConchConfig(): Promise<ConchStatus> {
  if (!isTauri()) return mockConchStatus();
  return invoke<ConchStatus>('conch_remove_config');
}
export async function askConch(messages: ConchMessage[]): Promise<ConchAnswer> {
  if (conchDemoMode()) {
    await new Promise(resolve => setTimeout(resolve, 420));
    const last = messages[messages.length - 1];
    const text = last?.text.trim() ?? '';
    const images = last?.images?.length ?? 0;
    const subject = [text.slice(0, 24) + (text.length > 24 ? '…' : ''), images ? `${images} 张图片` : ''].filter(Boolean).join(' 与 ');
    return { text: `这是一句演示回话：关于「${subject || '这张图'}」，潮水先替你留一点安静。桌面版连上你填写的服务后，我才会真的开口。`, truncated: false };
  }
  return invoke<ConchAnswer>('conch_ask', { messages });
}
export async function fishWhisperModel(facts: FishWhisperModelFacts): Promise<ConchAnswer> {
  if (!isTauri()) throw { code: 'demo-local-fallback', message: '浏览器预览只使用本地鱼语。' } as ConchFailure;
  return invoke<ConchAnswer>('fish_whisper_model', { facts });
}
export async function cancelConch(): Promise<void> {
  if (isTauri()) await invoke('conch_cancel');
}
export async function openConchWindow(): Promise<void> {
  if (isTauri()) { await invoke('conch_open'); return; }
  window.dispatchEvent(new CustomEvent('lantern-conch-preview-open'));
}
export async function hideConchWindow(): Promise<void> {
  if (isTauri()) await invoke('conch_hide');
}
export async function openSettingsSection(section: string): Promise<void> {
  if (isTauri()) { await invoke('open_settings_section', { section }); return; }
  window.dispatchEvent(new CustomEvent('lantern-settings-section', { detail: section }));
}
export async function openTankMixer(): Promise<void> {
  if (isTauri()) { await invoke('open_tank_mixer'); return; }
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('lantern-tide-events');
    channel.postMessage({ type: 'open-tank-mixer' }); channel.close();
  }
  window.dispatchEvent(new CustomEvent('lantern-open-tank-mixer'));
}
export async function onOpenTankMixer(callback: () => void): Promise<UnlistenFn> {
  if (isTauri()) return listen('open-tank-mixer', () => callback());
  window.addEventListener('lantern-open-tank-mixer', callback);
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lantern-tide-events') : null;
  channel?.addEventListener('message', event => { if ((event.data as { type?: string })?.type === 'open-tank-mixer') callback(); });
  return () => { window.removeEventListener('lantern-open-tank-mixer', callback); channel?.close(); };
}
export async function onConchFocus(callback: () => void): Promise<UnlistenFn> {
  if (isTauri()) return listen('conch-focus', () => callback());
  const handler = () => callback();
  window.addEventListener('lantern-conch-focus', handler);
  return () => window.removeEventListener('lantern-conch-focus', handler);
}
export async function onConchClosed(callback: () => void): Promise<UnlistenFn> {
  if (isTauri()) return listen('conch-closed', () => callback());
  const handler = () => callback();
  window.addEventListener('lantern-conch-closed', handler);
  return () => window.removeEventListener('lantern-conch-closed', handler);
}
export async function onConchStatusChanged(callback: (status: ConchStatus) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<ConchStatus>('conch-status', event => callback(event.payload));
  const handler = (event: Event) => callback((event as CustomEvent<ConchStatus>).detail);
  window.addEventListener('lantern-conch-status', handler);
  return () => window.removeEventListener('lantern-conch-status', handler);
}
export async function onConchBusy(callback: (busy: boolean) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<boolean>('conch-busy', event => callback(event.payload));
  const handler = (event: Event) => callback((event as CustomEvent<boolean>).detail);
  window.addEventListener('lantern-conch-busy', handler);
  return () => window.removeEventListener('lantern-conch-busy', handler);
}
export async function onSettingsSection(callback: (section: string) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<string>('settings-section', event => callback(event.payload));
  const handler = (event: Event) => callback((event as CustomEvent<string>).detail);
  window.addEventListener('lantern-settings-section', handler);
  return () => window.removeEventListener('lantern-settings-section', handler);
}

/* ---- Species codex: shared persistent state and optimistic retries ---- */

const CODEX_KEY = 'lantern-tide-codex-v1';
let mockCodex: CodexState | null = null;
let catalogSeeded = false;

async function seedSpeciesCatalog(): Promise<void> {
  if (!isTauri() || catalogSeeded) return;
  try { await invoke('species_catalog_seed', { json: JSON.stringify(SYSTEM_SPECIES) }); catalogSeeded = true; }
  catch { /* the bundled definitions remain usable even when a migration is temporarily unavailable */ }
}

async function hasPersistedSettings(): Promise<boolean> {
  if (isTauri()) {
    try { const store = await load('aquarium.json', { autoSave: false }); return (await store.get<unknown>('settings')) !== undefined; }
    catch { return false; }
  }
  try { return localStorage.getItem('lantern-tide-settings') !== null; } catch { return false; }
}

function parseCodex(text: string): CodexState | null {
  try {
    const value = JSON.parse(text) as CodexState;
    if (!value || value.schemaVersion !== 1 || !Array.isArray(value.creatures) || !Array.isArray(value.customSpecies)) return null;
    return normalizeCodexState(value);
  } catch { return null; }
}

async function bootstrapCodex(): Promise<CodexState> {
  const [settings, koi, companion, legacy] = await Promise.all([readSettings(), koiState(), companionState(), hasPersistedSettings()]);
  if (legacy) return migrateLegacy({ selection: settings.tankResidents, koiSeconds: koi.seconds, dragonUnlocked: koi.unlocked, openDays: companion.openDays, totalOpenSeconds: companion.runSeconds });
  return markFirstLaunch(emptyState(), new Date().toISOString(), Math.max(1, companion.openDays)).state;
}

/** Load the shared codex, seeding a new tank or migrating v0.2 access exactly once. */
export async function loadCodex(): Promise<CodexState> {
  if (isTauri()) {
    const raw = await invoke<string | null>('codex_state');
    const parsed = raw ? parseCodex(raw) : null;
    if (parsed) { void seedSpeciesCatalog(); return parsed; }
    const seeded = await bootstrapCodex();
    try { await saveCodex(seeded, 0); } catch (e) { reportUiIssue('settings', e); }
    void seedSpeciesCatalog();
    return seeded;
  }
  if (!mockCodex) {
    try { mockCodex = parseCodex(localStorage.getItem(CODEX_KEY) ?? ''); } catch { mockCodex = null; }
  }
  if (mockCodex) return JSON.parse(JSON.stringify(mockCodex)) as CodexState;
  mockCodex = await bootstrapCodex();
  try { localStorage.setItem(CODEX_KEY, JSON.stringify(mockCodex)); } catch { /* preview storage can be denied */ }
  return JSON.parse(JSON.stringify(mockCodex)) as CodexState;
}

async function saveCodex(state: CodexState, expectedRevision: number): Promise<CodexState> {
  // Every reducer may add fields without remembering the transport revision; normalize it here.
  const next = { ...state, revision: expectedRevision + 1 };
  if (isTauri()) {
    const text = JSON.stringify(next);
    const revision = await invoke<number>('codex_save', { json: text, expectedRevision });
    return { ...next, revision };
  }
  if (!mockCodex) mockCodex = await loadCodex();
  if (mockCodex.revision !== expectedRevision) throw new Error('物种志已在另一个窗口更新');
  mockCodex = JSON.parse(JSON.stringify(next)) as CodexState;
  try { localStorage.setItem(CODEX_KEY, JSON.stringify(mockCodex)); } catch { /* storage denied */ }
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('lantern-tide-events');
    channel.postMessage({ type: 'codex-changed', revision: next.revision });
    channel.close();
  } else window.dispatchEvent(new CustomEvent('lantern-codex-changed', { detail: next.revision }));
  return next;
}

/** Reload on a harmless optimistic conflict and reapply the reducer to the newest canonical state. */
export async function mutateCodex<T>(reducer: (state: CodexState) => { state: CodexState; result: T; changed?: boolean }): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await loadCodex();
    const outcome = reducer(current);
    if (outcome.changed === false) return outcome.result;
    try { await saveCodex(outcome.state, current.revision); return outcome.result; }
    catch (error) {
      const text = String(error);
      if (!text.includes('另一个窗口') && !text.includes('另一个窗口更新')) throw error;
    }
  }
  throw new Error('物种志连续发生同步冲突，请稍后再试。');
}

export async function openSpeciesWindow(): Promise<void> {
  if (isTauri()) { await invoke('open_species_window'); return; }
  window.dispatchEvent(new CustomEvent('lantern-species-preview-open'));
}

export async function onCodexChanged(callback: (revision: number) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<number>('codex-changed', event => callback(event.payload));
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lantern-tide-events') : null;
  const onMessage = (event: MessageEvent) => { if (event.data?.type === 'codex-changed') callback(Number(event.data.revision) || 0); };
  const onLocal = (event: Event) => callback(Number((event as CustomEvent).detail) || 0);
  channel?.addEventListener('message', onMessage);
  window.addEventListener('lantern-codex-changed', onLocal);
  return () => { channel?.removeEventListener('message', onMessage); channel?.close(); window.removeEventListener('lantern-codex-changed', onLocal); };
}

/** Advance all active residents from the tank's one shared open-tank clock. */
export async function advanceCodexOpen(seconds: number, _day: string, openDays: number, koiSeconds?: number): Promise<string[]> {
  const value = Math.max(0, Math.floor(seconds));
  if (!value) return [];
  return mutateCodex(state => {
    const result = advanceOpenTime(state, value, new Date(), openDays, koiSeconds);
    return { state: result.state, result: result.newlyUnlocked.map(item => item.id), changed: result.state !== state };
  });
}

export async function recordCodexCare(kind: CareEventKind, openDays?: number): Promise<string[]> {
  return mutateCodex(state => {
    const result = recordCare(state, kind, new Date(), { openDays });
    return { state: result.state, result: result.newlyUnlocked.map(item => item.id), changed: result.state !== state };
  });
}

/** Test/preview only: clear browser-preview state without touching any native database. */
export async function resetPreviewCodex(): Promise<void> {
  if (isTauri()) throw new Error('桌面版不提供清空物种志的预览命令');
  mockCodex = null;
  try { localStorage.removeItem(CODEX_KEY); } catch { /* ignore */ }
}

/** Optional M3 concept generation: only runs after an explicit user click. */
export async function generateSpeciesConcept(prompt: string, model: string): Promise<string[]> {
  if (!isTauri()) throw new Error('浏览器预览不直连外部图像模型；请在桌面版配置服务后使用。');
  return invoke<string[]>('species_generate_image', { prompt, model });
}

export interface EvolutionCinematicEvent {
  id: string;
  name: string;
  fromName: string;
  toName: string;
  index: number;
  total: number;
}

/** Broadcast one ordered evolution beat to the tank window. */
export async function broadcastEvolutionCinematic(event: EvolutionCinematicEvent): Promise<void> {
  if (isTauri()) { await invoke('evolution_broadcast', { payload: event }); return; }
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('lantern-tide-events'); channel.postMessage({ type: 'evolution-cinematic', event }); channel.close();
  } else window.dispatchEvent(new CustomEvent('lantern-evolution-cinematic', { detail: event }));
}

export async function onEvolutionCinematic(callback: (event: EvolutionCinematicEvent) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<EvolutionCinematicEvent>('evolution-cinematic', event => callback(event.payload));
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lantern-tide-events') : null;
  const onMessage = (message: MessageEvent) => { if (message.data?.type === 'evolution-cinematic') callback(message.data.event as EvolutionCinematicEvent); };
  const onLocal = (event: Event) => callback((event as CustomEvent<EvolutionCinematicEvent>).detail);
  channel?.addEventListener('message', onMessage); window.addEventListener('lantern-evolution-cinematic', onLocal);
  return () => { channel?.removeEventListener('message', onMessage); channel?.close(); window.removeEventListener('lantern-evolution-cinematic', onLocal); };
}

/* ---- Local scenery schemes ---- */

const SCENERY_KEY = 'lantern-tide-scenery-v1';
let mockScenery: SceneryWorkspace | null = null;

export async function loadSceneryWorkspace(): Promise<SceneryWorkspace> {
  if (isTauri()) {
    const raw = await invoke<string | null>('scenery_workspace');
    if (raw) { try { return normalizeSceneryWorkspace(JSON.parse(raw)); } catch { /* fall through to defaults */ } }
    return { ...defaultSceneryWorkspace(), revision: 0 };
  }
  if (!mockScenery) { try { mockScenery = normalizeSceneryWorkspace(JSON.parse(localStorage.getItem(SCENERY_KEY) ?? 'null')); } catch { mockScenery = null; } }
  if (!mockScenery) { mockScenery = defaultSceneryWorkspace(); try { localStorage.setItem(SCENERY_KEY, JSON.stringify(mockScenery)); } catch { /* preview only */ } }
  return JSON.parse(JSON.stringify(mockScenery)) as SceneryWorkspace;
}

export async function saveSceneryWorkspace(workspace: SceneryWorkspace): Promise<SceneryWorkspace> {
  const expected = Math.max(0, workspace.revision);
  const next = { ...workspace, revision: expected + 1 };
  if (isTauri()) {
    const revision = await invoke<number>('scenery_workspace_save', { json: JSON.stringify(next), expectedRevision: expected });
    return { ...next, revision };
  }
  const current = await loadSceneryWorkspace();
  if (current.revision !== expected) throw new Error('造景方案已在另一个窗口更新');
  mockScenery = JSON.parse(JSON.stringify(next)) as SceneryWorkspace;
  try { localStorage.setItem(SCENERY_KEY, JSON.stringify(mockScenery)); } catch { /* preview only */ }
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('lantern-tide-events'); channel.postMessage({ type: 'scenery-changed', revision: next.revision }); channel.close();
  } else window.dispatchEvent(new CustomEvent('lantern-scenery-changed', { detail: next.revision }));
  return next;
}

export async function onSceneryChanged(callback: (revision: number) => void): Promise<UnlistenFn> {
  if (isTauri()) return listen<number>('scenery-changed', event => callback(event.payload));
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lantern-tide-events') : null;
  const onMessage = (event: MessageEvent) => { if (event.data?.type === 'scenery-changed') callback(Number(event.data.revision) || 0); };
  const onLocal = (event: Event) => callback(Number((event as CustomEvent).detail) || 0);
  channel?.addEventListener('message', onMessage); window.addEventListener('lantern-scenery-changed', onLocal);
  return () => { channel?.removeEventListener('message', onMessage); channel?.close(); window.removeEventListener('lantern-scenery-changed', onLocal); };
}
