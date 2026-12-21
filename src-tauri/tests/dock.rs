// Direct compile of production geometry, independent of Cargo's cached runner.
include!("../src/ponder.rs");
fn main() {
    let dock = WindowRectangle { x: 0.0, y: 722.0, width: 1512.0, height: 60.0 };
    let tank = WindowRectangle { x: 812.0, y: 416.0, width: 640.0, height: 560.0 };
    assert_eq!(clear_dock_position(tank, dock, 8.0), Some(WindowRectangle { y: 154.0, ..tank }));
    let clear = WindowRectangle { x: 812.0, y: 154.0, width: 640.0, height: 560.0 };
    assert_eq!(clear_dock_position(clear, dock, 8.0), None);
    let full_surface = WindowRectangle { x: 0.0, y: 0.0, width: 1512.0, height: 982.0 };
    let moved = clear_dock_position(clear, full_surface, 8.0).unwrap();
    assert_eq!(moved.x, 0.0);
    println!("bottom, stable, full-height side Dock: 4 geometry checks passed");
}
