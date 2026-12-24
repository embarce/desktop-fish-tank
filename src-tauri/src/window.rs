//! Frameless window placement, native material clipping, and lifecycle. No transparent hit-test hack.
use std::sync::atomic::{AtomicBool, Ordering};
use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WindowEvent};
use tauri_plugin_store::StoreExt;

/// Last user-chosen top-left corner in physical pixels, captured from real
/// `Moved` events (dragging) and ignored while we resize/re-park the window.
/// Resizing keeps this position so opening the drawer or a startup sync never
/// yanks a manually placed tank back to the default corner.
static USER_POSITION: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
static RECORD_MOVES: AtomicBool = AtomicBool::new(true);
static DRAG_REGIONS: std::sync::Mutex<Vec<crate::drag_region::DragRect>> = std::sync::Mutex::new(Vec::new());

/// IPC shape for the current DOM drag affordances, in logical viewport points.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DragRegion { pub x: f64, pub y: f64, pub width: f64, pub height: f64 }

/// Replace the native hit-test rectangles. The monitor never guesses fixed
/// coordinates or intercepts toolbar buttons that happen to sit nearby.
pub fn set_drag_regions(regions: Vec<DragRegion>) {
    let clean = crate::drag_region::normalize(regions.into_iter().map(|region| crate::drag_region::DragRect {
        x: region.x, y: region.y, width: region.width, height: region.height,
    }).collect());
    *DRAG_REGIONS.lock().unwrap_or_else(|p| p.into_inner()) = clean;
}

fn drag_region_at(x: f64, y: f64) -> bool {
    let regions = DRAG_REGIONS.lock().unwrap_or_else(|p| p.into_inner());
    crate::drag_region::hit(&regions, x, y)
}

/// The compact tray uses the 320×280 desktop-pet footprint, never enlarging it.
pub const SHELF_SCALE: f64 = MIN_TANK_SCALE;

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

    pub fn set_shelf_level(ptr: *mut c_void) {
        let window = unsafe { &*ptr.cast::<NSWindow>() };
        window.setLevel(objc2_app_kit::NSNormalWindowLevel);
    }
    /// Match the conch window's level to the tank's ("always on top" follows the tank).
    pub fn set_conch_level(ptr: *mut c_void, above_dock: bool) {
        let window = unsafe { &*ptr.cast::<NSWindow>() };
        if above_dock {
            window.setLevel(TANK_LEVEL);
        } else {
            window.setLevel(objc2_app_kit::NSNormalWindowLevel);
        }
    }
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
        install_drag_monitor(window);
    }
    /// Intercept mouseDown on the grab handle / brand badge before the webview
    /// sees it, handing AppKit the real NSEvent so the Window Server starts a
    /// genuine drag. Async IPC with a synthesized event produced
    /// "Window move completed without beginning" and an inconsistent feel.
    unsafe fn install_drag_monitor(window: &NSWindow) {
        use block2::RcBlock;
        use objc2::rc::Retained;
        use objc2_app_kit::{NSEvent, NSEventMask, NSEventType};
        use std::ptr::NonNull;

        let target_number = window.windowNumber();
        let block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            let event = event.as_ref();
            let ptr = NonNull::from(event).as_ptr();
            if event.r#type() != NSEventType::LeftMouseDown { return ptr; }
            let win: Option<Retained<NSWindow>> = msg_send![&*event, window];
            let Some(win) = win else { return ptr; };
            if win.windowNumber() != target_number { return ptr; }
            let loc = event.locationInWindow();
            let frame = win.frame();
            // AppKit's locationInWindow has a bottom-left origin; DOM rects use top-left.
            let x = loc.x;
            let y = frame.size.height - loc.y;
            if super::drag_region_at(x, y) {
                win.performWindowDragWithEvent(event);
                return std::ptr::null_mut();
            }
            ptr
        });
        let mask = NSEventMask::from_bits_retain(1 << NSEventType::LeftMouseDown.0);
        let monitor = NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &block);
        // Lives for the desktop pet's lifetime; leaking the handle avoids a
        // window <-> block retain cycle and Send/Sync wrappers on AppKit objects.
        std::mem::forget(monitor);
    }
    /// Fallback for IPC calls that arrive while the real mouseDown is still
    /// current. Never synthesize a press: a synthetic event with no active drag
    /// session makes AppKit log "Window move completed without beginning".
    pub unsafe fn begin_drag(ptr: *mut c_void) {
        use objc2::rc::Retained;
        use objc2_app_kit::{NSApplication, NSWindow as AppKitWindow, NSEventType};

        let window = &*ptr.cast::<NSWindow>();
        let app: Retained<NSApplication> = msg_send![objc2::class!(NSApplication), sharedApplication];
        let Some(event) = app.currentEvent() else { return; };
        if event.r#type() != NSEventType::LeftMouseDown { return; }
        let event_window: Option<Retained<AppKitWindow>> = msg_send![&*event, window];
        let Some(event_window) = event_window else { return; };
        if event_window.windowNumber() != window.windowNumber() { return; }
        let loc = event.locationInWindow();
        let y = window.frame().size.height - loc.y;
        if !super::drag_region_at(loc.x, y) { return; }
        window.performWindowDragWithEvent(&event);
    }
}

#[cfg(target_os = "macos")]
pub fn native_is_above_dock(ptr: *mut std::ffi::c_void) -> bool { native_tank::is_above_dock(ptr) }
#[cfg(target_os = "macos")]
pub unsafe fn native_surface_front(ptr: *mut std::ffi::c_void) { native_tank::raise_above_dock(ptr); }
#[cfg(target_os = "macos")]
pub unsafe fn native_begin_drag(ptr: *mut std::ffi::c_void) { native_tank::begin_drag(ptr); }
#[cfg(target_os = "macos")]
pub fn native_set_conch_level(ptr: *mut std::ffi::c_void, above_dock: bool) { native_tank::set_conch_level(ptr, above_dock); }

/// Size the window to a scale of its full 640×560 layout, respecting the user's position.
pub fn resize(tank: &WebviewWindow, scale: f64, initial_park: bool) -> Result<(), Box<dyn std::error::Error>> {
    let Some(monitor) = tank.primary_monitor()? else { return Ok(()); };
    let factor = monitor.scale_factor();
    let work = monitor.work_area();
    let work_x = work.position.x as f64 / factor;
    let work_y = work.position.y as f64 / factor;
    let work_width = work.size.width as f64 / factor;
    let work_height = work.size.height as f64 / factor;
    let width = TANK_WIDTH * scale;
    let height = TANK_HEIGHT * scale;
    let current = tank.inner_size()?.to_logical::<f64>(factor);
    let same_size = (current.width - width).abs() < 1.0 && (current.height - height).abs() < 1.0;
    if same_size && !initial_park { return Ok(()); }
    let user_pos = *USER_POSITION.lock().unwrap_or_else(|p| p.into_inner());
    let (x, y) = match user_pos {
        Some((px, py)) => {
            let pos_x = px as f64 / factor;
            let pos_y = py as f64 / factor;
            (pos_x.clamp(work_x, (work_x + work_width - width).max(work_x)),
             pos_y.clamp(work_y, (work_y + work_height - height).max(work_y)))
        }
        None => (work_x + (work_width - width - TANK_MARGIN).max(0.0),
                 work_y + (work_height - height - TANK_MARGIN).max(0.0)),
    };
    // Our own set_position must not overwrite the remembered user corner.
    RECORD_MOVES.store(false, Ordering::SeqCst);
    let result = (|| -> Result<(), Box<dyn std::error::Error>> {
        // Size first: a resize keeps the top-left corner, so placing afterwards
        // makes the final position independent of the previous window size.
        if !same_size { tank.set_size(tauri::LogicalSize::new(width, height))?; }
        tank.set_position(tauri::LogicalPosition::new(x, y))?;
        Ok(())
    })();
    RECORD_MOVES.store(true, Ordering::SeqCst);
    result
}

/// Switch between the compact tray and saved aquarium size without changing the
/// saved setting. Lower the tray's window level while it is open so unrelated
/// dialogs aren't hidden; pane showing/dismissing restores the layer.
pub fn present_shelf(tank: &WebviewWindow, open: bool) -> Result<(), Box<dyn std::error::Error>> {
    if !open {
        // Do not reposition the aquarium when restoring from the tray. The saved
        // preset is the user's size, not the tray's temporary compact size.
        let scale = stored_scale(&tank.app_handle());
        tank.set_size(tauri::LogicalSize::new(TANK_WIDTH * scale, TANK_HEIGHT * scale))?;
        return Ok(());
    }
    resize(tank, SHELF_SCALE, false)?;
    tank.set_always_on_top(false)?;
    #[cfg(target_os = "macos")]
    if let Ok(ptr) = tank.ns_window() { native_tank::set_shelf_level(ptr); }
    Ok(())
}

/// The persisted scale lives in the same `settings` object the settings window writes.
fn stored_scale(app: &AppHandle) -> f64 {
    app.store("aquarium.json").ok()
        .and_then(|store| store.get("settings"))
        .and_then(|settings| settings.get("tankScale").and_then(|v| v.as_f64()))
        .map(clamp_scale).unwrap_or(DEFAULT_TANK_SCALE)
}

pub fn configure(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let tank = app.get_webview_window("tank").ok_or("缺少鱼缸窗口")?;
    resize(&tank, stored_scale(app), true)?;
    tank.show()?;
    // Generic always-on-top uses floating level 3 on macOS; that alone is below
    // the Dock. Apply the higher level last so the generic setter can't undo it.
    #[cfg(target_os = "macos")]
    if let Ok(ptr) = tank.ns_window() { unsafe { native_tank::configure(ptr); } }
    Ok(())
}

const CONCH_WIDTH: f64 = 380.0;
const CONCH_HEIGHT: f64 = 500.0;

/// First-open placement: prefer right of the tank, then left, then below/above,
/// always clamped inside the monitor's work area and never covering the tank's first choice.
pub fn place_conch(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let conch = app.get_webview_window("conch").ok_or("缺少海螺窗口")?;
    let tank = app.get_webview_window("tank").ok_or("缺少鱼缸窗口")?;
    let monitor = conch.primary_monitor()?.or_else(|| tank.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return Ok(()); };
    let factor = monitor.scale_factor();
    let work = monitor.work_area();
    let wx = work.position.x as f64 / factor;
    let wy = work.position.y as f64 / factor;
    let ww = work.size.width as f64 / factor;
    let wh = work.size.height as f64 / factor;
    let tank_pos = tank.outer_position()?;
    let tank_size = tank.outer_size()?;
    let tx = tank_pos.x as f64 / factor;
    let ty = tank_pos.y as f64 / factor;
    let tw = tank_size.width as f64 / factor;
    let th = tank_size.height as f64 / factor;
    let gap = 12.0;
    let fits = |x: f64, y: f64| x >= wx && y >= wy && x + CONCH_WIDTH <= wx + ww && y + CONCH_HEIGHT <= wy + wh;
    let candidates = [
        (tx + tw + gap, ty),
        (tx - CONCH_WIDTH - gap, ty),
        (tx + (tw - CONCH_WIDTH) / 2.0, ty + th + gap),
        (tx + (tw - CONCH_WIDTH) / 2.0, ty - CONCH_HEIGHT - gap),
    ];
    let (mut x, mut y) = candidates[0];
    for (cx, cy) in candidates {
        if fits(cx, cy) { x = cx; y = cy; break; }
    }
    let clamp = |value: f64, min: f64, max: f64| value.clamp(min, (max - min).max(0.0) + min);
    x = clamp(x, wx, wx + ww - CONCH_WIDTH);
    y = clamp(y, wy, wy + wh - CONCH_HEIGHT);
    let _ = conch.set_size(tauri::LogicalSize::new(CONCH_WIDTH, CONCH_HEIGHT));
    conch.set_position(tauri::LogicalPosition::new(x, y))?;
    Ok(())
}

/// Mirror the tank's top-most level onto the conch window. The raw `setLevel`
/// must run on the main thread, so it is dispatched there even when callers
/// come from async commands on the tokio runtime.
pub fn sync_conch_layer(app: &AppHandle, always_on_top: bool, above_dock: bool) {
    let Some(conch) = app.get_webview_window("conch") else { return };
    let _ = conch.set_always_on_top(always_on_top);
    #[cfg(target_os = "macos")]
    if let Ok(ptr) = conch.ns_window() {
        // Carry the NSWindow address as a usize: raw pointers are not Send, and the
        // window outlives the dispatch (it is only ever hidden, never destroyed).
        let address = ptr as usize;
        let _ = app.run_on_main_thread(move || {
            native_set_conch_level(address as *mut std::ffi::c_void, above_dock);
        });
    }
}

pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    match (window.label(), event) {
        ("tank", WindowEvent::CloseRequested { .. }) => { let _ = window.app_handle().exit(0); }
        ("tank", WindowEvent::Moved(position)) if RECORD_MOVES.load(Ordering::SeqCst) => {
            *USER_POSITION.lock().unwrap_or_else(|p| p.into_inner()) = Some((position.x, position.y));
        }
        // Closing settings only hides it: the tank reopens the same webview, and a
        // destroyed window would be missing from `getAllWindows()` on the next click.
        ("settings", WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let _ = window.hide();
        }
        // Closing the conch ends this conversation: release the in-flight request,
        // clear the session token and hide the same webview for the next click.
        ("conch", WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            crate::conch::cancel_inflight();
            crate::conch::next_generation();
            let app = window.app_handle();
            let _ = window.hide();
            let _ = app.emit("conch-closed", ());
        }
        _ => {}
    }
}
