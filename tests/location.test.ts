import { describe, expect, it, vi } from 'vitest';
import {
  formatCoords, geoErrorCode, geoErrorMessage, LOCATION_LABELS, needsIpLocate, precisePlace, requestPreciseLocation, validCoords,
} from '../src/app/domain/location';

describe('location: three ways to pick a weather place', () => {
  it('formats coordinates compactly in both hemispheres', () => {
    expect(formatCoords(30.25, 120.17)).toBe('30.25°N, 120.17°E');
    expect(formatCoords(-33.8688, 151.2093)).toBe('33.87°S, 151.21°E');
    expect(formatCoords(40.7128, -74.006)).toBe('40.71°N, 74.01°W');
    expect(formatCoords(Number.NaN, 10)).toBe('0.00°N, 10.00°E');
    expect(formatCoords(95, -200)).toBe('90.00°N, 180.00°W');
  });

  it('validates precise coordinates before building a place', () => {
    expect(validCoords(30.25, 120.17)).toBe(true);
    expect(validCoords(90, -180)).toBe(true);
    expect(validCoords(90.1, 0)).toBe(false);
    expect(validCoords(0, 180.1)).toBe(false);
    expect(validCoords(Number.NaN, 0)).toBe(false);
    expect(() => precisePlace(91, 0)).toThrow();
    const place = precisePlace(31.2304, 121.4737);
    expect(place).toEqual({ name: '当前位置', admin1: '31.23°N, 121.47°E', country: '', latitude: 31.2304, longitude: 121.4737 });
  });

  it('maps geolocation errors to clear, non-pushy messages', () => {
    expect(geoErrorCode(1)).toBe('denied');
    expect(geoErrorCode(2)).toBe('unavailable');
    expect(geoErrorCode(3)).toBe('timeout');
    expect(geoErrorCode(99)).toBe('unknown');
    expect(geoErrorMessage('denied')).toContain('没有获得定位权限');
    expect(geoErrorMessage('unsupported')).toContain('不支持系统定位');
    expect(geoErrorMessage('unavailable')).toContain('IP 粗定位');
    expect(geoErrorMessage('timeout')).toContain('定位超时');
    expect(geoErrorMessage('unknown')).toContain('手动填写城市');
  });

  it('only auto-locates by IP on desktop, when enabled, and when no place is saved', () => {
    const place = { name: '杭州', admin1: '浙江', country: '中国', latitude: 30.25, longitude: 120.17 };
    expect(needsIpLocate(null, true, true)).toBe(true);
    expect(needsIpLocate(undefined, true, true)).toBe(true);
    expect(needsIpLocate(place, true, true)).toBe(false);
    expect(needsIpLocate(null, false, true)).toBe(false);
    expect(needsIpLocate(null, true, false)).toBe(false);
  });

  it('labels the three location sources', () => {
    expect(LOCATION_LABELS.ip).toBe('IP 粗定位');
    expect(LOCATION_LABELS.manual).toBe('手动选择');
    expect(LOCATION_LABELS.precise).toBe('精确定位');
  });

  it('resolves authorized precise coordinates and reports denial without throwing raw codes', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (ok: (pos: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 31.23, longitude: 121.47 } }),
      },
    });
    await expect(requestPreciseLocation(1000)).resolves.toEqual({ latitude: 31.23, longitude: 121.47 });

    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (_ok: unknown, fail: (error: { code: number }) => void) => fail({ code: 1 }),
      },
    });
    await expect(requestPreciseLocation(1000)).rejects.toThrow('没有获得定位权限');

    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: (_ok: unknown, fail: (error: { code: number }) => void) => fail({ code: 3 }) } });
    await expect(requestPreciseLocation(1000)).rejects.toThrow('定位超时');

    vi.stubGlobal('navigator', {});
    await expect(requestPreciseLocation(1000)).rejects.toThrow('不支持系统定位');
    vi.unstubAllGlobals();
  });
});
