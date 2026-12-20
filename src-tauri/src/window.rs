//! Frameless window placement, native material clipping, and lifecycle. No transparent hit-test hack.
use tauri::{AppHandle, Manager, WindowEvent};

#[cfg(target_os = "macos")]
mod native_tank {
    use objc2::msg_send;
    use objc2_app_kit::{NSColor, NSWindow, NSWindowCollectionBehavior as Behavior, NSWindowLevel, NSStatusWindowLevel};
    use objc2_foundation::NSString;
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

pub fn native_is_above_dock(ptr: *mut std::ffi::c_void) -> bool { native_tank::is_above_dock(ptr) }
#[cfg(target_os = "macos")]
pub unsafe fn native_surface_front(ptr: *mut std::ffi::c_void) { native_tank::raise_above_dock(ptr); }

pub fn configure(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let tank = app.get_webview_window("tank").ok_or("缺少鱼缸窗口")?;
    if let Ok(Some(monitor)) = tank.primary_monitor() {
        let size = monitor.size(); let origin = monitor.position();
        let position = tauri::PhysicalPosition::new(origin.x + size.width.saturating_sub(700) as i32, origin.y + size.height.saturating_sub(216) as i32);
        tank.set_position(position)?;
        tank.set_size(tauri::LogicalSize::new(646.0, 553.0))?;
    }
    tank.show()?;
    // Generic always-on-top uses floating level 3 on macOS; that alone is below
    // the Dock. Apply the higher level last so the generic setter can't undo it.
    #[cfg(target_os = "macos")]
    if let Ok(ptr) = tank.ns_window() { unsafe { native_tank::configure(ptr); } }
    Ok(())
}

pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    if window.label() == "tank" && matches!(event, WindowEvent::CloseRequested { .. }) {
        let _ = window.app_handle().exit(0);
    }
}
