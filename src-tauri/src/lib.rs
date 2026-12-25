#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[allow(dead_code)]
mod clipboard;
mod contract;
mod db;
mod memory;
mod metrics;
mod native;
mod porter;
mod window;

use contract::*;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_store::StoreExt;

const MAX_SHELF: usize = 24;
const SAMPLE_INTERVAL: Duration = Duration::from_secs(5);
const HISTORY_DEFAULT: u32 = 120;

pub struct AppState {
    snapshot: Mutex<Snapshot>, environment: Mutex<Environment>,
    worker: Arc<porter::Worker>, porter_dir: Arc<std::path::PathBuf>,
    art_manifest: Mutex<ArtManifest>, layer_op: Mutex<()>,
    _settings: Arc<tauri_plugin_store::Store<tauri::Wry>>,
    db: Arc<db::Database>, db_path: std::path::PathBuf,
    clipboard: Arc<clipboard::Runtime>,
    memory_busy: Arc<AtomicBool>,
    sampler_stop: Arc<AtomicBool>,
    shelf_prev_layer: Mutex<Option<Layer>>,
}
fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true) }

#[tauri::command]
fn snapshot(state: State<'_, AppState>) -> Snapshot { state.snapshot.lock().unwrap_or_else(|p| p.into_inner()).clone() }

#[tauri::command]
fn environment(state: State<'_, AppState>) -> Environment { state.environment.lock().unwrap_or_else(|p| p.into_inner()).clone() }

/// Apply a sampler result to the shared snapshot, persist it to SQLite, and notify windows.
fn record_sample(app: &AppHandle, result: Option<metrics::Resource>) -> Snapshot {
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
    Ok(record_sample(&app, result))
}

/// Background history sampler. Runs off the UI thread and never starts before AppState exists.
fn spawn_sampler(app: AppHandle, stop: Arc<AtomicBool>) {
    let spawned = std::thread::Builder::new().name("tide-sampler".into()).spawn(move || {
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
            record_sample(&app, result);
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
#[tauri::command]
async fn tank_layer_state(app: AppHandle) -> Result<LayerState, String> {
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
    Ok(LayerState { effective: if above_dock { Layer::Surfaces } else if always { Layer::Floating } else { Layer::Normal }, requested: always, detail: if above_dock { "dock" } else { "app" }.to_owned() })
}

#[tauri::command]
fn set_tank_layer(app: AppHandle, layer: Layer) -> Result<LayerState, String> { apply_tank_layer(&app, layer) }

#[tauri::command]
async fn set_shelf_open(app: AppHandle, open: bool) -> Result<(), String> {
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    let state = app.state::<AppState>();
    if open {
        // Remember the exact layer so returning restores the user's choice.
        let current = tank_layer_state(app.clone()).await?;
        *state.shelf_prev_layer.lock().unwrap_or_else(|p| p.into_inner()) = Some(current.effective);
        window::present_shelf(&tank, true).map_err(|_| "无法打开潮汐匣窗口".to_string())?;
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

/// Tell the macOS local drag monitor whether the pointer is currently over a
/// drag-friendly area (canvas, toolbar blank space, HUD background).
#[tauri::command]
fn arm_tank_drag(allowed: bool) {
    window::DRAG_ARMED.store(allowed, Ordering::SeqCst);
}

/// Start a window drag on non-macOS platforms. On macOS the local monitor in
/// `window.rs` starts AppKit's drag synchronously on the real `LeftMouseDown`,
/// so the asynchronous IPC fallback is intentionally a no-op there (calling
/// `start_dragging()` after mouse-down has already been handled is unreliable).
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

/// Browsers don't know when they've received a copy, so the tank nudges the
/// native host after the user copies text. `has_file_url` is cheap and read-only.
#[tauri::command]
fn clipboard_kind() -> &'static str { if native::has_file_url() { "files" } else { "other" } }

#[tauri::command]
fn shelf(state: State<'_, AppState>) -> Vec<ShelvedFile> { state.worker.inner.lock().unwrap_or_else(|p| p.into_inner()).public() }

/// Add file references to the shelf. Shared by the explicit "pick from clipboard"
/// command and the background watcher so both populate the same ledger/DB rows.
fn take_shelf_entries(app: &AppHandle, state: &AppState, origin: ShelfOrigin) -> Result<(Vec<ShelvedFile>, u32), String> {
    let entries = if origin == ShelfOrigin::Bulk { native::pasted(origin)? } else { Vec::new() };
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    let mut skipped = if origin == ShelfOrigin::Bulk { 0 } else { 1 };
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

#[tauri::command]
fn set_weather(state: State<'_, AppState>, city: Option<String>) -> Result<Environment, String> {
    let next = if let Some(city) = city {
        let hint = tauri::async_runtime::block_on(async move {
            tauri::async_runtime::spawn_blocking(move || native::weather_hint(&city, ureq::config::Config::builder().timeout_global(Some(std::time::Duration::from_secs(7))).build(), true)).await.map_err(|_| "天气查询失败")?
        })?;
        Environment { weather: hint.1.first().copied(), hint: Some(hint.0), updated_at: now() }
    } else { Environment { weather: None, hint: None, updated_at: now() } };
    *state.environment.lock().unwrap() = next.clone();
    Ok(next)
}

#[tauri::command]
fn pick_art(state: State<'_, AppState>) -> ArtManifest { state.art_manifest.lock().unwrap().clone() }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    builder = builder
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![open_client_window, tank_layer_state, set_tank_layer, arm_tank_drag, begin_tank_drag, set_tank_scale, set_shelf_open, notify_settings, web_diagnostics, clipboard_kind, snapshot, environment, sample_now, shelf, porter_pick, porter_stage, porter_copy, porter_remove, set_weather, pick_art, metrics_history, metrics_clear_history, storage_stats, relieve_memory, clipboard_state, clipboard_history, clipboard_copy, clipboard_delete, clipboard_clear_history, clipboard_clear_system, clipboard_set_paused])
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
            let ledger = porter::Ledger::load(&database, &cache_dir);
            let manifest: ArtManifest = serde_json::from_str(include_str!("../../src/assets/art/manifest.json")).map_err(|e| e.to_string())?;
            let _ = ArtSlot::parse(serde_json::to_value(&manifest)?)?;
            let sampler_stop = Arc::new(AtomicBool::new(false));
            app.manage(AppState {
                snapshot: Mutex::new(Snapshot { revision: 0, sampled_at: now(), cpu_percent: None, gpu_percent: None, network_down_bps: None, network_up_bps: None, memory_percent: None, disk_free_percent: None, battery_percent: None, charging: None, focus_minutes: 0, platform: Platform::current(), errors: vec!["cpu".into(), "gpu".into(), "memory".into(), "disk".into(), "battery".into()] }),
                environment: Mutex::new(Environment { weather: None, hint: None, updated_at: now() }),
                worker: Arc::new(porter::Worker { inner: Mutex::new(ledger) }), porter_dir: Arc::new(cache_dir), art_manifest: Mutex::new(manifest),
                layer_op: Mutex::new(()), _settings: build_store(app.handle())?,
                db: database.clone(), db_path, clipboard: clipboard_runtime.clone(),
                memory_busy: Arc::new(AtomicBool::new(false)), sampler_stop: sampler_stop.clone(),
                shelf_prev_layer: Mutex::new(None),
            });
            clipboard::spawn_watcher(app.handle().clone(), database, clipboard_runtime);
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
        }
        _ => {}
    });
}
