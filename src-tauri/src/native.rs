//! Thin, target-gated adapters. Porter reads references; only `stage` copies bytes.
use crate::contract::{FileCategory, ShelfOrigin, ShelvedFile};
use std::path::{Path, PathBuf};

#[cfg(target_os = "macos")]
#[cfg_attr(not(test), allow(dead_code))]
#[allow(non_camel_case_types)]
pub type CFRef = *mut core::ffi::c_void;

#[cfg(target_os = "macos")]
mod mac {
    use super::{ShelfOrigin, CFRef};
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::msg_send;
    use std::path::PathBuf;
    #[link(name = "AppKit", kind = "framework")]
    extern "C" {
        static NSPasteboardTypeFileURL: *mut core::ffi::c_void;
        fn objc_autoreleasePoolPush() -> *mut core::ffi::c_void;
        fn objc_autoreleasePoolPop(pool: *mut core::ffi::c_void);
    }
    pub fn autopool<T>(f: impl FnOnce() -> T) -> T {
        unsafe { let pool = objc_autoreleasePoolPush(); let value = f(); objc_autoreleasePoolPop(pool); value }
    }
    pub fn refs(origin: ShelfOrigin) -> Result<Vec<PathBuf>, String> {
        autopool(|| unsafe {
            let pb: Retained<AnyObject> = msg_send![objc2::class!(NSPasteboard), generalPasteboard];
            let types: Retained<AnyObject> = msg_send![&*pb, types];
            let kind: Retained<AnyObject> = Retained::from_raw(NSPasteboardTypeFileURL.cast::<AnyObject>()).ok_or("无文件剪贴板类型")?;
            let available: bool = msg_send![&*types, containsObject: &*kind];
            if !available { return Ok(vec![]); }
            let items: Retained<AnyObject> = msg_send![&*pb, pasteboardItems];
            let count: usize = msg_send![&*items, count];
            if count > 32 { return Err("剪贴板中文件过多（上限 32）".into()); }
            let mut result = { let _ = origin; Vec::new() };
            for index in 0..count {
                let item: Retained<AnyObject> = msg_send![&*items, objectAtIndex: index];
                let value: Option<Retained<AnyObject>> = msg_send![&*item, dataForType: NSPasteboardTypeFileURL];
                if let Some(value) = value {
                    let bytes: *const u8 = msg_send![&*value, bytes];
                    let count: usize = msg_send![&*value, length];
                    if count == 0 || count > 16_384 || bytes.is_null() { return Err("文件地址过长或为空".into()); }
                    let url = std::str::from_utf8(std::slice::from_raw_parts(bytes, count)).map_err(|_| "剪贴板文件地址编码无效")?;
                    if let Ok(parsed) = url::Url::parse(url) { if parsed.scheme() == "file" && parsed.host_str().is_none() {
                        if let Ok(path) = parsed.to_file_path() { result.push(path); }
                    } }
                } else { return Err("只支持文件管理器复制，不支持粘贴图片数据".into()); }
            }
            Ok(result)
        })
    }
    /// True when the pasteboard carries at least one public.file-url item.
    pub fn has_file_url() -> bool {
        // This runs on the watcher thread, never on the main thread: AppKit's
        // lazy pasteboard caches are not safe to populate off-main.
        // `types` is a plain snapshot and does not create pasteboard items.
        autopool(|| unsafe {
            let pb: Retained<AnyObject> = msg_send![objc2::class!(NSPasteboard), generalPasteboard];
            let types: Option<Retained<AnyObject>> = msg_send![&*pb, types];
            let Some(types) = types else { return false; };
            let Some(kind) = Retained::from_raw(NSPasteboardTypeFileURL.cast::<AnyObject>()) else { return false; };
            let has_type: bool = msg_send![&*types, containsObject: &*kind];
            has_type
        })
    }
    pub fn _set_bulk_unused(_paths: &[PathBuf]) -> Result<(), String> {
        Err("文件管理器写回适配器未完成，不更改当前剪贴板".into())
    }
    pub fn tick(active: Option<i32>) -> (u64, Option<String>) {
        use std::ffi::c_void;
        #[repr(C)] struct RawCG { x: f64, y: f64, flags: u64 }
        #[link(name = "ApplicationServices", kind = "framework")]
        extern "C" {
            fn CGEventSourceSecondsSinceLastEventType(state: u32, event: u32) -> f64;
            fn CGEventCreate(source: *mut c_void) -> CFRef;
            fn CGEventGetLocation(event: CFRef) -> RawCG;
        }
        #[link(name = "CoreFoundation", kind = "framework")]
        extern "C" { fn CFRelease(value: CFRef); }
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" { fn CGWindowListCopyWindowInfo(option: u32, relative: u32) -> CFRef; }
        unsafe {
            let idle = CGEventSourceSecondsSinceLastEventType(1, 0);
            let event = CGEventCreate(std::ptr::null_mut());
            let pos = CGEventGetLocation(event); CFRelease(event);
                if let Some(_pid) = active {
                let windows = CGWindowListCopyWindowInfo(1 | 16, 0);
                let _ = windows;
            }
            let _ = pos;
            (idle.max(0.0) as u64, None)
        }
    }

}

#[derive(Debug, Clone)]
pub struct RawFile { pub path: PathBuf, pub origin: ShelfOrigin }

pub fn pasted(origin: ShelfOrigin) -> Result<Vec<RawFile>, String> {
    #[cfg(target_os = "macos")]
    { return Ok(mac::refs(origin)?.into_iter().map(|path| RawFile { path, origin }).collect()); }
    #[cfg(not(target_os = "macos"))]
    { let _ = origin; Err("此平台的文件引用读取尚未接入".into()) }
}

/// Cheap probe used by the watcher: does the system pasteboard currently hold a file URL?
pub fn has_file_url() -> bool {
    #[cfg(target_os = "macos")]
    { mac::has_file_url() }
    #[cfg(not(target_os = "macos"))]
    { false }
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn set_clipboard(_origin: &str, _path: &str) -> Result<(), String> {
    Err("跨平台批量写回尚未接入；请使用当前系统文件管理器复制".into())
}

/// Foreground context is deliberately opt-in, read-only, and not stored.
#[cfg_attr(not(test), allow(dead_code))]
fn foreground_key(value: &str) -> Option<String> {
    let lower = value.to_ascii_lowercase();
    if lower.starts_with("code") || lower.contains("vscode") || lower.contains("jetbrains") || lower.contains("zed") || lower.contains("xcode") { Some("focus".into()) }
    else if lower.contains("terminal") || lower.contains("iterm") || lower.contains("warp") { Some("compute".into()) }
    else if lower.contains("music") || lower.contains("spotify") { Some("rest".into()) }
    else { None }
}

pub fn category(file: &Path, is_dir: bool) -> FileCategory {
    if is_dir { return FileCategory::Folder; }
    let ext = file.extension().and_then(|s| s.to_str()).unwrap_or_default().to_ascii_lowercase();
    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "svg" => FileCategory::Image,
        "pdf" | "txt" | "md" | "doc" | "docx" | "pages" | "rtf" | "csv" | "xlsx" => FileCategory::Document,
        "zip" | "rar" | "7z" | "tar" | "gz" => FileCategory::Archive,
        "mp3" | "wav" | "flac" | "m4a" | "ogg" => FileCategory::Audio,
        "mp4" | "mov" | "mkv" | "webm" | "avi" => FileCategory::Video,
        _ => FileCategory::Other,
    }
}

pub fn describe(raw: RawFile, id: u64) -> Result<ShelvedFile, String> {
    if !raw.path.is_absolute() { return Err("非本地绝对路径".into()); }
    let name = raw.path.file_name().and_then(|v| v.to_str()).map(str::to_owned).ok_or("文件名不可读")?;
    if name.starts_with('.') || name.ends_with(".app") || name.ends_with(".exe") || name.ends_with(".lnk") || name.ends_with(".appref-ms") {
        return Err("跳过快捷方式或隐藏项目".into());
    }
    let metadata = std::fs::metadata(&raw.path).map_err(|_| "无法读取文件信息")?;
    let contents = metadata.is_file().then(|| std::fs::read(&raw.path).ok()).flatten();
    let mut needs_permission = raw.origin == ShelfOrigin::Bulk;
    if let Some(bytes) = contents {
        if bytes.iter().take(8192).any(|c| *c == 0) && ["pdf", "docx", "zip", "png", "jpg"].contains(&raw.path.extension().and_then(|v| v.to_str()).unwrap_or_default()) { needs_permission = true; }
    }
    Ok(ShelvedFile { id, name: name.chars().take(96).collect(), category: category(&raw.path, metadata.is_dir()), size: metadata.is_file().then_some(metadata.len()), origin: raw.origin, needs_permission })
}

/// A coarse user-idle hint, never keystrokes or the contents of other applications.
#[cfg_attr(not(test), allow(dead_code))]
pub fn idle_hint() -> (u64, Option<String>) {
    #[cfg(target_os = "macos")]
    { mac::tick(None) }
    #[cfg(not(target_os = "macos"))]
    { (0, None) }
}

pub fn weather_hint(city: &str, transport: ureq::config::Config, allow_network: bool) -> Result<(String, Vec<crate::contract::Weather>), String> {
    if !allow_network { return Err("未开启联网天气".into()); }
    let agent: ureq::Agent = transport.into();
    let place: String = city.chars().filter(|c| c.is_alphanumeric() || c.is_whitespace() || *c == '-').take(48).collect();
    if place.is_empty() { return Err("先填写城市".into()); }
    let endpoint = format!("https://geocoding-api.open-meteo.com/v1/search?name={}&count=1&language=zh&format=json", urlencoding::encode(&place));
    let geo: serde_json::Value = agent.get(&endpoint).call().map_err(|_| "城市查询失败")?.body_mut().with_config().limit(128 * 1024).read_to_vec().ok().and_then(|b| serde_json::from_slice(&b).ok()).ok_or("城市数据不可读")?;
    let location = geo["results"].get(0).ok_or("没有找到这个城市，请用英文或拼音")?;
    let lat = location["latitude"].as_f64().ok_or("缺少纬度")?.clamp(-90.0, 90.0);
    let lon = location["longitude"].as_f64().ok_or("缺少经度")?.clamp(-180.0, 180.0);
    let label = location["name"].as_str().unwrap_or("").chars().take(36).collect::<String>();
    let endpoint = format!("https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,weather_code&timezone=auto&forecast_days=1");
    let weather: serde_json::Value = agent.get(&endpoint).call().map_err(|_| "天气查询失败")?.body_mut().with_config().limit(128 * 1024).read_to_vec().ok().and_then(|b| serde_json::from_slice(&b).ok()).ok_or("天气数据不可读")?;
    let code = weather["current"]["weather_code"].as_u64().ok_or("缺少天气编码")?;
    let kind = match code { 0 | 1 => "clear", 2 | 3 => "cloudy", 45 | 48 => "fog", 51..=67 | 80..=82 => "rain", 71..=77 | 85 | 86 => "snow", 95..=99 => "storm", _ => "wind" };
    let temp = weather["current"]["temperature_2m"].as_f64().map(|v| format!(" · {v:.0}°C")).unwrap_or_default();
    Ok((format!("{label}{temp}"), vec![match kind { "clear" => crate::contract::Weather::Clear, "cloudy" => crate::contract::Weather::Cloudy, "fog" => crate::contract::Weather::Fog, "rain" => crate::contract::Weather::Rain, "snow" => crate::contract::Weather::Snow, "storm" => crate::contract::Weather::Storm, _ => crate::contract::Weather::Wind }]))
}
