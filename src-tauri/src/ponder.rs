//! Screen-layout rule independent of AppKit. A dock change only moves an
//! overlapping fishbowl, onto the same side as the Dock with an 8pt clearance.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WindowRectangle {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub fn clear_dock_position(tank: WindowRectangle, dock: WindowRectangle, clearance: f64) -> Option<WindowRectangle> {
    let overlaps_x = tank.x < dock.x + dock.width && tank.x + tank.width > dock.x;
    let overlaps_y = tank.y < dock.y + dock.height && tank.y + tank.height > dock.y;
    if !overlaps_x || !overlaps_y { return None; }
    Some(WindowRectangle { x: (dock.x - clearance - tank.width).max(0.0), ..tank })
}

