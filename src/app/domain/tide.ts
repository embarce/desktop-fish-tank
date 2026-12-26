import type { MetricKey, Mode, Snapshot, Stress, Tide } from './model';

/** An absent or bad reading never turns into a fault or a zero. */
export function finitePercent(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
}
export function reading(snapshot: Snapshot, key: MetricKey): number | null {
  const raw = key === 'cpu' ? snapshot.cpuPercent : key === 'memory' ? snapshot.memoryPercent
    : key === 'disk' ? snapshot.diskFreePercent : snapshot.batteryPercent;
  if (snapshot.errors.includes(key) && raw === null) return null;
  return finitePercent(raw);
}
export function tide(snapshot: Snapshot): Tide {
  const cpu = reading(snapshot, 'cpu') ?? 0;
  const memory = reading(snapshot, 'memory') ?? 0;
  const stress: Stress = cpu >= 85 || memory >= 90 ? 'surge' : cpu >= 65 || memory >= 75 ? 'busy' : 'calm';
  // CPU only describes flow; warmth now comes solely from real temperature or OS thermal state.
  const notice = stress === 'surge' ? '潮水有点急，大家先靠礁石稳一稳。'
    : stress === 'busy' ? '水流轻快，鱼也跟着忙了一圈。' : '潮水很轻，鱼在这儿慢慢逛。';
  return { stress, cpu, memory, notice };
}
export function fixed(size: number): string {
  if (!Number.isFinite(size) || size < 0) return '—';
  if (size < 1024) return `${size} B`;
  return size < 1048576 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1048576).toFixed(1)} MB`;
}
export function faceFor(stress: Stress): 'calm' | 'busy' | 'surge' { return stress; }
export function blankSnapshot(): Snapshot {
  return { revision: 0, sampledAt: '', cpuPercent: null, gpuPercent: null,
    networkDownBps: null, networkUpBps: null, memoryPercent: null, diskFreePercent: null,
    batteryPercent: null, charging: null, deviceTempC: null, thermalState: null, fanRpmPercent: null,
    focusMinutes: 0, platform: { os: 'web', capabilities: [] }, errors: [] };
}
export function nextMode(mode: Mode): Mode { return mode === 'float' ? 'shelved' : 'float'; }
export function shelfCapacity(rows: number): number { return Math.min(24, rows >= 5 ? 4 : 3); }

/** Native and CSS window size stay a square matching the chosen preset; the
 * tray uses its compact size without changing the user's aquarium choice. */
export function viewScale(mode: Mode, tankScale: number, shelfScale: number): number {
  return mode === 'shelved' ? shelfScale : tankScale;
}
