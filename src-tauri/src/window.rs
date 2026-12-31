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
/// Opening the expanded drawer may clamp the native window into the work area.
/// Restore the aquarium's original corner when the drawer closes.
static SHELF_PREV_POSITION: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
static RECORD_MOVES: AtomicBool = AtomicBool::new(true);
static DRAG_REGIONS: std::sync::Mutex<Vec<crate::drag_region::DragRect>> = std::sync::Mutex::new(Vec::new());
/// Kept in sync by the web view as the pointer moves: true over the canvas,
/// the toolbar's blank space, the metrics bar and other drag-friendly areas.
/// Read synchronously on the real `LeftMouseDown`, so dragging starts at once.
pub static DRAG_ARMED: AtomicBool = AtomicBool::new(true);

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

#[cfg(target_os = "macos")]
fn drag_region_at(x: f64, y: f64) -> bool {
    let regions = DRAG_REGIONS.lock().unwrap_or_else(|p| p.into_inner());
    crate::drag_region::hit(&regions, x, y)
}

/// The aquarium keeps its 640×560 logical layout (a 2× backing for the
/// 320×280 pixel grid) and scales with the tank preset. The transparent upper
/// activity band and the 30px status bar scale/stay fixed respectively, so the
/// window is `TANK_WIDTH * scale` by
/// `(TANK_HEIGHT + LOFT_HEIGHT) * scale + TIP_HEIGHT + METRICS_HEIGHT`.
/// Layout top-to-bottom: notice band (44px) → upper activity band
/// (`80px * scale`) → tank (scaled) → status bar (30px).
/// Must stay in sync with `tauri.conf.json` (`windows[0].width/height`) and
/// `.tide-root` in `tank.ts`.
const TIP_HEIGHT: f64 = 44.0;
const METRICS_HEIGHT: f64 = 30.0;
/// 40 logical px at the 2× backing scale: the loft where a few fish come up to play.
const LOFT_HEIGHT: f64 = 80.0;
const TANK_WIDTH: f64 = 640.0;
const TANK_HEIGHT: f64 = 560.0;

fn window_size(scale: f64) -> (f64, f64) {
    (TANK_WIDTH * scale, (TANK_HEIGHT + LOFT_HEIGHT) * scale + TIP_HEIGHT + METRICS_HEIGHT)
}

/// Armed by the web view whenever the loft band is purely decorative (no modal
/// sheet covering the window). The band only carries visiting pixel fish, so it
/// must let clicks fall through to whatever is behind the tank.
static LOFT_PASSTHROUGH: AtomicBool = AtomicBool::new(false);

pub fn set_loft_passthrough(armed: bool) { LOFT_PASSTHROUGH.store(armed, Ordering::SeqCst); }

/// Poll the cursor while the tank is visible and toggle native mouse pass-through
/// on the transparent top band. `set_ignore_cursor_events` applies to the whole
/// window, so the hit test is derived from the real window frame each tick and
/// only flips when the pointer actually crosses the band's bottom edge.
fn start_loft_passthrough(app: AppHandle) {
    let _ = std::thread::Builder::new().name("loft-passthrough".into()).spawn(move || {
        let mut ignoring = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(45));
            let Some(tank) = app.get_webview_window("tank") else { continue; };
            if !tank.is_visible().unwrap_or(false) {
                if ignoring { let _ = tank.set_ignore_cursor_events(false); ignoring = false; }
                continue;
            }
            let (Ok(pos), Ok(size), Ok(cursor)) = (tank.outer_position(), tank.outer_size(), tank.cursor_position()) else { continue; };
            let scale = size.width as f64 / TANK_WIDTH;
            // Everything above the tank is a transparent view (notice strip + activity band),
            // so clicks there belong to whatever sits behind the tank window.
            let band = TIP_HEIGHT + LOFT_HEIGHT * scale;
            let left = pos.x as f64;
            let top = pos.y as f64;
            let inside = LOFT_PASSTHROUGH.load(Ordering::SeqCst)
                && cursor.x >= left && cursor.x < left + size.width as f64
                && cursor.y >= top && cursor.y < top + band;
            if inside != ignoring && tank.set_ignore_cursor_events(inside).is_ok() { ignoring = inside; }
        }
    });
}
/// Gap kept between the tank and the right/bottom edge of the work area.
const TANK_MARGIN: f64 = 13.0;
/// Scale used when nothing has been persisted yet: the desktop-pet size.
pub const DEFAULT_TANK_SCALE: f64 = 0.5;
pub const MIN_TANK_SCALE: f64 = 0.5;
pub const MAX_TANK_SCALE: f64 = 1.0;
pub const SHELF_SCALE: f64 = MAX_TANK_SCALE;

/// Pixel art only stays crisp at integer multiples; snap to the two real presets.
/// Anything non-finite falls back to the desktop-pet size.
pub fn clamp_scale(scale: f64) -> f64 {
    if scale.is_finite() { if scale >= 0.75 { MAX_TANK_SCALE } else { MIN_TANK_SCALE } } else { DEFAULT_TANK_SCALE }
}

#[cfg(target_os = "macos")]
mod native_tank {
    use std::sync::atomic::Ordering;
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
    /// Arm a window drag on drag-friendly surfaces the way Chromium does it:
    /// remember the real `LeftMouseDown` and only hand it to AppKit's
    /// `performWindowDragWithEvent` once the pointer has actually moved.
    ///
    /// Calling `performWindowDragWithEvent` on every mouse-down made AppKit log
    /// "Window move completed without beginning" for each press: a plain click
    /// on a fish, a prop or the water started a drag session that the Window
    /// Server ended before it had properly begun. Waiting for a small movement
    /// threshold keeps clicks as clicks for the webview and starts a real drag
    /// only when the user is actually dragging the tank.
    unsafe fn install_drag_monitor(window: &NSWindow) {
        use block2::RcBlock;
        use objc2::rc::Retained;
        use objc2_app_kit::{NSEvent, NSEventMask, NSEventType};
        use std::cell::RefCell;
        use std::ptr::NonNull;
        use std::rc::Rc;

        /// Pointer travel (in points) before a press turns into a window drag.
        const DRAG_THRESHOLD: f64 = 4.0;

        let target_number = window.windowNumber();
        let pending: Rc<RefCell<Option<(Retained<NSEvent>, f64, f64)>>> = Rc::new(RefCell::new(None));
        let block = RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
            let ptr = event.as_ptr();
            let event = event.as_ref();
            let kind = event.r#type();
            if kind == NSEventType::LeftMouseDown {
                let win: Option<Retained<NSWindow>> = msg_send![event, window];
                let Some(win) = win else { return ptr; };
                if win.windowNumber() != target_number { return ptr; }
                let loc = event.locationInWindow();
                let frame = win.frame();
                // AppKit's locationInWindow has a bottom-left origin; DOM rects use top-left.
                let x = loc.x;
                let y = frame.size.height - loc.y;
                if super::DRAG_ARMED.load(Ordering::SeqCst) || super::drag_region_at(x, y) {
                    // Keep the press for the webview (clicks still work) and remember
                    // where it started; the drag itself starts on the first real move.
                    if let Some(down) = Retained::retain(ptr) {
                        *pending.borrow_mut() = Some((down, loc.x, loc.y));
                    }
                }
                return ptr;
            }
            if kind == NSEventType::LeftMouseDragged {
                let distance = pending.borrow().as_ref().map(|(_, sx, sy)| {
                    let loc = event.locationInWindow();
                    (loc.x - sx).hypot(loc.y - sy)
                });
                let Some(distance) = distance else { return ptr; };
                if distance < DRAG_THRESHOLD { return ptr; }
                let Some((down, _, _)) = pending.borrow_mut().take() else { return ptr; };
                let win: Option<Retained<NSWindow>> = msg_send![event, window];
                if let Some(win) = win {
                    if win.windowNumber() == target_number { win.performWindowDragWithEvent(&down); }
                }
                return std::ptr::null_mut();
            }
            if kind == NSEventType::LeftMouseUp {
                pending.borrow_mut().take();
            }
            ptr
        });
        let mask = NSEventMask::from_bits_retain(
            (1 << NSEventType::LeftMouseDown.0)
                | (1 << NSEventType::LeftMouseDragged.0)
                | (1 << NSEventType::LeftMouseUp.0),
        );
        let monitor = NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &block);
        // Lives for the desktop pet's lifetime; leaking the handle avoids a
        // window <-> block retain cycle and Send/Sync wrappers on AppKit objects.
        std::mem::forget(monitor);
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
    let (width, height) = window_size(scale);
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

/// Expand the shelf to its readable layout, then restore the aquarium's exact
/// previous position when the user closes it. Lower the window level while the
/// shelf is open so unrelated dialogs aren't hidden.
pub fn present_shelf(tank: &WebviewWindow, open: bool) -> Result<(), Box<dyn std::error::Error>> {
    if !open {
        let (width, height) = window_size(stored_scale(&tank.app_handle()));
        let position = SHELF_PREV_POSITION.lock().unwrap_or_else(|p| p.into_inner()).take();
        let factor = tank.primary_monitor()?.map(|monitor| monitor.scale_factor()).unwrap_or(1.0);
        RECORD_MOVES.store(false, Ordering::SeqCst);
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            tank.set_size(tauri::LogicalSize::new(width, height))?;
            if let Some((x, y)) = position {
                tank.set_position(tauri::LogicalPosition::new(x as f64 / factor, y as f64 / factor))?;
            }
            Ok(())
        })();
        RECORD_MOVES.store(true, Ordering::SeqCst);
        result?;
        return Ok(());
    }
    let position = tank.outer_position()?;
    *SHELF_PREV_POSITION.lock().unwrap_or_else(|p| p.into_inner()) = Some((position.x, position.y));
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
    start_loft_passthrough(app.clone());
    Ok(())
}

const CONCH_WIDTH: f64 = 380.0;
const CONCH_HEIGHT: f64 = 500.0;

/// First-open placement: default to the centre of the work area (same feel as the
/// settings window) so the tank never covers it; fall back to positions beside the
/// tank only when the centre would overlap it, and clamp inside the work area.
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
    let overlaps_tank = |x: f64, y: f64| x < tx + tw && x + CONCH_WIDTH > tx && y < ty + th && y + CONCH_HEIGHT > ty;
    let centre = (wx + (ww - CONCH_WIDTH) / 2.0, wy + (wh - CONCH_HEIGHT) / 2.0);
    let candidates = [
        centre,
        (tx + (tw - CONCH_WIDTH) / 2.0, ty - CONCH_HEIGHT - gap),
        (tx - CONCH_WIDTH - gap, ty + (th - CONCH_HEIGHT) / 2.0),
        (tx + tw + gap, ty + (th - CONCH_HEIGHT) / 2.0),
        (tx + (tw - CONCH_WIDTH) / 2.0, ty + th + gap),
    ];
    let (mut x, mut y) = candidates[0];
    for (cx, cy) in candidates {
        if fits(cx, cy) && !overlaps_tank(cx, cy) { x = cx; y = cy; break; }
    }
    let clamp = |value: f64, min: f64, max: f64| value.clamp(min, (max - min).max(0.0) + min);
    x = clamp(x, wx, wx + ww - CONCH_WIDTH);
    y = clamp(y, wy, wy + wh - CONCH_HEIGHT);
    let _ = conch.set_size(tauri::LogicalSize::new(CONCH_WIDTH, CONCH_HEIGHT));
    conch.set_position(tauri::LogicalPosition::new(x, y))?;
    Ok(())
}

/// Mirror the tank's always-on-top state onto the conch window. Deliberately
/// keeps Tauri's floating level instead of the tank's dock-level: at
/// NSStatusWindowLevel the conch window covered the macOS pinyin candidate
/// window, blocking IME input.
pub fn sync_conch_layer(app: &AppHandle, always_on_top: bool, above_dock: bool) {
    let _ = above_dock;
    if let Some(conch) = app.get_webview_window("conch") {
        let _ = conch.set_always_on_top(always_on_top);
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
        // The species window is kept alive so reopening is instant and never loses a draft.
        ("species", WindowEvent::CloseRequested { api, .. }) => {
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
