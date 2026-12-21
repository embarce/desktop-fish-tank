//! Frameless window placement, native material clipping, and lifecycle. No transparent hit-test hack.
use tauri::{AppHandle, Manager, WebviewWindow, WindowEvent};
use tauri_plugin_store::StoreExt;

/// Unscaled tank size in logical points (a 2× backing for the 320×280 pixel grid).
/// Must stay equal to `tauri.conf.json` (`windows[0].width/height`) and to
/// `.tide-root` in `src/components/tank.ts`.
const TANK_WIDTH: f64 = 640.0;
const TANK_HEIGHT: f64 = 560.0;
/// Gap kept between the tank and the right/bottom edge of the work area.
const TANK_MARGIN: f64 = 13.0;
/// Scale used when nothing has been persisted yet: the desktop-pet size.
pub const DEFAULT_TANK_SCALE: f64 = 0.5;
pub const MIN_TANK_SCALE: f64 = 0.5;
pub const MAX_TANK_SCALE: f64 = 1.0;

/// Pixel art only stays crisp at integer multiples; snap to the two real presets.
/// Anything non-finite falls back to the desktop-pet size.
pub fn clamp_scale(scale: f64) -> f64 {
    if scale.is_finite() { if scale >= 0.75 { MAX_TANK_SCALE } else { MIN_TANK_SCALE } } else { DEFAULT_TANK_SCALE }
}

#[cfg(target_os = "macos")]
mod native_tank {
    use objc2::msg_send;
    use objc2_app_kit::{NSColor, NSWindow, NSWindowCollectionBehavior as Behavior, NSWindowLevel, NSStatusWindowLevel};
    use std::ffi::c_void;
    pub const TANK_LEVEL: NSWindowLevel = NSStatusWindowLevel + 1;

    pub fn is_above_dock(ptr: *mut c_void) -> bool {
        let window = unsafe { &*ptr.cast::<NSWindow>() };
        window.isVisible() && window.level() == TANK_LEVEL
    }
    pub unsafe fn raise_above_dock(ptr: *mut c_void) {
        let window = &*ptr.cast::<NSWindow>();
        window.setLevel(TANK_LEVEL);
        window.orderFrontRegardless();
    }
    pub unsafe fn configure(ptr: *mut c_void) {
        let window = &*ptr.cast::<NSWindow>();
        window.setHasShadow(false);
        window.setMovableByWindowBackground(false);
        window.setCollectionBehavior(Behavior::CanJoinAllSpaces | Behavior::Stationary | Behavior::IgnoresCycle | Behavior::FullScreenAuxiliary);
        window.setBackgroundColor(Some(&NSColor::clearColor()));
        let _: () = msg_send![window, setAcceptsMouseMovedEvents: true];
        window.setLevel(TANK_LEVEL);
        window.orderFrontRegardless();
    }
}

#[cfg(target_os = "macos")]
pub fn native_is_above_dock(ptr: *mut std::ffi::c_void) -> bool { native_tank::is_above_dock(ptr) }
#[cfg(target_os = "macos")]
pub unsafe fn native_surface_front(ptr: *mut std::ffi::c_void) { native_tank::raise_above_dock(ptr); }

/// Size the tank window to `scale` and park it in the bottom-right corner of the
/// work area. The work area already excludes the menu bar and the Dock on macOS,
/// and needs no screen recording grant. It is reported in physical pixels, so
/// convert before mixing it with the logical point size.
pub fn place(tank: &WebviewWindow, scale: f64) -> Result<(), Box<dyn std::error::Error>> {
    let Some(monitor) = tank.primary_monitor()? else { return Ok(()); };
    let factor = monitor.scale_factor();
    let work = monitor.work_area();
    let work_x = work.position.x as f64 / factor;
    let work_y = work.position.y as f64 / factor;
    let work_width = work.size.width as f64 / factor;
    let work_height = work.size.height as f64 / factor;
    let width = TANK_WIDTH * scale;
    let height = TANK_HEIGHT * scale;
    let x = work_x + (work_width - width - TANK_MARGIN).max(0.0);
    let y = work_y + (work_height - height - TANK_MARGIN).max(0.0);
    // Size first: a resize keeps the top-left corner, so placing afterwards
    // makes the final position independent of the previous window size.
    tank.set_size(tauri::LogicalSize::new(width, height))?;
    tank.set_position(tauri::LogicalPosition::new(x, y))?;
    Ok(())
}

/// The persisted scale lives in the same `settings` object the settings window writes.
fn stored_scale(app: &AppHandle) -> f64 {
    let stored = app.store("aquarium.json").ok()
        .and_then(|store| store.get("settings"))
        .and_then(|settings| settings.get("tankScale").and_then(|v| v.as_f64()));
    stored.map(clamp_scale).unwrap_or(DEFAULT_TANK_SCALE)
}

pub fn configure(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let tank = app.get_webview_window("tank").ok_or("缺少鱼缸窗口")?;
    place(&tank, stored_scale(app))?;
    tank.show()?;
    // Generic always-on-top uses floating level 3 on macOS; that alone is below
    // the Dock. Apply the higher level last so the generic setter can't undo it.
    #[cfg(target_os = "macos")]
    if let Ok(ptr) = tank.ns_window() { unsafe { native_tank::configure(ptr); } }
    Ok(())
}

pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    match (window.label(), event) {
        ("tank", WindowEvent::CloseRequested { .. }) => { let _ = window.app_handle().exit(0); }
        // Closing settings only hides it: the tank reopens the same webview, and a
        // destroyed window would be missing from `getAllWindows()` on the next click.
        ("settings", WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let _ = window.hide();
        }
        _ => {}
    }
}
