// Screen coordinates in points, with the origin at top-left of the primary display.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowRectangle { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }

/// Move clear of a Dock covering the left or bottom edge. Side clearance is
/// chosen against the same edge the two rectangles overlap. No movement means
/// None, so an existing drag position is not rewritten unnecessarily.
pub fn clear_dock_position(tank: WindowRectangle, dock: WindowRectangle, clearance: f64) -> Option<WindowRectangle> {
    let horizontally = tank.x + tank.width > dock.x && tank.x < dock.x + dock.width;
    let vertically = tank.y + tank.height > dock.y && tank.y < dock.y + dock.height;
    if !horizontally || !vertically { return None; }

    // A short Dock overlay occupying the bottom band lifts the tank vertically.
    // A full-height Dock surface (how macOS represents a vertical Dock here)
    // uses horizontal clearance, without relying on a Screen Recording grant.
    let dock_top = dock.y;
    let dock_bottom = dock.y + dock.height;
    let tank_top = tank.y;
    let tank_bottom = tank.y + tank.height;
    let overlap_y = dock_bottom.min(tank_bottom) - dock_top.max(tank_top);
    if dock.height < 110.0 && overlap_y > 0.0 {
        Some(WindowRectangle { y: (dock_top - clearance - tank.height).max(0.0), ..tank })
    } else {
        let x = (dock.x - clearance - tank.width).max(0.0);
        Some(WindowRectangle { x, ..tank })
    }
}
