/** UI-facing models. Backend models mirror these across serde camelCase. */
import type { SoundMix } from './sound';
export type MetricKey = 'cpu' | 'memory' | 'disk' | 'battery';
export interface MetricReading { value: number | null; known: boolean; }
export interface Platform { os: string; capabilities: string[]; }
export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';
export interface Snapshot {
  revision: number; sampledAt: string;
  cpuPercent: number | null; gpuPercent: number | null;
  networkDownBps: number | null; networkUpBps: number | null;
  memoryPercent: number | null; diskFreePercent: number | null;
  batteryPercent: number | null; charging: boolean | null; focusMinutes: number;
  /** Highest trusted CPU/SoC package or core reading in °C; null when unavailable. */
  deviceTempC?: number | null;
  /** Public OS thermal-pressure level; null when the platform has no interface or sampling failed. */
  thermalState?: ThermalState | null;
  /** Optional P1 fan speed as a percentage of the device's trusted maximum. */
  fanRpmPercent?: number | null;
  platform: Platform; errors: string[];
}
export type Stress = 'calm' | 'busy' | 'surge';
export interface Tide { stress: Stress; cpu: number; memory: number; notice: string; }
export type FileCategory = 'image' | 'document' | 'folder' | 'archive' | 'audio' | 'video' | 'other';
export type ShelfOrigin = 'bulk' | 'single' | 'bookmark';
export interface ShelvedFile { id: number; name: string; category: FileCategory; size: number | null; origin: ShelfOrigin; needsPermission: boolean; }
export interface ShelfUpdate { shelf: ShelvedFile[]; skipped: number; }
export interface TransferProgress { id: number; done: number; total: number; state: 'ready' | 'copying' | 'done' | 'error' | 'cancelled'; }
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'wind' | 'storm' | 'unknown';
export interface WeatherPlace { name: string; admin1: string; country: string; latitude: number; longitude: number; }
/** Normalised weather reading from the native layer (cached locally; older than 6 h counts as unknown). */
export interface WeatherState {
  kind: WeatherKind; intensity: number; isDay: boolean;
  temperatureC: number | null; place: WeatherPlace | null; fetchedAtSecs: number;
}
export interface Environment { weather: WeatherKind | null; hint: string | null; updatedAt: string; }
export type Mode = 'float' | 'shelved';
/** How lively the pointer interactions are. 'quiet' keeps only looking up and the lamp. */
export type InteractionIntensity = 'quiet' | 'standard' | 'active';
/** Where the weather place came from: IP coarse lookup / manual search / authorized precise location. */
export type LocationSource = 'ip' | 'manual' | 'precise';
export type LanguagePreference = 'system' | 'zh-CN' | 'en';
export type ResolvedLocale = 'zh-CN' | 'en';
/** Resident species available for the tank, grouped for the settings picker. The dragon-seed koi is the
 *  one resident that can ascend; the guardian dragon is selectable once a koi has unlocked it (at most one per tank). */
export const RESIDENT_CATEGORIES = ['fish', 'turtle', 'octopus', 'swimmer', 'koi', 'dragon'] as const;
export type ResidentCategory = typeof RESIDENT_CATEGORIES[number];
export const RESIDENT_SPECIES = [
  'clown', 'tangblue', 'tangyellow', 'puffer', 'angel',
  'turtle-green', 'turtle-amber',
  'octo-coral', 'octo-violet', 'octo-jade',
  'swimmer-blue', 'swimmer-sun', 'swimmer-rose', 'swimmer-whale',
  'koi',
  'dragon',
] as const;
export type ResidentSpecies = typeof RESIDENT_SPECIES[number];
export interface SpeciesGroup { category: ResidentCategory; label: string; caption: string; species: readonly ResidentSpecies[]; }
export const SPECIES_GROUPS: readonly SpeciesGroup[] = [
  { category: 'fish', label: '鱼', caption: 'FISH', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel'] },
  { category: 'turtle', label: '海龟', caption: 'TURTLE', species: ['turtle-green', 'turtle-amber'] },
  { category: 'octopus', label: '章鱼', caption: 'OCTOPUS', species: ['octo-coral', 'octo-violet', 'octo-jade'] },
  { category: 'swimmer', label: '泳者', caption: 'SWIMMER', species: ['swimmer-blue', 'swimmer-sun', 'swimmer-rose', 'swimmer-whale'] },
  { category: 'koi', label: '龙种', caption: 'DRAGON SEED', species: ['koi'] },
  { category: 'dragon', label: '守护龙', caption: 'DRAGON', species: ['dragon'] },
];
/** 单条 = one resident; 多条 = a school of one species (single species) or several species (mixed, with an optional single dragon). */
export type ResidentMode = 'single' | 'school';
/** The koi is the one extra resident that does not count toward the mixed cap. */
export const MAX_MIXED_SPECIES = 6;
export const SCHOOL_SIZE = 4;
export const MIXED_SCHOOL_SIZE = 6;
export interface ResidentSelection { mode: ResidentMode; species: ResidentSpecies[]; }
/** Default six-fish reef school (clown ×2, blue tang, yellow tang, puffer, angelfish). */
export const DEFAULT_FISH_ROSTER: readonly ResidentSpecies[] = ['clown', 'clown', 'tangblue', 'tangyellow', 'puffer', 'angel'];
/** Default full roster: the six-fish school plus the dragon-seed koi. */
export const DEFAULT_RESIDENT_ROSTER: readonly ResidentSpecies[] = [...DEFAULT_FISH_ROSTER, 'koi'];
/** Default selection: five fish species plus the koi. The guardian dragon starts locked. */
export const DEFAULT_RESIDENT_SELECTION: ResidentSelection = { mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'koi'] };
const isResidentSpecies = (value: unknown): value is ResidentSpecies =>
  typeof value === 'string' && (RESIDENT_SPECIES as readonly string[]).includes(value);
export function clampResidentSelection(value: unknown): ResidentSelection {
  const raw = (value && typeof value === 'object' ? value : {}) as { mode?: unknown; species?: unknown };
  const species: ResidentSpecies[] = [];
  if (Array.isArray(raw.species)) {
    for (const entry of raw.species) if (isResidentSpecies(entry) && !species.includes(entry)) species.push(entry);
  }
  if (!species.length) return { mode: 'school', species: [...DEFAULT_RESIDENT_SELECTION.species] };
  if (raw.mode === 'single') return { mode: 'single', species: [species[0]!] };
  const koi = species.includes('koi');
  return { mode: 'school', species: [...species.filter(kind => kind !== 'koi').slice(0, MAX_MIXED_SPECIES), ...(koi ? ['koi' as const] : [])] };
}
/** Stable identity of a selection, for change detection and persisted previews. */
export function residentSelectionKey(selection: ResidentSelection): string {
  const sel = clampResidentSelection(selection);
  return `${sel.mode}:${sel.species.join(',')}`;
}
/** Migrates the legacy `tankTheme` presets (and missing values) into the new selection model.
 *  `dragon` mirrors the old boolean switch: false leaves the guardian dragon out of the selection. */
export function residentSelectionFromTheme(value: unknown, dragon = true): ResidentSelection {
  let kinds: ResidentSpecies[];
  switch (value) {
    case 'turtle': kinds = ['turtle-green', 'turtle-amber']; break;
    case 'octopus': kinds = ['octo-coral', 'octo-violet', 'octo-jade']; break;
    case 'swimmer': kinds = ['swimmer-blue', 'swimmer-sun', 'swimmer-rose']; break;
    default: kinds = ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel'];
  }
  return { mode: 'school', species: dragon ? [...kinds, 'dragon'] : kinds };
}
/** Complete species rosters when a whole group is chosen, keeping the original reef compositions. */
const CURATED_ROSTERS: readonly (readonly ResidentSpecies[])[] = [
  DEFAULT_FISH_ROSTER,
  ['turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber'],
  ['octo-coral', 'octo-coral', 'octo-violet', 'octo-jade'],
  ['swimmer-blue', 'swimmer-blue', 'swimmer-sun', 'swimmer-rose'],
];
function sameSpeciesSet(a: readonly ResidentSpecies[], b: readonly ResidentSpecies[]): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every(kind => set.has(kind));
}
/** Expands a user selection into the concrete row of residents. The koi and the guardian dragon are at most
 *  one each, and a school that includes them adds them after the fish/school counts. The dragon only joins
 *  when `unlocked` (a koi has ascended); a locked dragon is ignored. */
export function residentRoster(selection: ResidentSelection, unlocked = true): ResidentSpecies[] {
  const sel = clampResidentSelection(selection);
  // A lone dragon is still a single resident; a locked one falls back to the default tank.
  if (sel.mode === 'single') return sel.species[0] === 'dragon' && !unlocked ? [...DEFAULT_RESIDENT_ROSTER] : [sel.species[0]!];
  const hasKoi = sel.species.includes('koi');
  const hasDragon = unlocked && sel.species.includes('dragon');
  const kinds = sel.species.filter(kind => kind !== 'dragon' && kind !== 'koi');
  const roster: ResidentSpecies[] = [];
  if (kinds.length) {
    const curated = CURATED_ROSTERS.find(preset => sameSpeciesSet(preset, kinds));
    if (curated) {
      roster.push(...curated);
    } else if (kinds.length === 1) {
      for (let i = 0; i < SCHOOL_SIZE; i++) roster.push(kinds[0]!);
    } else {
      const base = Math.floor(MIXED_SCHOOL_SIZE / kinds.length);
      let extra = MIXED_SCHOOL_SIZE % kinds.length;
      for (const kind of kinds) {
        const count = base + (extra > 0 ? 1 : 0);
        if (extra > 0) extra--;
        for (let i = 0; i < count; i++) roster.push(kind);
      }
    }
  } else if (!hasKoi && !hasDragon) {
    roster.push(...DEFAULT_FISH_ROSTER);
  }
  if (hasKoi) roster.push('koi');
  if (hasDragon) roster.push('dragon');
  return roster;
}
export interface Settings {
  sound: boolean; ambient: boolean; reducedMotion: boolean; autoWeather: boolean;
  weather: WeatherKind | null; forecastCity: string; contextHint: boolean; wear: boolean; keepAwake: boolean; autoStart: boolean;
  /** When false, hardware readings still show in settings but the tank stays calm. */
  hardwareMapping: boolean;
  /** Tank window size as a multiple of its full 640×560 layout (0.5 desktop pet or 1 standard). */
  tankScale: number;
  /** Whether the right-hand care rail is folded away to leave the water unobstructed. */
  railCollapsed: boolean;
  /** Whether a subtle pale-blue water wash and slow current are painted over the transparent tank. */
  showWater: boolean;
  /** Whether the bitmap clock and the time in the status line are shown. */
  showClock: boolean;
  /** Whether the night lamp lights up from 21:00 and fades out by 06:00. Purely visual: residents stay awake. */
  nightLamp: boolean;
  /** Pointer-play liveliness: quiet / standard / active. */
  interactionIntensity: InteractionIntensity;
  /** Local tank rapport behaviour: closer fish as you feed / greet / invite them. Never shown as progress. */
  rapportBehavior: boolean;
  /** Use an IP-based city lookup (ipwho.is / ipinfo.io) when no place is known yet. City-level only; sends the IP to that service. */
  autoLocateIp: boolean;
  /** Which way the current weather place was chosen; display + avoids re-locating over a manual/precise choice. */
  locationSource: LocationSource;
  /** Whether the top-right toolbar (rail toggle + drag grip) is hidden until the pointer reaches its corner. */
  topBarHidden: boolean;
  /** UI language preference. `system` follows the OS preferred-language list. */
  language: LanguagePreference;
  /** Local five-track Tide Audio mix; never synced. */
  soundMix: SoundMix;
  clipboardQuick: boolean;
  typingCompanion: boolean;
  /** Daily fish whispers: local sentence, optionally polished by a coarse-fact-only model path. */
  fishWhisper: boolean;
  fishWhisperModel: boolean;
  /** Who lives in the tank: one resident or a school, single species or mixed, with the guardian dragon 阿曜 as an optional species. */
  tankResidents: ResidentSelection;
}
/** The dragon-seed koi's progress and whether a koi has ever ascended (the guardian dragon's lock). */
export interface KoiState { seconds: number; unlocked: boolean; }
export type Layer = 'normal' | 'floating' | 'surfaces' | 'unknown';
export interface LayerState { effective: Layer; requested: boolean; detail: 'app' | 'dock' | 'unsupported' | 'error'; }
/** One persisted system sample from the local SQLite history. */
export interface MetricPoint { sampledAt: string; cpuPercent: number | null; memoryPercent: number | null; diskFreePercent: number | null; }
/** Clipboard history rows carry a bounded preview; full text stays in SQLite. */
export interface ClipboardEntry { id: number; preview: string; byteLen: number; createdAt: string; }
export interface ClipboardState { paused: boolean; count: number; watching: boolean; }
export type PurgeOutcome = 'completed' | 'permission-denied' | 'unavailable' | 'failed' | 'timed-out';
export interface MemoryRelief { beforeAvailableBytes: number | null; afterAvailableBytes: number | null; releasedBytes: number | null; processReleasedBytes: number; purge: PurgeOutcome; }
export interface DbStats { dbBytes: number; metricsRows: number; clipboardRows: number; shelfRows: number; }

/** Local-only conch state; never carries a key or a key suffix. */
export interface ConchStatus {
  configured: boolean;
  baseUrl: string | null;
  model: string | null;
  /** Tunable request parameters stored with the local config. */
  maxTokens: number;
  temperature: number | null;
  /** `unconfigured` | `connected` | `needs-check` — last actual verification only. */
  state: string;
  note: string | null;
}
/** One in-memory conversation turn sent to the native conch module. */
export interface ConchMessage { role: 'user' | 'conch'; text: string; images?: string[]; }
/** One conch reply; `truncated` means a length limit cut the answer short. */
export interface ConchAnswer { text: string; truncated: boolean; }
/** Redacted, actionable error from the native conch module. */
export interface ConchFailure { code: string; message: string; retryAfter?: number | null; }

