/** Pure formatting/chart helpers for the system status and clipboard panels. */
import type { MemoryRelief } from './model';

export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function percentText(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${Math.round(Math.min(100, Math.max(0, value)))}%`;
}

/**
 * SVG path commands for a 0–100% series. Unknown readings break the stroke
 * instead of turning into a zero; fewer than two known points draws nothing.
 */
export function sparklinePath(values: (number | null | undefined)[], width = 300, height = 56): string {
  if (values.length < 2) return '';
  const stepX = width / (values.length - 1);
  let drawn = 0;
  let pen = false;
  let d = '';
  values.forEach((raw, index) => {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) { pen = false; return; }
    const value = Math.min(100, Math.max(0, raw));
    const x = index * stepX;
    const y = height - 2 - (value / 100) * (height - 4);
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
    pen = true;
    drawn += 1;
  });
  return drawn >= 2 ? d.trim() : '';
}

/** UI copy for a memory tidy result. Only states what was measured. */
export function describeRelief(report: MemoryRelief): string {
  const system = report.purge === 'completed' ? '系统缓存整理完成'
    : report.purge === 'permission-denied' ? '系统级整理需要管理员权限，本次未执行'
    : report.purge === 'timed-out' ? '系统级整理超时，已停止等待'
    : report.purge === 'failed' ? '系统级整理没有成功'
    : '当前平台不支持系统级整理';
  const parts = [system];
  if (report.processReleasedBytes > 0) parts.push(`本应用释放 ${formatBytes(report.processReleasedBytes)}`);
  if (report.releasedBytes !== null) {
    parts.push(report.releasedBytes > 0 ? `实测可用内存增加约 ${formatBytes(report.releasedBytes)}` : '实测可用内存没有明显增加');
  }
  return `${parts.join('；')}。`;
}

/** Local clock for a stored RFC 3339 timestamp; unreadable values stay unknown. */
export function clipTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
}
