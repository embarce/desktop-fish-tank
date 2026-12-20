/** UI-facing models. Backend models mirror these across serde camelCase. */
export type MetricKey = 'cpu' | 'memory' | 'disk' | 'battery';
export interface MetricReading { value: number | null; known: boolean; }
export interface Platform { os: string; capabilities: string[]; }
export interface Snapshot {
  revision: number; sampledAt: string;
  cpuPercent: number | null; memoryPercent: number | null; diskFreePercent: number | null;
  batteryPercent: number | null; charging: boolean | null; focusMinutes: number;
  platform: Platform; errors: string[];
}
export type Stress = 'calm' | 'busy' | 'surge';
export interface Tide { stress: Stress; cpu: number; memory: number; notice: string; }
export type FileCategory = 'image' | 'document' | 'folder' | 'archive' | 'audio' | 'video' | 'other';
export type ShelfOrigin = 'bulk' | 'single' | 'bookmark';
export interface ShelvedFile { id: number; name: string; category: FileCategory; size: number | null; origin: ShelfOrigin; needsPermission: boolean; }
export interface ShelfUpdate { shelf: ShelvedFile[]; skipped: number; }
export interface TransferProgress { id: number; done: number; total: number; state: 'ready' | 'copying' | 'done' | 'error' | 'cancelled'; }
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'wind' | 'storm';
export interface Environment { weather: WeatherKind | null; hint: string | null; updatedAt: string; }
export type Mode = 'float' | 'shelved';
export interface Settings {
  sound: boolean; ambient: boolean; reducedMotion: boolean; autoWeather: boolean;
  weather: WeatherKind | null; forecastCity: string; contextHint: boolean; wear: boolean; keepAwake: boolean; autoStart: boolean;
  /** Tank window size as a multiple of its full 646×553 layout. Clamped natively to 0.35–1. */
  tankScale: number;
}
export type Layer = 'normal' | 'floating' | 'surfaces' | 'unknown';
export interface LayerState { effective: Layer; requested: boolean; detail: 'app' | 'dock' | 'unsupported' | 'error'; }
