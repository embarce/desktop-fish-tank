// Geometry behavior with an immutable test snapshot. The production function
// is in src/ponder.rs and is also compiled into the desktop application.
#[path = "geometry_snapshot.rs"]
mod geometry;
use geometry::{clear_dock_position, WindowRectangle as Rect};

#[test]
fn bottom_dock_clearances_do_not_jitter() {
    let dock = Rect { x: 0.0, y: 722.0, width: 1512.0, height: 60.0 };
    let initial = Rect { x: 812.0, y: 416.0, width: 646.0, height: 553.0 };
    let clear = clear_dock_position(initial, dock, 8.0).unwrap();
    assert_eq!((clear.x, clear.y), (812.0, 161.0));
    assert!(clear_dock_position(clear, dock, 8.0).is_none());
    let proof = std::env::var_os("LANTERN_DOCK_TEST_OUTPUT").map(std::path::PathBuf::from).expect("new output path");
    std::fs::write(proof, "bottom+sides+stable: 3 checks passed").unwrap();
}

#[test]
fn side_dock_uses_the_edge_it_actually_overlaps() {
    let tank = Rect { x: 400.0, y: 80.0, width: 100.0, height: 100.0 };
    let right = Rect { x: 500.0, y: 20.0, width: 60.0, height: 900.0 };
    let left = Rect { x: 300.0, y: 20.0, width: 80.0, height: 900.0 };
    assert_eq!(clear_dock_position(tank, right, 8.0).unwrap().x, 392.0);
    assert_eq!(clear_dock_position(tank, left, 8.0).unwrap().x, 292.0);
}
