#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[allow(dead_code)]
mod clipboard;
mod conch;
mod contract;
mod db;
mod drag_region;
mod memory;
mod metrics;
mod native;
mod porter;
mod weather;
mod window;
mod typing;

use contract::{ConchFailure, ConchMessage, ConchStatus, *};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri::DragDropEvent;
use tauri_plugin_store::StoreExt;

const MAX_SHELF: usize = 24;
const SAMPLE_INTERVAL: Duration = Duration::from_secs(5);
const HISTORY_DEFAULT: u32 = 120;
const MAX_CODEX_BYTES: usize = 5_000_000;

pub struct AppState {
    snapshot: Mutex<Snapshot>, environment: Mutex<Environment>, weather: Mutex<weather::WeatherState>,
    worker: Arc<porter::Worker>, porter_dir: Arc<std::path::PathBuf>,
    art_manifest: Mutex<ArtManifest>, layer_op: Mutex<()>,
    _settings: Arc<tauri_plugin_store::Store<tauri::Wry>>,
    db: Arc<db::Database>, db_path: std::path::PathBuf,
    clipboard: Arc<clipboard::Runtime>,
    memory_busy: Arc<AtomicBool>,
    typing: Arc<typing::Runtime>,
    sampler_stop: Arc<AtomicBool>,
    shelf_prev_layer: Mutex<Option<Layer>>,
}
fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true) }

#[tauri::command]
fn snapshot(state: State<'_, AppState>) -> Snapshot { state.snapshot.lock().unwrap_or_else(|p| p.into_inner()).clone() }

#[tauri::command]
fn environment(state: State<'_, AppState>) -> Environment { state.environment.lock().unwrap_or_else(|p| p.into_inner()).clone() }

/// Apply a sampler result to the shared snapshot, persist it to SQLite, and notify windows.
fn record_sample(app: &AppHandle, result: Option<metrics::Resource>, ambient: Option<&metrics::Ambient>) -> Snapshot {
    let state = app.state::<AppState>();
    let next = {
        let mut reading = state.snapshot.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(result) = result {
            let mut missing = Vec::new();
            if result.cpu.is_none() { missing.push("cpu".to_owned()); }
            if result.memory.is_none() { missing.push("memory".to_owned()); }
            if result.disk.is_none() { missing.push("disk".to_owned()); }
            metrics::apply_sample(&mut reading, &result, missing);
        }
        if let Some(ambient) = ambient { metrics::apply_ambient(&mut reading, ambient); }
        reading.revision += 1; reading.sampled_at = now();
        reading.clone()
    };
    let point = MetricPoint::from(&next);
    if let Err(error) = state.db.with(|conn| db::insert_metric(conn, &point)) { eprintln!("metrics persist: {error}"); }
    let _ = app.emit("snapshot", next.clone());
    next
}

/// Measure on a worker, returning in the command; there is no poll on the UI loop.
#[tauri::command]
async fn sample_now(app: AppHandle) -> Result<Snapshot, String> {
    let job = metrics::sample_resources();
    let result = tauri::async_runtime::spawn_blocking(move || job.join().ok()).await.ok().flatten();
    let ambient = tauri::async_runtime::spawn_blocking(|| { let mut sampler = metrics::AmbientSampler::new(); sampler.force() }).await.ok();
    Ok(record_sample(&app, result, ambient.as_ref()))
}

/// Background history sampler. Runs off the UI thread and never starts before AppState exists.
fn spawn_sampler(app: AppHandle, stop: Arc<AtomicBool>) {
    let spawned = std::thread::Builder::new().name("tide-sampler".into()).spawn(move || {
        let mut ambient = metrics::AmbientSampler::new();
        loop {
            let mut waited = Duration::ZERO;
            while waited < SAMPLE_INTERVAL {
                if stop.load(Ordering::Relaxed) { return; }
                let slice = Duration::from_millis(250);
                std::thread::sleep(slice);
                waited += slice;
            }
            if stop.load(Ordering::Relaxed) { return; }
            let result = metrics::sample_resources().join().ok();
            let reading = ambient.tick();
            record_sample(&app, result, Some(&reading));
        }
    });
    if spawned.is_err() { eprintln!("metrics sampler thread could not start"); }
}

#[tauri::command]
fn metrics_history(state: State<'_, AppState>, limit: Option<u32>) -> Result<Vec<MetricPoint>, String> {
    state.db.with(|conn| db::recent_metrics(conn, limit.unwrap_or(HISTORY_DEFAULT).clamp(1, 600)))
}

#[tauri::command]
fn metrics_clear_history(state: State<'_, AppState>) -> Result<u32, String> {
    state.db.with(|conn| db::clear_metrics(conn))
}

fn db_size(path: &Path) -> u64 {
    let mut total = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    for suffix in ["-wal", "-shm"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        total = total.saturating_add(fs::metadata(sidecar).map(|m| m.len()).unwrap_or(0));
    }
    total
}

#[tauri::command]
fn storage_stats(state: State<'_, AppState>) -> Result<DbStats, String> {
    let bytes = db_size(&state.db_path);
    state.db.with(|conn| db::stats(conn, bytes))
}

/// Best-effort memory tidy. Never elevates privileges and never reports an estimate as freed.
#[tauri::command]
async fn relieve_memory(app: AppHandle) -> Result<MemoryRelief, String> {
    let busy = { let state = app.state::<AppState>(); state.memory_busy.clone() };
    if busy.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() { return Err("正在整理内存，请稍候".into()); }
    struct Release(Arc<AtomicBool>);
    impl Drop for Release { fn drop(&mut self) { self.0.store(false, Ordering::SeqCst); } }
    let _release = Release(busy);
    tauri::async_runtime::spawn_blocking(memory::relieve_memory).await.map_err(|_| "内存整理线程失败".to_string())
}

#[tauri::command]
fn clipboard_state(state: State<'_, AppState>) -> Result<ClipboardState, String> {
    clipboard::state(&state.db, &state.clipboard)
}

#[tauri::command]
fn clipboard_history(state: State<'_, AppState>, limit: Option<u32>) -> Result<Vec<ClipboardEntry>, String> {
    clipboard::history(&state.db, limit)
}

#[tauri::command]
fn clipboard_copy(state: State<'_, AppState>, id: u64) -> Result<(), String> {
    clipboard::copy_entry(&state.db, &state.clipboard, id)
}

#[tauri::command]
fn clipboard_delete(state: State<'_, AppState>, id: u64) -> Result<bool, String> {
    clipboard::delete_entry(&state.db, id)
}

#[tauri::command]
fn clipboard_clear_history(state: State<'_, AppState>) -> Result<u32, String> {
    clipboard::clear_history(&state.db)
}

#[tauri::command]
fn clipboard_clear_system(state: State<'_, AppState>) -> Result<(), String> {
    clipboard::clear_system(&state.clipboard)
}

#[tauri::command]
fn clipboard_set_paused(state: State<'_, AppState>, paused: bool) -> Result<ClipboardState, String> {
    clipboard::set_paused(&state.db, &state.clipboard, paused)
}

/// Tauri's `is_always_on_top` checks only floating level. Our macOS level also
/// floats above the Dock, so query the real native NSWindow to decide the icon.
/// Tauri runs sync commands on the main thread, which AppKit requires for
/// window level/geometry changes — keep this (and the shelf/layer commands) sync.
#[tauri::command]
fn tank_layer_state(app: AppHandle) -> Result<LayerState, String> {
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    let always = tank.is_always_on_top().map_err(|_| "无法查询层级")?;
    #[cfg(target_os = "macos")]
    let above_dock = {
        let ptr = tank.ns_window().map_err(|_| "无法查询原生层级")?;
        window::native_is_above_dock(ptr as *mut std::ffi::c_void)
    };
    #[cfg(not(target_os = "macos"))]
    let above_dock = false;
    Ok(LayerState {
        effective: if above_dock { Layer::Surfaces } else if always { Layer::Floating } else { Layer::Normal },
        requested: always,
        detail: if above_dock { "dock" } else { "app" }.to_owned(),
    })
}

#[tauri::command]
fn apply_tank_layer(app: &AppHandle, layer: Layer) -> Result<LayerState, String> {
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    let state = app.state::<AppState>();
    let _guard = state.layer_op.lock().unwrap_or_else(|p| p.into_inner());
    #[cfg(target_os = "macos")]
    if layer != Layer::Surfaces {
        // Remove the higher Dock layer before a generic true→false operation.
        tank.set_always_on_top(false).map_err(|_| "无法退出悬浮层级")?;
    }
    tank.set_always_on_top(layer != Layer::Normal).map_err(|_| "无法设置窗口层级")?;
    #[cfg(target_os = "macos")]
    if layer == Layer::Surfaces {
        let ptr = tank.ns_window().map_err(|_| "无法取得原生窗口")?;
        unsafe { window::native_surface_front(ptr as *mut std::ffi::c_void); }
    }
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    let always = tank.is_always_on_top().map_err(|_| "无法查询原生层级")?;
    #[cfg(target_os = "macos")]
    let above_dock = { let ptr = tank.ns_window().map_err(|_| "无法查询原生层级")?; window::native_is_above_dock(ptr as *mut std::ffi::c_void) };
    #[cfg(not(target_os = "macos"))]
    let above_dock = false;
    window::sync_conch_layer(&app, always, above_dock);
    Ok(LayerState { effective: if above_dock { Layer::Surfaces } else if always { Layer::Floating } else { Layer::Normal }, requested: always, detail: if above_dock { "dock" } else { "app" }.to_owned() })
}

#[tauri::command]
fn set_tank_layer(app: AppHandle, layer: Layer) -> Result<LayerState, String> { apply_tank_layer(&app, layer) }

#[tauri::command]
fn set_shelf_open(app: AppHandle, open: bool) -> Result<(), String> {
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    let state = app.state::<AppState>();
    if open {
        // Remember the exact layer so returning restores the user's choice.
        let current = tank_layer_state(app.clone())?;
        *state.shelf_prev_layer.lock().unwrap_or_else(|p| p.into_inner()) = Some(current.effective);
        window::present_shelf(&tank, true).map_err(|_| "无法打开潮汐匣窗口".to_string())?;
        window::sync_conch_layer(&app, false, false);
    } else {
        window::present_shelf(&tank, false).map_err(|_| "无法切换潮汐匣窗口".to_string())?;
        let prev = state.shelf_prev_layer.lock().unwrap_or_else(|p| p.into_inner()).take();
        if matches!(prev, Some(Layer::Floating) | Some(Layer::Surfaces)) {
            if let Ok(layer) = apply_tank_layer(&app, prev.unwrap()) { let _ = app.emit("tank-layer", layer); }
        }
    }
    Ok(())
}

/// Open or focus the standalone resizable client window (pixel-crisp, standard decorations).
#[tauri::command]
fn open_client_window(app: AppHandle) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    if let Some(client) = app.get_webview_window("client") {
        if client.is_minimized().unwrap_or(false) { let _ = client.unminimize(); }
        let _ = client.show();
        let _ = client.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "client", WebviewUrl::App("index.html?view=client".into()))
        .title("潮汐窗 · 鱼缸客户端")
        .inner_size(960.0, 840.0)
        .min_inner_size(640.0, 560.0)
        .resizable(true)
        .decorations(true)
        .transparent(false)
        .visible(true)
        .build()
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// Keep the macOS native instant-drag monitor in sync with the pointer's hover target.
#[tauri::command]
fn arm_tank_drag(allowed: bool) {
    window::DRAG_ARMED.store(allowed, Ordering::SeqCst);
}

/// Start a window drag on non-macOS platforms. On macOS the local monitor in
/// `window.rs` starts AppKit's drag synchronously on the real `LeftMouseDown`,
/// so the asynchronous IPC fallback is intentionally a no-op there.
#[tauri::command]
fn begin_tank_drag(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    { let _ = app; return Ok(()); }
    #[cfg(not(target_os = "macos"))]
    {
        let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
        tank.start_dragging().map_err(|_| "无法拖动鱼缸窗口".into())
    }
}

/// Replace the macOS native drag hit-test with the actual DOM rectangles for
/// the drag handle and brand plaque. Empty means no native drag interception.
#[tauri::command]
fn set_tank_drag_regions(regions: Vec<window::DragRegion>) {
    window::set_drag_regions(regions);
}

/// Arm one replay of the Dragon Gate in the aquarium after the user has
/// permanently unlocked the ceremony once.
#[tauri::command]
fn prepare_koi_leap(app: AppHandle) -> Result<(), String> {
    app.emit("koi-leap-prepared", ()).map_err(|_| "无法通知鱼缸准备迎门".to_string())
}

/// Arm or disarm click-through for the transparent loft band above the tank.
#[tauri::command]
fn set_loft_passthrough(armed: bool) { window::set_loft_passthrough(armed); }

/// Resize the tank window to a scale of its full 640×560 layout and re-park it in
/// the bottom-right corner. The tank window owns the matching CSS scale, so the
/// clamped value is echoed back as an event instead of being applied twice.
#[tauri::command]
fn set_tank_scale(app: AppHandle, scale: f64) -> Result<f64, String> {
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    let clamped = window::clamp_scale(scale);
    window::resize(&tank, clamped, false).map_err(|_| "无法调整鱼缸窗口大小")?;
    let _ = app.emit("tank-scale", clamped);
    Ok(clamped)
}

/// Fan out a freshly saved settings object so an open tank window can swap its
/// residents (fish / turtles / octopuses / swimmers, plus the guardian dragon) live.
#[tauri::command]
fn notify_settings(app: AppHandle, settings: serde_json::Value) -> Result<(), String> {
    let object = settings.as_object().ok_or("设置必须是对象")?;
    if object.len() > 48 { return Err("设置项过多".into()); }
    app.emit("settings-changed", object.clone()).map_err(|e| e.to_string())
}

#[tauri::command]
fn build_store(app: &AppHandle) -> Result<Arc<tauri_plugin_store::Store<tauri::Wry>>, Box<dyn std::error::Error>> {
    Ok(app.store("aquarium.json")?)
}

#[tauri::command]
fn web_diagnostics(level: &str, message: String) { eprintln!("[web {level}] {}", message.chars().take(1600).collect::<String>()); }

/// Preferred operating-system language(s), most preferred first. The UI does
/// the supported-language fallback so native commands never return translated copy.
#[tauri::command]
fn system_locale() -> Vec<String> {
    sys_locale::get_locale().into_iter().collect()
}

#[tauri::command]
fn typing_status(state: State<'_, AppState>) -> typing::TypingStatus { state.typing.status() }

#[tauri::command]
fn typing_set_enabled(state: State<'_, AppState>, enabled: bool) -> typing::TypingStatus {
    typing::set_enabled(&state.typing, enabled)
}

#[tauri::command]
fn typing_set_active(state: State<'_, AppState>, active: bool) { typing::set_active(&state.typing, active); }

const ECHO_STATE_KEY: &str = "echo_state";

#[tauri::command]
fn echo_state(state: State<'_, AppState>) -> Result<EchoState, String> {
    let raw = state.db.with(|conn| db::meta_get(conn, ECHO_STATE_KEY))?;
    let mut echo: EchoState = raw.as_deref().and_then(|value| serde_json::from_str(value).ok()).unwrap_or_default();
    if ![15, 25, 50].contains(&echo.focus.duration_minutes) { echo.focus.duration_minutes = 25; }
    echo.focus.remaining_seconds = echo.focus.remaining_seconds.min(echo.focus.duration_minutes as u64 * 60);
    echo.tide_glow = echo.tide_glow.min(100);
    echo.gold_scale = echo.tide_glow >= 100;
    echo.daily_feed_count = echo.daily_feed_count.min(99);
    echo.daily_feed_day.truncate(echo.daily_feed_day.len().min(10));
    echo.fed_age_seconds = echo.fed_age_seconds.min(21_600);
    echo.rapport = echo.rapport.min(100);
    echo.rapport_day.truncate(echo.rapport_day.len().min(10));
    echo.rapport_mask = echo.rapport_mask.min(7);
    Ok(echo)
}

#[tauri::command]
fn echo_save(state: State<'_, AppState>, echo: EchoState) -> Result<(), String> {
    let mut echo = echo;
    if ![15, 25, 50].contains(&echo.focus.duration_minutes) { echo.focus.duration_minutes = 25; }
    echo.focus.remaining_seconds = echo.focus.remaining_seconds.min(echo.focus.duration_minutes as u64 * 60);
    echo.tide_glow = echo.tide_glow.min(100);
    echo.gold_scale = echo.tide_glow >= 100;
    echo.daily_feed_count = echo.daily_feed_count.min(99);
    echo.daily_feed_day.truncate(echo.daily_feed_day.len().min(10));
    echo.fed_age_seconds = echo.fed_age_seconds.min(21_600);
    echo.rapport = echo.rapport.min(100);
    echo.rapport_day.truncate(echo.rapport_day.len().min(10));
    echo.rapport_mask = echo.rapport_mask.min(7);
    let json = serde_json::to_string(&echo).map_err(|_| "无法保存专注状态".to_string())?;
    state.db.with(|conn| db::meta_set(conn, ECHO_STATE_KEY, &json))
}

/// Browsers don't know when they've received a copy, so the tank nudges the
/// native host after the user copies text. `has_file_url` is cheap and read-only.
#[tauri::command]
fn clipboard_kind() -> &'static str { if native::has_file_url() { "files" } else { "other" } }

#[tauri::command]
fn shelf(state: State<'_, AppState>) -> Vec<ShelvedFile> { state.worker.inner.lock().unwrap_or_else(|p| p.into_inner()).public() }

/// Add file references to the shelf. Shared by the explicit "pick from clipboard"
/// command and the background watcher so both populate the same ledger/DB rows.
fn ingest_shelf_entries(app: &AppHandle, state: &AppState, entries: Vec<native::RawFile>, _origin: ShelfOrigin) -> Result<(Vec<ShelvedFile>, u32), String> {
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    let mut skipped = 0;
    let timestamp = now();
    let mut added = 0u32;
    for entry in entries {
        if ledger.files.len() >= MAX_SHELF { skipped += 1; continue; }
        if ledger.files.iter().any(|(_, path)| path == &entry.path) { continue; }
        let source = entry.path.clone();
        #[cfg(unix)] {
            use std::os::unix::fs::OpenOptionsExt;
            if std::fs::OpenOptions::new().read(true).custom_flags(0x0100).open(&source).is_err() { skipped += 1; continue; }
        }
        match native::describe(entry, ledger.next_id) {
            Ok(mut file) => {
                file.name = source.file_name().unwrap_or_default().to_string_lossy().chars().take(96).collect();
                if file.category == FileCategory::Folder { skipped += 1; continue; }
                let Some(source_text) = source.to_str() else { skipped += 1; continue; };
                // Persist first; only a row that reached SQLite joins the live shelf.
                if state.db.with(|conn| db::shelf_insert(conn, ledger.next_id, &file, source_text, &timestamp)).is_err() { skipped += 1; continue; }
                ledger.next_id += 1; ledger.files.push((file, source));
                added += 1;
            }
            Err(_) => skipped += 1,
        }
    }
    let shelf = ledger.public();
    if added > 0 { let _ = app.emit("porter-shelf", &shelf); }
    Ok((shelf, skipped))
}

fn take_shelf_entries(app: &AppHandle, state: &AppState, origin: ShelfOrigin) -> Result<(Vec<ShelvedFile>, u32), String> {
    let entries = if origin == ShelfOrigin::Bulk { native::pasted(origin)? } else { return Ok((Vec::new(), 1)) };
    ingest_shelf_entries(app, state, entries, origin)
}

#[tauri::command]
fn porter_pick(app: AppHandle, state: State<'_, AppState>, origin: ShelfOrigin) -> Result<ShelfUpdate, String> {
    let (shelf, skipped) = take_shelf_entries(&app, &state, origin)?;
    Ok(ShelfUpdate { shelf, skipped })
}

#[tauri::command]
fn porter_stage(app: AppHandle, state: State<'_, AppState>, id: u64) -> Result<(), String> {
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    fs::create_dir_all(state.worker_dir()).map_err(|_| "无法创建私有暂存目录")?;
    let staged_name = format!("shelf-{id}.bin");
    let dest = state.worker_dir().join(&staged_name);
    porter::copy_file(&mut ledger, id, &dest)?;
    let size = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    if let Err(error) = state.db.with(|conn| db::shelf_mark_staged(conn, id, &staged_name, size)) {
        // Keep disk and database consistent when the metadata write fails.
        let _ = fs::remove_file(&dest);
        ledger.staged.remove(&id);
        ledger.reserved = ledger.reserved.saturating_sub(size);
        ledger.pending.retain(|progress| progress.id != id);
        return Err(error);
    }
    // Drain the synchronous transfer state to the open tank window.
    let progress = ledger.pending.pop_front();
    let shelf = ledger.public();
    drop(ledger);
    if let Some(progress) = progress { let _ = app.emit("porter-progress", progress); }
    let _ = app.emit("porter-shelf", &shelf);
    Ok(())
}

impl AppState { fn worker_dir(&self) -> &std::path::Path { &self.porter_dir } }

/// Remove a failed export only before the OS accepts ownership of it.
fn cleanup_exports(exports: &[std::path::PathBuf]) {
    for path in exports {
        let _ = fs::remove_file(path);
        if let Some(dir) = path.parent() { let _ = fs::remove_dir(dir); }
    }
}

#[tauri::command]
async fn porter_copy(app: AppHandle, state: State<'_, AppState>, ids: Vec<u64>) -> Result<(), String> {
    let clipboard = state.clipboard.clone();
    let worker = state.worker.clone();
    let cache = state.worker_dir().to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let _gate = clipboard.gate_for_writer();
        let ledger = worker.inner.lock().unwrap_or_else(|p| p.into_inner());
        if ids.is_empty() || ids.len() > 32 { return Err("请选择 1–32 个文件复制".into()); }
        let mut exports = Vec::with_capacity(ids.len());
        for id in ids {
            let name = ledger.files.iter().find(|(file, _)| file.id == id).map(|(file, _)| file.name.clone()).ok_or("文件不在潮汐匣内")?;
            match porter::export(&ledger, id, &cache, &name) {
                Ok(path) => exports.push(path),
                Err(error) => { cleanup_exports(&exports); return Err(error); }
            }
        }
        if let Err(error) = native::set_clipboard(&exports) { cleanup_exports(&exports); return Err(error); }
        clipboard.mark_own_write();
        drop(ledger);
        let copied = app.state::<AppState>().worker.inner.lock().unwrap_or_else(|p| p.into_inner()).public();
        let _ = app.emit("porter-shelf", &copied);
        Ok(())
    }).await.map_err(|_| "文件复制任务异常结束".to_string())?
}

#[tauri::command]
fn porter_remove(app: AppHandle, state: State<'_, AppState>, id: u64) -> Result<(), String> {
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    if ledger.pending.iter().any(|p| p.id == id && matches!(p.state, TransferState::Copying)) { return Err("正在使用文件，请稍后再移除".into()); }
    if ledger.files.iter().any(|(f, _)| f.id == id && !f.needs_permission) { return Err("请先存入副本再移除".into()); }
    let staged = state.worker_dir().join(format!("shelf-{id}.bin"));
    let staged_bytes = fs::metadata(&staged).map(|m| m.len()).unwrap_or(0);
    state.db.with(|conn| db::shelf_remove(conn, id))?;
    ledger.files.retain(|(file, _)| file.id != id);
    ledger.staged.remove(&id);
    ledger.reserved = ledger.reserved.saturating_sub(staged_bytes);
    // Recent named exports may be in use by pasted apps. Clean only exports
    // belonging to this shelf item, leaving other files intact.
    let exchange = porter::export_dir(state.worker_dir()).join(format!("f{id}-{}", std::process::id()));
    if exchange.is_dir() { let _ = fs::remove_dir_all(&exchange); }
    if staged.exists() { fs::remove_file(&staged).map_err(|_| "文件正被占用，暂未删除")?; }
    let shelf = ledger.public();
    drop(ledger);
    let _ = app.emit("porter-shelf", &shelf);
    Ok(())
}

const WEATHER_STATE_KEY: &str = "weather_state_v1";

fn now_secs() -> u64 { chrono::Utc::now().timestamp().max(0) as u64 }

/// Store a fresh weather state in memory and in the local `meta` cache, keeping the legacy
/// Environment view in sync for older callers.
fn remember_weather(state: &State<'_, AppState>, next: weather::WeatherState) -> Result<weather::WeatherState, String> {
    let json = serde_json::to_string(&next).map_err(|_| "天气状态无法保存".to_string())?;
    state.db.with(|conn| db::meta_set(conn, WEATHER_STATE_KEY, &json))?;
    let env = Environment {
        weather: weather::contract_weather(&weather::fresh_kind(&next, now_secs())),
        hint: Some(weather::hint_line(&next)),
        updated_at: now(),
    };
    *state.environment.lock().unwrap() = env;
    *state.weather.lock().unwrap() = next.clone();
    Ok(next)
}

#[tauri::command]
fn set_weather(state: State<'_, AppState>, city: Option<String>) -> Result<Environment, String> {
    if city.is_none() {
        let cleared = weather::WeatherState::default();
        let json = serde_json::to_string(&cleared).map_err(|_| "天气状态无法保存".to_string())?;
        state.db.with(|conn| db::meta_set(conn, WEATHER_STATE_KEY, &json))?;
        *state.weather.lock().unwrap() = cleared;
        let next = Environment { weather: None, hint: None, updated_at: now() };
        *state.environment.lock().unwrap() = next.clone();
        return Ok(next);
    }
    let query = city.unwrap();
    let fetched = tauri::async_runtime::block_on(async move {
        tauri::async_runtime::spawn_blocking(move || {
            let places = weather::geocode(&query)?;
            let place = places.into_iter().next().ok_or("没有找到这个城市，请用英文或拼音")?;
            weather::fetch_place(&place)
        }).await.map_err(|_| "天气查询失败".to_string())?
    })?;
    remember_weather(&state, fetched)?;
    Ok(state.environment.lock().unwrap().clone())
}

/// Up to five candidate places for a city name so the user can pick the right one.
#[tauri::command]
fn weather_geocode(query: String) -> Result<Vec<weather::WeatherPlace>, String> {
    weather::geocode(&query)
}

/// Coarse city-level place derived from the caller's public IP (ipwho.is, fallback ipinfo.io).
/// Never precise and never runs unless the user's settings or the first-run flow ask for it.
#[tauri::command]
async fn weather_locate_ip() -> Result<weather::WeatherPlace, String> {
    tauri::async_runtime::spawn_blocking(weather::ip_locate).await.map_err(|_| "IP 定位失败，请手动填写城市".to_string())?
}

/// Fetch the current reading for a chosen place and cache it locally.
#[tauri::command]
fn weather_set_place(state: State<'_, AppState>, place: weather::WeatherPlace) -> Result<weather::WeatherState, String> {
    let fetched = tauri::async_runtime::block_on(async move {
        tauri::async_runtime::spawn_blocking(move || weather::fetch_place(&place)).await.map_err(|_| "天气查询失败".to_string())?
    })?;
    remember_weather(&state, fetched)
}

/// Cached weather state; readings older than six hours come back as `unknown`.
#[tauri::command]
fn weather_state(state: State<'_, AppState>) -> weather::WeatherState {
    let stored = state.weather.lock().unwrap_or_else(|p| p.into_inner()).clone();
    weather::with_freshness(stored, now_secs())
}

// --- dragon-seed koi, the guardian dragon's lock, and companion counters -----

#[tauri::command]
fn koi_state(state: State<'_, AppState>) -> Result<KoiState, String> {
    state.db.with(|conn| Ok(KoiState { seconds: db::koi_seconds(conn)?, unlocked: db::dragon_unlocked(conn)? }))
}

#[tauri::command]
fn koi_progress(state: State<'_, AppState>, seconds: u64) -> Result<(), String> {
    state.db.with(|conn| db::koi_set(conn, seconds, &now()))
}

#[tauri::command]
fn koi_clear(state: State<'_, AppState>) -> Result<(), String> {
    state.db.with(|conn| db::koi_clear(conn))
}

/// A koi leapt the gate: unlock the guardian dragon for good and drop the koi's progress.
#[tauri::command]
fn koi_unlock(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.db.with(|conn| { db::koi_clear(conn)?; db::meta_set(conn, db::DRAGON_UNLOCKED_KEY, "1") })?;
    let _ = app.emit("koi-changed", ());
    Ok(())
}

#[tauri::command]
fn companion_state(state: State<'_, AppState>) -> Result<CompanionState, String> {
    state.db.with(|conn| {
        let first_launch_at = match db::meta_get(conn, db::FIRST_LAUNCH_KEY)? {
            Some(value) => value,
            None => { let stamp = now(); db::meta_set(conn, db::FIRST_LAUNCH_KEY, &stamp)?; stamp }
        };
        Ok(CompanionState {
            first_launch_at,
            run_seconds: db::meta_u64(conn, "run_seconds")?,
            open_days: db::meta_u64(conn, "open_days")?.min(u32::MAX as u64) as u32,
            today_seconds: db::meta_u64(conn, "today_seconds")?,
            last_open_day: db::meta_get(conn, "last_open_day")?.unwrap_or_default(),
        })
    })
}

#[tauri::command]
fn companion_progress(state: State<'_, AppState>, progress: CompanionProgress) -> Result<(), String> {
    state.db.with(|conn| {
        db::meta_set(conn, "run_seconds", &progress.run_seconds.to_string())?;
        db::meta_set(conn, "open_days", &progress.open_days.to_string())?;
        db::meta_set(conn, "today_seconds", &progress.today_seconds.to_string())?;
        db::meta_set(conn, "last_open_day", &progress.last_open_day)
    })
}

// --- species codex ----------------------------------------------------------

#[tauri::command]
fn codex_state(state: State<'_, AppState>) -> Result<Option<String>, String> {
    state.db.with(|conn| db::codex_load(conn))
}

#[tauri::command]
fn species_catalog_seed(state: State<'_, AppState>, json: String) -> Result<usize, String> {
    if json.len() > MAX_CODEX_BYTES { return Err("系统物种目录超过本机上限，未写入".into()); }
    let definitions: Vec<serde_json::Value> = serde_json::from_str(&json).map_err(|_| "系统物种目录格式无效")?;
    state.db.with(|conn| db::species_catalog_seed(conn, &definitions, &now()))
}

/// Save one validated codex document with compare-and-swap on its revision.
#[tauri::command]
fn codex_save(app: AppHandle, state: State<'_, AppState>, json: String, expected_revision: u64) -> Result<u64, String> {
    if json.len() > MAX_CODEX_BYTES { return Err("物种志数据超过本机上限，未写入".into()); }
    let parsed: serde_json::Value = serde_json::from_str(&json).map_err(|_| "物种志数据格式无效，未写入")?;
    if parsed.get("schemaVersion").and_then(|value| value.as_u64()) != Some(1) { return Err("物种志版本不受支持，未写入".into()); }
    let revision = state.db.with(|conn| db::codex_save(conn, &json, expected_revision, &now()))?
        .ok_or_else(|| "物种志已在另一个窗口更新，请重新载入后再试".to_string())?;
    let _ = app.emit("codex-changed", revision);
    Ok(revision)
}

#[tauri::command]
fn open_species_window(app: AppHandle) -> Result<(), String> {
    if let Some(conch) = app.get_webview_window("conch") { let _ = conch.hide(); }
    let species = app.get_webview_window("species").ok_or("找不到物种志窗口")?;
    if species.is_minimized().unwrap_or(false) { let _ = species.unminimize(); }
    species.show().map_err(|_| "无法打开物种志窗口")?;
    species.set_focus().map_err(|_| "无法聚焦物种志窗口")?;
    let _ = app.emit("species-focus", ());
    Ok(())
}

#[tauri::command]
fn scenery_workspace(state: State<'_, AppState>) -> Result<Option<String>, String> {
    state.db.with(|conn| db::scenery_load(conn))
}

#[tauri::command]
fn scenery_workspace_save(app: AppHandle, state: State<'_, AppState>, json: String, expected_revision: u64) -> Result<u64, String> {
    if json.len() > MAX_CODEX_BYTES { return Err("造景方案超过本机上限，未写入".into()); }
    let parsed: serde_json::Value = serde_json::from_str(&json).map_err(|_| "造景方案格式无效，未写入")?;
    if parsed.get("formatVersion").and_then(|value| value.as_u64()) != Some(1) { return Err("造景方案版本不受支持，未写入".into()); }
    let revision = state.db.with(|conn| db::scenery_save(conn, &json, expected_revision, &now()))?
        .ok_or_else(|| "造景方案已在另一个窗口更新，请重新载入后再试".to_string())?;
    let _ = app.emit("scenery-changed", revision);
    Ok(revision)
}

#[tauri::command]
async fn species_generate_image(app: AppHandle, prompt: String, model: String) -> Result<Vec<String>, ConchFailure> {
    tauri::async_runtime::spawn_blocking(move || conch::generate_image(&app, prompt, model))
        .await.map_err(|_| ConchFailure { code: "busy".into(), message: "图像请求线程中断，请再试一次。".into(), retry_after: None })?
}

#[tauri::command]
fn evolution_broadcast(app: AppHandle, payload: serde_json::Value) {
    let _ = app.emit("evolution-cinematic", payload);
}

#[tauri::command]
fn pick_art(state: State<'_, AppState>) -> ArtManifest { state.art_manifest.lock().unwrap().clone() }

// --- Magic conch: local credentials, fixed persona, official OpenAI Responses API ---

#[tauri::command]
fn conch_status(app: AppHandle) -> Result<ConchStatus, String> { conch::status(&app) }

#[tauri::command]
async fn conch_models(base_url: String, api_key: String) -> Result<Vec<String>, ConchFailure> {
    tauri::async_runtime::spawn_blocking(move || conch::fetch_models(&base_url, &api_key))
        .await.map_err(|_| ConchFailure { code: "busy".into(), message: "读取模型列表时线程中断，请再试一次。".into(), retry_after: None })?
}

#[tauri::command]
async fn conch_save_config(app: AppHandle, base_url: String, api_key: String, model: String,
                           max_tokens: Option<u32>, temperature: Option<f64>) -> Result<ConchStatus, ConchFailure> {
    let next = conch::save_config(app.clone(), base_url, api_key, model, max_tokens, temperature).await?;
    let _ = app.emit("conch-status", &next);
    Ok(next)
}

#[tauri::command]
fn conch_remove_config(app: AppHandle) -> Result<ConchStatus, String> {
    let next = conch::remove_config(&app)?;
    let _ = app.emit("conch-status", &next);
    Ok(next)
}

#[tauri::command]
async fn conch_ask(app: AppHandle, messages: Vec<ConchMessage>) -> Result<ConchAnswer, ConchFailure> {
    let _ = app.emit("conch-busy", true);
    let result = conch::ask(app.clone(), messages).await;
    let _ = app.emit("conch-busy", false);
    result
}

/// One-shot clipboard task: the source and result stay in the native layer; the
/// renderer receives only the bounded answer and a status code.
#[tauri::command]
async fn clipboard_quick_action(app: AppHandle, state: State<'_, AppState>, id: u64, task: String, locale: String) -> Result<ConchAnswer, ConchFailure> {
    let content = state.db.with(|conn| db::clipboard_get(conn, id)).ok().flatten()
        .ok_or_else(|| ConchFailure { code: "clipboard-missing".into(), message: "这条剪贴板记录已经不在了。".into(), retry_after: None })?;
    let bounded: String = content.chars().take(6000).collect();
    let en = locale == "en";
    let instruction = match task.as_str() {
        "translate" if en => "Translate the text below into English. Return only the translation.",
        "translate" => "把下面的文本翻译成简体中文。只返回译文，不要解释。",
        "explain" if en => "Explain the error or code below briefly. Return only the explanation.",
        "explain" => "简要解释下面的报错或代码。只返回解释，不要重复原文。",
        "summarize" if en => "Summarize the text below in a few concise bullets. Return only the summary.",
        "summarize" => "用几句话总结下面的文本。只返回总结，不要重复原文。",
        "ask" if en => "Read the text below and respond helpfully in a sentence or two. Return only the reply.",
        _ => "读一读下面这段文字，用简体中文简要回应或说明。只返回回答，不要重复原文。",
    };
    let prompt = format!("{instruction}\n\n---\n{bounded}");
    let answer = conch::ask(app, vec![ConchMessage { role: "user".into(), text: prompt, images: vec![] }]).await?;
    clipboard::write_text(&state.clipboard, &answer.text).map_err(|message| ConchFailure { code: "clipboard-write-failed".into(), message, retry_after: None })?;
    Ok(answer)
}

fn fish_whisper_prompt(facts: &FishWhisperFacts) -> Result<String, ConchFailure> {
    let allowed = |value: &str, values: &[&str]| values.contains(&value);
    if !allowed(&facts.locale, &["zh-CN", "en"])
        || !allowed(&facts.open_minutes_band, &["lt10", "10-30", "30-60", "60plus"])
        || !allowed(&facts.weather_kind, &["clear", "cloudy", "rain", "fog", "snow", "wind", "storm", "unknown"])
        || !allowed(&facts.hardware_band, &["calm", "busy", "surge", "unknown"])
        || !allowed(&facts.focus_band, &["0", "1", "2", "3plus"])
        || !allowed(&facts.files_band, &["0", "1-3", "4plus"])
        || !allowed(&facts.koi_stage, &["none", "fry", "carp", "gold", "dragon"]) {
        return Err(ConchFailure { code: "invalid-facts".into(), message: "鱼语输入不在白名单内。".into(), retry_after: None });
    }
    let encoded = serde_json::to_string(facts).unwrap_or_default();
    let instruction = if facts.locale == "en" {
        "Write exactly one gentle, playful English sentence for a tiny fish in a desktop aquarium. Use only the coarse categories in this JSON. Do not ask questions, do not mention exact counts, numbers, clipboard content, filenames, paths, applications, locations, personal data or the fact that data was sent. Keep it under 18 words."
    } else {
        "给桌面鱼缸里的一条小鱼写一句温和、俏皮的中文短句。只能使用下面 JSON 中的粗粒度类别；不要提问，不要提精确次数、数字、剪贴板内容、文件名、路径、应用、地点、个人信息，也不要提及数据被发送。控制在 36 个汉字以内。"
    };
    Ok(format!("{instruction}\n{encoded}"))
}

#[tauri::command]
async fn fish_whisper_model(app: AppHandle, facts: FishWhisperFacts) -> Result<ConchAnswer, ConchFailure> {
    let prompt = fish_whisper_prompt(&facts)?;
    conch::ask(app, vec![ConchMessage { role: "user".into(), text: prompt, images: vec![] }]).await
}

#[tauri::command]
fn conch_cancel() {
    conch::cancel_inflight();
    conch::next_generation();
}

/// Open or summon the single conch window, placed beside the tank on first open.
/// Sync command: window placement and native level changes need the main thread.
#[tauri::command]
fn conch_open(app: AppHandle) -> Result<(), String> {
    let conch = app.get_webview_window("conch").ok_or("找不到海螺窗口")?;
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    if !conch.is_visible().unwrap_or(false) {
        window::place_conch(&app).map_err(|_| "无法摆放海螺窗口")?;
        let always = tank.is_always_on_top().unwrap_or(true);
        #[cfg(target_os = "macos")]
        let above_dock = tank.ns_window().ok().and_then(|ptr| Some(window::native_is_above_dock(ptr as *mut std::ffi::c_void))).unwrap_or(false);
        #[cfg(not(target_os = "macos"))]
        let above_dock = false;
        window::sync_conch_layer(&app, always, above_dock);
    }
    if conch.is_minimized().unwrap_or(false) { let _ = conch.unminimize(); }
    conch.show().map_err(|_| "无法打开海螺窗口")?;
    conch.set_focus().map_err(|_| "无法聚焦海螺窗口")?;
    let _ = app.emit("conch-focus", ());
    Ok(())
}

/// Hide the conch while entering settings, keeping the in-memory draft until the user closes it.
#[tauri::command]
fn conch_hide(app: AppHandle) -> Result<(), String> {
    if let Some(conch) = app.get_webview_window("conch") { let _ = conch.hide(); }
    Ok(())
}

/// Open settings and point it at the conch card; the conch window stays hidden until summoned again.
#[tauri::command]
fn open_settings_section(app: AppHandle, section: String) -> Result<(), String> {
    if let Some(conch) = app.get_webview_window("conch") { let _ = conch.hide(); }
    if let Some(settings) = app.get_webview_window("settings") {
        if settings.is_minimized().unwrap_or(false) { let _ = settings.unminimize(); }
        settings.show().map_err(|_| "无法打开设置窗口")?;
        settings.set_focus().map_err(|_| "无法聚焦设置窗口")?;
    }
    app.emit("settings-section", section).map_err(|_| "无法定位设置卡片")?;
    Ok(())
}

#[tauri::command]
fn open_tank_mixer(app: AppHandle) -> Result<(), String> {
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    if tank.is_minimized().unwrap_or(false) { let _ = tank.unminimize(); }
    tank.show().map_err(|_| "无法显示鱼缸窗口")?;
    tank.set_focus().map_err(|_| "无法聚焦鱼缸窗口")?;
    app.emit("open-tank-mixer", ()).map_err(|_| "无法打开潮声混音".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    builder = builder
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .on_webview_event(|webview, event| {
            if webview.label() != "tank" { return; }
            let handle = webview.app_handle();
            match event {
                tauri::WebviewEvent::DragDrop(DragDropEvent::Enter { paths, .. }) => {
                    let _ = handle.emit("porter-drag", serde_json::json!({ "active": true, "count": paths.len() }));
                }
                tauri::WebviewEvent::DragDrop(DragDropEvent::Leave) => { let _ = handle.emit("porter-drag", serde_json::json!({ "active": false, "count": 0 })); }
                tauri::WebviewEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                    if let Some(state) = handle.try_state::<AppState>() {
                        let entries: Vec<native::RawFile> = paths.iter().cloned().map(|path| native::RawFile { path, origin: ShelfOrigin::Bulk }).collect();
                        match ingest_shelf_entries(handle, &state, entries, ShelfOrigin::Bulk) {
                            Ok((shelf, skipped)) => {
                                let added = shelf.len();
                                let _ = handle.emit("porter-drop", serde_json::json!({ "accepted": true, "count": added, "skipped": skipped }));
                            }
                            Err(_) => { let _ = handle.emit("porter-drop", serde_json::json!({ "accepted": false, "count": 0, "skipped": paths.len() })); }
                        }
                    }
                    let _ = handle.emit("porter-drag", serde_json::json!({ "active": false, "count": 0 }));
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![open_client_window, arm_tank_drag, tank_layer_state, set_tank_layer, begin_tank_drag, set_tank_drag_regions, prepare_koi_leap, set_tank_scale, set_loft_passthrough, set_shelf_open, notify_settings, web_diagnostics, system_locale, typing_status, typing_set_enabled, typing_set_active, echo_state, echo_save, clipboard_kind, snapshot, environment, sample_now, shelf, porter_pick, porter_stage, porter_copy, porter_remove, set_weather, weather_geocode, weather_locate_ip, weather_set_place, weather_state, pick_art, metrics_history, metrics_clear_history, storage_stats, relieve_memory, clipboard_state, clipboard_history, clipboard_copy, clipboard_delete, clipboard_clear_history, clipboard_clear_system, clipboard_set_paused, clipboard_quick_action, fish_whisper_model, koi_state, koi_progress, koi_clear, koi_unlock, companion_state, companion_progress, codex_state, codex_save, species_catalog_seed, open_species_window, species_generate_image, evolution_broadcast, scenery_workspace, scenery_workspace_save, conch_status, conch_models, conch_save_config, conch_remove_config, conch_ask, conch_cancel, conch_open, conch_hide, open_settings_section, open_tank_mixer])
        .setup(|app| {
            let cache_dir = app.path().app_cache_dir()?.join("porter");
            fs::create_dir_all(&cache_dir)?;
            let export_dir = porter::export_dir(&cache_dir);
            fs::create_dir_all(&export_dir)?;
            clipboard::register_export_root(fs::canonicalize(&export_dir)?);
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("lantern-tide.sqlite3");
            let database = Arc::new(db::Database::open(&db_path)?);
            let clipboard_runtime = clipboard::Runtime::new(&database);
            let typing_runtime = typing::Runtime::new();
            let ledger = porter::Ledger::load(&database, &cache_dir);
            let manifest: ArtManifest = serde_json::from_str(include_str!("../../src/assets/art/manifest.json")).map_err(|e| e.to_string())?;
            let _ = ArtSlot::parse(serde_json::to_value(&manifest)?)?;
            let sampler_stop = Arc::new(AtomicBool::new(false));
            let cached_weather: weather::WeatherState = database.with(|conn| db::meta_get(conn, WEATHER_STATE_KEY)).ok().flatten()
                .and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default();
            let cached_kind = weather::fresh_kind(&cached_weather, now_secs());
            let initial_environment = if cached_weather.fetched_at_secs > 0 {
                Environment { weather: weather::contract_weather(&cached_kind), hint: Some(weather::hint_line(&cached_weather)), updated_at: now() }
            } else {
                Environment { weather: None, hint: None, updated_at: now() }
            };
            app.manage(AppState {
                snapshot: Mutex::new(Snapshot { revision: 0, sampled_at: now(), cpu_percent: None, gpu_percent: None, network_down_bps: None, network_up_bps: None, memory_percent: None, disk_free_percent: None, battery_percent: None, charging: None, device_temp_c: None, thermal_state: None, fan_rpm_percent: None, focus_minutes: 0, platform: Platform::current(), errors: vec!["cpu".into(), "gpu".into(), "memory".into(), "disk".into(), "battery".into(), "charging".into(), "temperature".into(), "thermal-state".into()] }),
                environment: Mutex::new(initial_environment),
                weather: Mutex::new(cached_weather),
                worker: Arc::new(porter::Worker { inner: Mutex::new(ledger) }), porter_dir: Arc::new(cache_dir), art_manifest: Mutex::new(manifest),
                layer_op: Mutex::new(()), _settings: build_store(app.handle())?,
                db: database.clone(), db_path, clipboard: clipboard_runtime.clone(),
                memory_busy: Arc::new(AtomicBool::new(false)), sampler_stop: sampler_stop.clone(),
                typing: typing_runtime.clone(),
                shelf_prev_layer: Mutex::new(None),
            });
            clipboard::spawn_watcher(app.handle().clone(), database, clipboard_runtime, typing_runtime);
            spawn_sampler(app.handle().clone(), sampler_stop);
            Ok(())
        }).on_window_event(window::on_window_event);
    let app = builder.build(tauri::generate_context!()).expect("failed to initialize 潮汐窗");
    app.run(|handle, event| match event {
        tauri::RunEvent::Ready => {
            let handle = handle.clone();
            let _ = handle.clone().run_on_main_thread(move || {
                if let Err(e) = window::configure(&handle) { eprintln!("window configure: {e}"); }
            });
        }
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
            if let Some(state) = handle.try_state::<AppState>() {
                state.sampler_stop.store(true, Ordering::Relaxed);
                state.clipboard.stop();
            }
            conch::cancel_inflight();
        }
        _ => {}
    });
}
