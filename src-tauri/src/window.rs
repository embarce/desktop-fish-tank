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
    use objc2_app_kit::{NSColor, NSWindow, NSWindowCollectionBehavior as Behavior, NSWindowLevel, NSStatusWindowLevel};
    use std::ffi::c_void;
    pub const TANK_LEVEL: NSWindowLevel = NSStatusWindowLevel + 1;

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
    /// Turn a long press (~320ms) anywhere on the drag-friendly tank surface
    /// into a genuine native window drag. The mouseDown is held briefly: a short
    /// click is replayed to AppKit before mouseUp so taps and buttons behave
    /// normally, while a long press followed by movement hands the *real*
    /// mouseDown to `performWindowDragWithEvent` (synthesized events from async
    /// IPC previously produced "Window move completed without beginning").
    unsafe fn install_drag_monitor(window: &NSWindow) {
        use crate::window::{DRAG_ARMED, SHELF_OPEN};
        use block2::RcBlock;
        use objc2::rc::Retained;
        use objc2_app_kit::{NSApplication, NSEvent, NSEventMask, NSEventType};
        use std::cell::RefCell;
        use std::ptr::NonNull;
        use std::rc::Rc;
        use std::sync::atomic::Ordering;
        use std::time::Instant;

        const HOLD_MS: u128 = 320;
        struct Hold { down: Option<*mut NSEvent>, at: Instant, replaying: bool }
        let hold = Rc::new(RefCell::new(Hold { down: None, at: Instant::now(), replaying: false }));
        let target_number = window.windowNumber();

        unsafe fn redeliver(event: *mut NSEvent) {
            let app: Retained<NSApplication> = msg_send![objc2::class!(NSApplication), sharedApplication];
            let _: () = msg_send![&*app, sendEvent: &*event];
        }
        unsafe fn retain_event(event: *mut NSEvent) { let _: () = msg_send![&*event, retain]; }
        unsafe fn release_event(event: *mut NSEvent) { let _: () = msg_send![&*event, release]; }

        let down_hold = Rc::clone(&hold);
        let down_block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            let event = event.as_ref();
            let ptr = NonNull::from(event).as_ptr();
            if SHELF_OPEN.load(Ordering::SeqCst) || !DRAG_ARMED.load(Ordering::SeqCst) { return ptr; }
            if event.r#type() != NSEventType::LeftMouseDown { return ptr; }
            // A replayed mouseDown must reach the webview unchanged, otherwise
            // short clicks would lose their down event and never fire.
            if down_hold.borrow().replaying { return ptr; }
            let win: Option<Retained<NSWindow>> = msg_send![&*event, window];
            let Some(win) = win else { return ptr; };
            if win.windowNumber() != target_number { return ptr; }
            retain_event(ptr);
            {
                // Drop the borrow before returning to AppKit; nested monitors
                // can re-enter while we hold the event.
                let mut state = down_hold.borrow_mut();
                if let Some(prev) = state.down.take() { release_event(prev); }
                state.down = Some(ptr);
                state.at = Instant::now();
            }
            // Hold it until mouseUp / mouseDragged reveals tap vs long press.
            std::ptr::null_mut()
        });
        let down_mask = NSEventMask::from_bits_retain(1 << NSEventType::LeftMouseDown.0);
        let down_monitor = NSEvent::addLocalMonitorForEventsMatchingMask_handler(down_mask, &down_block);
        std::mem::forget(down_monitor);

        let follow_block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            let event = event.as_ref();
            let ptr = NonNull::from(event).as_ptr();
            let kind = event.r#type();
            if kind != NSEventType::LeftMouseUp && kind != NSEventType::LeftMouseDragged { return ptr; }
            let win: Option<Retained<NSWindow>> = msg_send![&*event, window];
            let Some(win) = win else { return ptr; };
            if win.windowNumber() != target_number { return ptr; }
            // Copy the held state out and release the RefCell borrow before any
            // AppKit call: `sendEvent:` / `performWindowDragWithEvent` can
            // synchronously re-enter our local monitors (RefCell already borrowed).
            let (down, held) = {
                let mut state = hold.borrow_mut();
                match state.down.take() {
                    Some(down) => (Some(down), state.at.elapsed().as_millis() >= HOLD_MS),
                    None => (None, false),
                }
            };
            let Some(down) = down else { return ptr; };
            if kind == NSEventType::LeftMouseDragged && held {
                hold.borrow_mut().replaying = true;
                win.performWindowDragWithEvent(&*down);
                hold.borrow_mut().replaying = false;
                release_event(down);
                return std::ptr::null_mut();
            }
            // Short tap (or a long press released without moving): replay the
            // held mouseDown before this event so the webview sees a normal click.
            hold.borrow_mut().replaying = true;
            redeliver(down);
            hold.borrow_mut().replaying = false;
            release_event(down);
            ptr
        });
        let follow_mask = NSEventMask::from_bits_retain((1 << NSEventType::LeftMouseUp.0) | (1 << NSEventType::LeftMouseDragged.0));
        let follow_monitor = NSEvent::addLocalMonitorForEventsMatchingMask_handler(follow_mask, &follow_block);
        std::mem::forget(follow_monitor);
    }
}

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
