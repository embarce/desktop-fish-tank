/** Pure display decisions for the tank window; native measurement stays in Rust. */
export interface WindowRectangle { x: number; y: number; width: number; height: number; }

/**
 * A native full-height Dock surface uses horizontal clearance; a compact bottom
 * Dock lifts the whole tank vertically. A non-overlapping Dock leaves it alone.
 */
export function clearDockPosition(tank: WindowRectangle, dock: WindowRectangle, clearance = 8): WindowRectangle | null {
  const overlaps = tank.x + tank.width > dock.x && tank.x < dock.x + dock.width
    && tank.y + tank.height > dock.y && tank.y < dock.y + dock.height;
  if (!overlaps) return null;
  return dock.height < 110
    ? { ...tank, y: Math.max(0, dock.y - clearance - tank.height) }
    : { ...tank, x: Math.max(0, dock.x - clearance - tank.width) };
}

export function layerControl(aboveDock: boolean, floatingOverApps: boolean): { pressed: boolean; action: 'float' | 'normal'; label: string } {
  return {
    pressed: aboveDock || floatingOverApps,
    action: aboveDock || floatingOverApps ? 'normal' : 'float',
    label: aboveDock || floatingOverApps ? '解除总在最前，恢复到普通窗口' : '置顶到所有普通窗口和 Dock 之上',
  };
}
