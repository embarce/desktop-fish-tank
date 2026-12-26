#[path = "../src/drag_region.rs"]
mod drag_region;

use drag_region::{hit, normalize, DragRect};

fn main() {
    let regions = normalize(vec![
        DragRect { x: 493.0, y: 16.0, width: 64.0, height: 40.0 },
        DragRect { x: 557.0, y: 16.0, width: 0.0, height: 40.0 },
        DragRect { x: f64::NAN, y: 16.0, width: 64.0, height: 40.0 },
    ]);
    assert_eq!(regions.len(), 1, "malformed regions are dropped");
    assert!(hit(&regions, 520.0, 30.0), "drag handle is draggable");
    assert!(!hit(&regions, 600.0, 30.0), "hide button is never intercepted");
    assert!(!hit(&regions, 520.0, 70.0), "clicks outside the handle pass through");
    assert!(!hit(&regions, f64::NAN, 30.0), "invalid coordinates never hit");
    println!("drag regions: 5 interaction checks passed");
}
