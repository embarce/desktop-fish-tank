#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[allow(dead_code)]
mod contract;
mod metrics;
mod native;
mod porter;
mod window;

use contract::*;
use std::sync::{Arc, Mutex};
use std::fs;
use contract::Layer;
mod ponder;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_store::StoreExt;

const MAX_SHELF: usize = 24;
pub struct AppState {
    snapshot: Mutex<Snapshot>, environment: Mutex<Environment>,
    worker: Arc<porter::Worker>, porter_dir: Arc<std::path::PathBuf>,
    art_manifest: Mutex<ArtManifest>, layer_op: Mutex<()>, dock_op: Mutex<()>,
    _settings: Arc<tauri_plugin_store::Store<tauri::Wry>>,
}
fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true) }

#[tauri::command]
fn snapshot(state: State<'_, AppState>) -> Snapshot { state.snapshot.lock().unwrap_or_else(|p| p.into_inner()).clone() }

#[tauri::command]
fn environment(state: State<'_, AppState>) -> Environment { state.environment.lock().unwrap_or_else(|p| p.into_inner()).clone() }

/// Measure on a worker, returning in the command; there is no poll on the UI loop.
#[tauri::command]
async fn sample_now(app: AppHandle) -> Result<Snapshot, String> {
    let job = metrics::sample_resources();
    let result = tauri::async_runtime::spawn_blocking(move || job.join().ok()).await.ok().flatten();
    let state = app.state::<AppState>();
    let mut reading = state.snapshot.lock().unwrap_or_else(|p| p.into_inner());
    if let Some(result) = result {
        let mut missing = Vec::new();
        if result.cpu.is_none() { missing.push("cpu".to_owned()); }
        if result.memory.is_none() { missing.push("memory".to_owned()); }
        if result.disk.is_none() { missing.push("disk".to_owned()); }
        metrics::apply_sample(&mut reading, &result, missing);
    }
    reading.revision += 1; reading.sampled_at = now();
    let next = reading.clone(); drop(reading);
    let _ = app.emit("snapshot", next.clone());
    Ok(next)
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
async fn tank_clear_dock(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let _guard = state.dock_op.lock().unwrap_or_else(|p| p.into_inner());
    let tank = app.get_webview_window("tank").ok_or("找不到鱼缸窗口")?;
    #[cfg(target_os = "macos")]
    {
        if !window::native_is_above_dock(tank.ns_window().map_err(|_| "找不到窗口")? as *mut std::ffi::c_void) { return Ok(()); }
        let monitor = tank.primary_monitor().map_err(|_| "无法查询显示器")?.ok_or("找不到显示器")?;
        let scale = monitor.scale_factor();
        let screen = monitor.size(); let screen_origin = monitor.position();
        let pos = tank.outer_position().map_err(|_| "无法查询窗口位置")?;
        let visible = ponder::WindowRectangle { x: (pos.x - screen_origin.x) as f64 / scale, y: (pos.y - screen_origin.y) as f64 / scale, width: 646.0, height: 553.0 };
        let Some(dock) = window::native_dock_bounds() else { return Ok(()); };
        let obstacle = ponder::WindowRectangle { x: dock[0] / scale, y: dock[1] / scale, width: dock[2] / scale, height: dock[3] / scale };
        if let Some(next) = ponder::clear_dock_position(visible, obstacle, 8.0) {
            let x = next.x.clamp(0.0, (screen.width as f64 / scale - 646.0).max(0.0));
            let y = next.y.clamp(0.0, (screen.height as f64 / scale - 553.0).max(0.0));
            tank.set_position(tauri::LogicalPosition::new(x, y)).map_err(|_| "无法避开 Dock")?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = tank;
    Ok(())
}

fn build_store(app: &AppHandle) -> Result<Arc<tauri_plugin_store::Store<tauri::Wry>>, Box<dyn std::error::Error>> {
    Ok(app.store("aquarium.json")?)
}

#[tauri::command]
fn web_diagnostics(level: &str, message: String) { eprintln!("[web {level}] {}", message.chars().take(1600).collect::<String>()); }

#[tauri::command]
fn shelf(state: State<'_, AppState>) -> Vec<ShelvedFile> { state.worker.inner.lock().unwrap_or_else(|p| p.into_inner()).public() }

#[tauri::command]
fn porter_pick(app: AppHandle, state: State<'_, AppState>, origin: ShelfOrigin) -> Result<ShelfUpdate, String> {
    let entries = if origin == ShelfOrigin::Bulk { native::pasted(origin)? } else { Vec::new() };
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    let mut skipped = if origin == ShelfOrigin::Bulk { 0 } else { 1 };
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
                ledger.next_id += 1; ledger.files.push((file, source));
            }
            Err(_) => skipped += 1,
        }
    }
    let shelf = ledger.public();
    let _ = app.emit("porter-shelf", &shelf);
    Ok(ShelfUpdate { shelf, skipped })
}

#[tauri::command]
fn porter_stage(state: State<'_, AppState>, id: u64) -> Result<(), String> {
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    fs::create_dir_all(state.worker_dir()).map_err(|_| "无法创建私有暂存目录")?;
    let dest = state.worker_dir().join(format!("shelf-{id}.bin"));
    porter::copy_file(&mut ledger, id, &dest)?;
    Ok(())
}

impl AppState { fn worker_dir(&self) -> &std::path::Path { &self.porter_dir } }

#[tauri::command]
fn porter_remove(state: State<'_, AppState>, id: u64) -> Result<(), String> {
    let mut ledger = state.worker.inner.lock().unwrap_or_else(|p| p.into_inner());
    if ledger.pending.iter().any(|p| p.id == id && matches!(p.state, TransferState::Copying)) { return Err("正在使用文件，请稍后再移除".into()); }
    if ledger.files.iter().any(|(f, _)| f.id == id && !f.needs_permission) { return Err("请先存入副本再移除".into()); }
    ledger.files.retain(|(file, _)| file.id != id);
    ledger.staged.remove(&id);
    let staged = state.worker_dir().join(format!("shelf-{id}.bin"));
    if staged.exists() { fs::remove_file(&staged).map_err(|_| "文件正被占用，暂未删除")?; }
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
        .invoke_handler(tauri::generate_handler![tank_layer_state, set_tank_layer, tank_clear_dock, web_diagnostics, snapshot, environment, sample_now, shelf, porter_pick, porter_stage, porter_remove, set_weather, pick_art])
        .setup(|app| {
            let cache_dir = app.path().app_cache_dir()?.join("porter");
            fs::create_dir_all(&cache_dir)?;
            let manifest: ArtManifest = serde_json::from_str(include_str!("../../src/assets/art/manifest.json")).map_err(|e| e.to_string())?;
            let _ = ArtSlot::parse(serde_json::to_value(&manifest)?)?;
            app.manage(AppState {
                snapshot: Mutex::new(Snapshot { revision: 0, sampled_at: now(), cpu_percent: None, memory_percent: None, disk_free_percent: None, battery_percent: None, charging: None, focus_minutes: 0, platform: Platform::current(), errors: vec!["cpu".into(), "memory".into(), "disk".into(), "battery".into()] }),
                environment: Mutex::new(Environment { weather: None, hint: None, updated_at: now() }),
                worker: Arc::new(porter::Worker { inner: Mutex::new(porter::Ledger::default()) }), porter_dir: Arc::new(cache_dir), art_manifest: Mutex::new(manifest),
                layer_op: Mutex::new(()), dock_op: Mutex::new(()), _settings: build_store(app.handle())?,
            });
            Ok(())
        }).on_window_event(window::on_window_event);
    let app = builder.build(tauri::generate_context!()).expect("failed to initialize 潮汐窗");
    app.run(|handle, event| {
        if let tauri::RunEvent::Ready = event {
            let handle = handle.clone();
            let _ = handle.clone().run_on_main_thread(move || {
                if let Err(e) = window::configure(&handle) { eprintln!("window configure: {e}"); }
            });
        }
    });
}
