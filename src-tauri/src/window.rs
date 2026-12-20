//! Frameless window placement, native material clipping, and lifecycle. No transparent hit-test hack.
use tauri::{AppHandle, Manager, WindowEvent};

#[cfg(target_os = "macos")]
mod native_tank {
    use objc2::msg_send;
    use objc2_app_kit::{NSColor, NSRunningApplication, NSWindow, NSWindowCollectionBehavior as Behavior, NSWindowLevel, NSStatusWindowLevel};
    use core_foundation::{base::{TCFType, CFType}, dictionary::{CFDictionary, CFDictionaryRef}, number::CFNumber, string::CFString};
    use core_graphics::window::{kCGWindowBounds, kCGWindowListOptionOnScreenOnly, kCGWindowListExcludeDesktopElements, kCGWindowOwnerPID};
    use std::ffi::c_void;

    // AppKit's floating level (3) is below the Dock. Status level is used by
    // system UI; stay just above the Dock, below app menus and popup menus.
    pub const TANK_LEVEL: NSWindowLevel = NSStatusWindowLevel + 1;

    unsafe fn dock_window() -> Option<[f64; 4]> {
        use core_foundation::string::CFString;
        use core_foundation::base::TCFType;
        // The window list is an NSArray of NSDictionary. Its values are CFTypes,
        // do not pretend that an ItemRef is itself a pointer to its referent.
        let all = core_graphics::window::copy_window_info(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, 0)?;
        let height = core_graphics::display::CGDisplayPixelsHigh(core_graphics::display::CGMainDisplayID()) as f64;
        let dock = NSRunningApplication::runningApplicationsWithBundleIdentifier(&objc2_foundation::NSString::from_str("com.apple.dock"));
        let dock_pids: Vec<i32> = dock.iter().filter(|app| !app.isTerminated()).map(|app| app.processIdentifier()).collect();
        if dock_pids.is_empty() { return None; }
        for window in &all {
            let value = *window;
            let entry = &*(value as *const CFDictionary);
            let read_type = |key: &CFString| unsafe {
                let ptr: *const c_void = entry.get(key);
                if ptr.is_null() { return None; }
                // CFDictionary owns its values for the life of this list. Retain
                // before consuming any borrowed type pointer from the callback.
                let cf = CFType::wrap_under_get_rule(ptr);
                if cf.instance_of::<CFNumber>() {
                    let n = <CFNumber as TCFType>::wrap_under_get_rule(ptr as *const _);
                    return Some((true, false, n.to_i32().unwrap_or_default()));
                }
                if cf.instance_of::<CFDictionary>() {
                    let d = <CFDictionary as TCFType>::wrap_under_get_rule(ptr as CFDictionaryRef);
                    let r = core_graphics_types::geometry::CGRect::from_dict_representation(&d);
                    let _ = r;
                }
                None
            };
            let key = CFString::wrap_under_get_rule(kCGWindowOwnerPID);
            let Some((pid_is_number, _, pid)) = read_type(&key) else { continue; };
            if !pid_is_number || !dock_pids.contains(&pid) { continue; }
            let key = CFString::wrap_under_get_rule(kCGWindowBounds);
            let raw: *const c_void = entry.get(&key);
            if raw.is_null() { continue; }
            let cf = CFType::wrap_under_get_rule(raw);
            if !cf.instance_of::<CFDictionary>() { continue; }
            let bounds_dict = <CFDictionary as TCFType>::wrap_under_get_rule(raw as CFDictionaryRef);
            let Some(bounds) = core_graphics_types::geometry::CGRect::from_dict_representation(&bounds_dict) else { continue; };
            if bounds.size.width < 100.0 || bounds.size.height < 20.0 { continue; }
            return Some([bounds.origin.x, height - bounds.origin.y - bounds.size.height, bounds.size.width, bounds.size.height]);
        }
        None
    }

    /// CG dictionaries own borrowed CF values for the duration of this query.
    pub fn dock_bounds() -> Option<[f64; 4]> { unsafe { dock_window() } }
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
        // Main thread only: Tauri keeps this NSWindow retained for the app lifetime.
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
#[cfg(target_os = "macos")]
pub fn native_dock_bounds() -> Option<[f64; 4]> { native_tank::dock_bounds() }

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
