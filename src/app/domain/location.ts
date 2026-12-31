import type { LocationSource, WeatherPlace } from './model';

/** Short labels for how the current place was chosen. */
export const LOCATION_LABELS: Record<LocationSource, string> = {
  ip: 'IP 粗定位',
  manual: '手动选择',
  precise: '精确定位',
};

/** Human coordinate label, e.g. "30.25°N, 120.17°E". */
export function formatCoords(latitude: number, longitude: number): string {
  const lat = Number.isFinite(latitude) ? Math.max(-90, Math.min(90, latitude)) : 0;
  const lon = Number.isFinite(longitude) ? Math.max(-180, Math.min(180, longitude)) : 0;
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

export function validCoords(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

/** Build a weather place from authorized precise coordinates; the coordinate label rides in `admin1`. */
export function precisePlace(latitude: number, longitude: number): WeatherPlace {
  if (!validCoords(latitude, longitude)) throw new Error('坐标无效');
  return { name: '当前位置', admin1: formatCoords(latitude, longitude), country: '', latitude, longitude };
}

export type GeoErrorCode = 'unsupported' | 'denied' | 'unavailable' | 'timeout' | 'unknown';

export function geoErrorCode(code: number): GeoErrorCode {
  if (code === 1) return 'denied';
  if (code === 2) return 'unavailable';
  if (code === 3) return 'timeout';
  return 'unknown';
}

export function geoErrorMessage(code: GeoErrorCode): string {
  switch (code) {
    case 'unsupported': return '这台设备不支持系统定位，请改用 IP 粗定位或手动填写城市。';
    case 'denied': return '没有获得定位权限；可以到系统隐私设置里允许潮汐窗使用位置，或改用 IP 粗定位 / 手动填写城市。';
    case 'unavailable': return '暂时拿不到当前位置（可能没有可用的定位服务），请改用 IP 粗定位或手动填写城市。';
    case 'timeout': return '定位超时了，请再试一次，或改用 IP 粗定位 / 手动填写城市。';
    default: return '定位失败，请改用 IP 粗定位或手动填写城市。';
  }
}

/**
 * Ask the system for the current position. This is the only path that touches a
 * location permission; it runs only when the user clicks the precise-location button.
 */
export function requestPreciseLocation(timeoutMs = 10000): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error(geoErrorMessage('unsupported')));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => {
        const { latitude, longitude } = position.coords;
        if (!validCoords(latitude, longitude)) { reject(new Error(geoErrorMessage('unavailable'))); return; }
        resolve({ latitude, longitude });
      },
      error => reject(new Error(geoErrorMessage(geoErrorCode(error.code)))),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 5 * 60 * 1000 },
    );
  });
}

/** First-run helper: only do an IP lookup on desktop, when enabled, and when no place is known yet. */
export function needsIpLocate(place: WeatherPlace | null | undefined, autoLocateIp: boolean, inTauri: boolean): boolean {
  return inTauri && autoLocateIp && !place;
}
