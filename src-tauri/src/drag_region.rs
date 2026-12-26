//! Pure hit-testing for frameless window drag affordances.
//!
//! The webview reports the real bounding boxes of the drag handle and brand
//! plaque. Keeping the rectangle logic here makes the native monitor and the
//! host geometry check share one implementation.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DragRect { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }

impl DragRect {
    pub fn is_valid(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
            && self.width.is_finite() && self.height.is_finite()
            && self.width > 0.0 && self.height > 0.0
            && self.width <= 4096.0 && self.height <= 4096.0
    }

    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    pub fn contains(self, x: f64, y: f64) -> bool {
        self.is_valid()
            && x >= self.x && x <= self.x + self.width
            && y >= self.y && y <= self.y + self.height
    }
}

/// Drop malformed rectangles and bound the IPC payload before it reaches the
/// main-thread event monitor.
pub fn normalize(mut regions: Vec<DragRect>) -> Vec<DragRect> {
    regions.retain(|region| region.is_valid());
    regions.truncate(16);
    regions
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn hit(regions: &[DragRect], x: f64, y: f64) -> bool {
    regions.iter().any(|region| region.contains(x, y))
}
