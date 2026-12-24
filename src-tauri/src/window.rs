//! Frameless window placement, native material clipping, and lifecycle. No transparent hit-test hack.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, WebviewWindow, WindowEvent};
use tauri_plugin_store::StoreExt;

/// Last user-chosen top-left corner in physical pixels, captured from real
/// `Moved` events (dragging) and ignored while we resize/re-park the window.
/// Resizing keeps this position so opening the drawer or a startup sync never
/// yanks a manually placed tank back to the default corner.
static USER_POSITION: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
static RECORD_MOVES: AtomicBool = AtomicBool::new(true);
/// True while the tide-shelf drawer is open: suppresses the native long-press
/// drag monitor so clicks inside the drawer are never swallowed.
pub static SHELF_OPEN: AtomicBool = AtomicBool::new(false);
/// Updated by the web view as the pointer moves: true over the canvas, the
/// toolbar's blank space, and other drag-friendly background areas.
pub static DRAG_ARMED: AtomicBool = AtomicBool::new(true);

/// The drawer uses the full 640×560 layout so its text stays legible.
pub const SHELF_SCALE: f64 = MAX_TANK_SCALE;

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
    use objc2_app_kit::{NSColor, NSEvent, NSWindow, NSWindowCollectionBehavior as Behavior, NSWindowLevel, NSStatusWindowLevel};
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    pub const TANK_LEVEL: NSWindowLevel = NSStatusWindowLevel + 1;
    /// A real `LeftMouseDown` NSEvent retained while the button is held. The
    /// monitor never swallows or replays events; it only decides when to start
    /// AppKit's native window drag from inside the live event stream.
    struct Press { down: usize, at: Instant, x: f64, y: f64 }
    static PRESS: Mutex<Option<Press>> = Mutex::new(None);
    static DRAGGING: AtomicBool = AtomicBool::new(false);
    /// Hold this long before a mouse movement starts a window drag.
    const HOLD: Duration = Duration::from_millis(260);
    const MOVE_TOLERANCE: f64 = 6.0;

    pub fn set_shelf_level(ptr: *mut c_void) {
        let window = unsafe { &*ptr.cast::<NSWindow>() };
        window.setLevel(objc2_app_kit::NSNormalWindowLevel);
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

    unsafe fn retain_event(event: *mut NSEvent) { let _: () = msg_send![&*event, retain]; }
    unsafe fn release_event(event: *mut NSEvent) { let _: () = msg_send![&*event, release]; }
    fn clear_press() {
        let prev = PRESS.lock().unwrap_or_else(|p| p.into_inner()).take();
        if let Some(press) = prev { unsafe { release_event(press.down as *mut NSEvent); } }
    }

    /// Passively observe real mouse events on the tank window and start AppKit's
    /// `performWindowDragWithEvent:` on the first movement after a long press.
    /// Doing it here (inside `NSApplication.sendEvent:`, before the webview sees
    /// the event, with the genuine mouseDown still held) avoids the IPC round-trip
    /// race that broke the earlier frontend-timer approach. The monitor returns
    /// every event untouched so clicks, buttons and hover keep working normally.
    unsafe fn install_drag_monitor(window: &NSWindow) {
        use crate::window::{DRAG_ARMED, SHELF_OPEN};
        use block2::RcBlock;
        use objc2::rc::Retained;
        use objc2_app_kit::{NSEventMask, NSEventType};
        use objc2_foundation::NSPoint;
        use std::ptr::NonNull;

        let target_number = window.windowNumber();
        let block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            let event = event.as_ref();
            let ptr = NonNull::from(event).as_ptr();
            let kind = event.r#type();
            if kind != NSEventType::LeftMouseDown && kind != NSEventType::LeftMouseUp && kind != NSEventType::LeftMouseDragged { return ptr; }
            let win: Option<Retained<NSWindow>> = msg_send![&*event, window];
            let Some(win) = win else { return ptr; };
            if win.windowNumber() != target_number { return ptr; }
            match kind {
                NSEventType::LeftMouseDown => {
                    clear_press();
                    if !SHELF_OPEN.load(Ordering::SeqCst) {
                        retain_event(ptr);
                        let loc: NSPoint = msg_send![&*event, locationInWindow];
                        *PRESS.lock().unwrap_or_else(|p| p.into_inner()) = Some(Press {
                            down: ptr as usize, at: Instant::now(), x: loc.x as f64, y: loc.y as f64,
                        });
                        eprintln!("[tank-drag] mouseDown tracked");
                    }
                }
                NSEventType::LeftMouseDragged => {
                    // Take the press under the lock, release the lock BEFORE calling AppKit:
                    // performWindowDragWithEvent: runs a nested event loop that can re-enter this monitor.
                    let press = {
                        let mut guard = PRESS.lock().unwrap_or_else(|p| p.into_inner());
                        let Some(press) = guard.as_ref() else { return ptr; };
                        if !DRAG_ARMED.load(Ordering::SeqCst) || SHELF_OPEN.load(Ordering::SeqCst) {
                            guard.take()
                        } else {
                            let loc: NSPoint = msg_send![&*event, locationInWindow];
                            let dx = loc.x as f64 - press.x;
                            let dy = loc.y as f64 - press.y;
                            let moved_far = dx * dx + dy * dy > MOVE_TOLERANCE * MOVE_TOLERANCE;
                            let held = press.at.elapsed() >= HOLD;
                            if held || moved_far { guard.take() } else { return ptr; }
                        }
                    };
                    if let Some(press) = press {
                        let down = press.down as *mut NSEvent;
                        if press.at.elapsed() >= HOLD
                            && DRAG_ARMED.load(Ordering::SeqCst)
                            && !SHELF_OPEN.load(Ordering::SeqCst)
                            && !DRAGGING.swap(true, Ordering::SeqCst)
                        {
                            eprintln!("[tank-drag] long press confirmed, starting native window drag");
                            win.performWindowDragWithEvent(&*down);
                            DRAGGING.store(false, Ordering::SeqCst);
                        }
                        release_event(down);
                    }
                }
                NSEventType::LeftMouseUp => clear_press(),
                _ => {}
            }
            ptr
        });
        let mask = NSEventMask::from_bits_retain(
            (1 << NSEventType::LeftMouseDown.0) | (1 << NSEventType::LeftMouseUp.0) | (1 << NSEventType::LeftMouseDragged.0)
        );
        let monitor = NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &block);
        std::mem::forget(monitor);
    }

    pub fn dragging() -> bool { DRAGGING.load(Ordering::SeqCst) }
}

#[cfg(target_os = "macos")]
pub fn native_dragging() -> bool { native_tank::dragging() }
#[cfg(target_os = "macos")]
pub fn native_is_above_dock(ptr: *mut std::ffi::c_void) -> bool { native_tank::is_above_dock(ptr) }
#[cfg(target_os = "macos")]
pub unsafe fn native_surface_front(ptr: *mut std::ffi::c_void) { native_tank::raise_above_dock(ptr); }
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

/// Switch between the readable drawer and saved aquarium size without changing the
/// saved setting. Lower the drawer's window level while it is open so unrelated
/// dialogs aren't hidden; pane showing/dismissing restores the layer.
pub fn present_shelf(tank: &WebviewWindow, open: bool) -> Result<(), Box<dyn std::error::Error>> {
    SHELF_OPEN.store(open, Ordering::SeqCst);
    if !open {
        // Do not reposition the aquarium when restoring from the tray. The saved
        // preset is the user's size, not the drawer's temporary full size.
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
        _ => {}
    }
}
