/** Pure display decisions for the tank window; native measurement stays in Rust. */
export interface WindowRectangle { x: number; y: number; width: number; height: number; }

/** Shift only enough to leave the requested clearance at a vertical Dock edge. */
export function clearDockPosition(tank: WindowRectangle, dock: WindowRectangle, clearance = 8): WindowRectangle | null {
  const overlapsHorizontally = tank.x < dock.x + dock.width && tank.x + tank.width > dock.x;
  if (!overlapsHorizontally) return null;
  // Screen-contents Dock is below the tank. Several macOS configs reserve a
  // non-overlapping Dock area instead; it does not require a shift then.
  if (tank.y >= dock.y + dock.height || tank.y + tank.height <= dock.y) return null;
  const nearest = dock.x + dock.width / 2 > tank.x + tank.width / 2 ? dock.x - clearance - tank.width : dock.x + dock.width + clearance;
  return { ...tank, x: Math.round(nearest) };
}

/** An icon is a control only when it describes a layer this app can really provide. */
export function layerControl(aboveDock: boolean, floatingOverApps: boolean): { pressed: boolean; action: 'float' | 'normal'; label: string } {
  return {
    pressed: aboveDock || floatingOverApps,
    action: aboveDock || floatingOverApps ? 'normal' : 'float',
    label: aboveDock || floatingOverApps ? '解除总在最前，恢复到普通窗口' : '置顶到所有普通窗口和 Dock 之上',
  };
}
