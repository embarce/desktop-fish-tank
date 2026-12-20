/** Build accessible DOM without injecting any content read from the clipboard. */
export type Attributes = Record<string, string | number | boolean | undefined>;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Attributes = {}, children: (Node | string)[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  node.append(...children);
  return node;
}
export const ICON = (name: 'feed' | 'scoop' | 'sound' | 'quiet' | 'gear' | 'pin' | 'close' | 'shelf' | 'arrow' | 'drop' | 'image' | 'note' | 'volume' | 'clip' | 'sun' | 'cloud' | 'wind' | 'back' | 'check'): string => {
  const icons: Record<typeof name, string> = {
    feed: '<path d="M5 9.5c2-3 4-1 6-2.5s4-3 8-2.5 4 4.5 2 6-4 .5-5.5 2.8S12 17 9 16s-5-3-4-6.5Z"/><circle cx="7.8" cy="9.2" r=".9" fill="currentColor" stroke="none"/><path d="M16 17.5v.1m3-4v.1M4 18l1-1"/><path d="m16 19-1.5 1m1.5-1h2m-2 0v-1.5"/>',
    scoop: '<path d="M4 15c0-4 3-7 7-7h4M15 5c4 2 4 8 0 11M15 8h4M15 13h4M11 8c-2 0-4 2-4 4"/><circle cx="17" cy="10.5" r=".7" fill="currentColor" stroke="none"/>',
    sound: '<path d="M4 10v4h3l4 3V7l-4 3H4Zm10-2c1.5 1.5 1.5 6.5 0 8m2-10c3 3 3 9 0 12"/>',
    quiet: '<path d="M4 10v4h3l4 3V7l-4 3H4Zm11-1 4 7m0-8-4 7"/>',
    gear: '<path d="M10 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/><path d="m9 3 .8 2h.4l.8-2 1.9.8-.3 2.1.2.3 2.1-.3.8 2-1.4 1.2v.4L16 10.8l-.8 2-2.1-.3-.3.3.3 2.1-2 .8-.8-2.1h-.4l-.8 2.1-2-.8.4-2.1-.2-.3-2-.4L4 11.3l1.4-1v-.4l-1.4-1 .8-2 2.1.4.3-.3-.4-2.1L9 3Z"/>',
    pin: '<path d="m7 3 9 0-1 6 2.8 4H4.2L7 9V3m4 10v4"/>',
    close: '<path d="m5 5 10 10M15 5 5 15"/>',
    shelf: '<path d="M4 15.5h12v-4H4v4Zm-1 0v1.5h14v-1.5M6 11.5h3m4-2c1.3-1 3-1 3.5-2M3 4l3 3M14 3.5l-3 3.5"/>',
    arrow: '<path d="M3 10h13m-5-5 5 5-5 5"/>',
    drop: '<path d="M10 3S4.7 9 4.7 12.7a5.3 5.3 0 0 0 10.6 0C15.3 9 10 3 10 3Z"/><path d="M7.5 12.6c0 1.5.8 2.6 2 2.8"/>',
    image: '<rect x="3" y="4" width="14" height="12" rx="2"/><circle cx="7" cy="8" r="1"/><path d="m4 14 4-4 3 3 2-2 3 3"/>',
    note: '<path d="M5 3h7l4 4v10H5V3Zm7 0v5h4M8 10h5m-5 3h5"/>',
    volume: '<path d="m9 4-3 2H3v8h3l3 2V4ZM5.5 9v2m5-3 6 3m-7-6 8 5m-8 5 8-5"/>',
    clip: '<rect x="3.5" y="5.5" width="13" height="12" rx="2"/><path d="M7 5.5V4h6v1.5m-6 4h7m-7 3h5"/>',
    sun: '<circle cx="10" cy="10" r="3.3"/><path d="M10 2v2m0 12v2M2 10h2m12 0h2M4.3 4.3l1.5 1.5m8.4 8.4 1.5 1.5m0-11.4-1.5 1.5m-8.4 8.4-1.5 1.5"/>',
    cloud: '<path d="M5.5 15.5h9a3 3 0 0 0 .5-5.96 5 5 0 0 0-9.76-.75A3.5 3.5 0 0 0 5.5 15.5Z"/>',
    wind: '<path d="M3 7h8a2 2 0 1 0-2-2M3 11h12a2 2 0 1 1-2 2m-8 2h5"/>',
    back: '<path d="m9 5-5 5 5 5M4 10h13"/>',
    check: '<path d="m4 10 4 4 8-8"/>',
  };
  return `<svg class="icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
};
