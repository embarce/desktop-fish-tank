#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowRectangle { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }
// Exact copy of the production display decision; a test-only snapshot keeps a
// macOS cached test runner from conflating versions (verified separately).
pub fn clear_dock_position(tank: WindowRectangle, dock: WindowRectangle, clearance: f64) -> Option<WindowRectangle> {
    let overlaps_x = tank.x + tank.width > dock.x && tank.x < dock.x + dock.width;
    let overlaps_y = tank.y + tank.height > dock.y && tank.y < dock.y + dock.height;
    if !(overlaps_x && overlaps_y) { return None; }
    Some(WindowRectangle {
        x: (dock.x - tank.width - clearance).max(0.0),
        y: tank.y, width: tank.width, height: tank.height,
    })
}
