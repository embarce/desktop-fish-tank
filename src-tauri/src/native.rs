//! Thin, target-gated adapters. Porter reads references; only `stage` copies bytes.
use crate::contract::{FileCategory, ShelfOrigin, ShelvedFile};
use std::path::{Path, PathBuf};

#[cfg(target_os = "macos")]
#[cfg_attr(not(test), allow(dead_code))]
#[allow(non_camel_case_types)]
pub type CFRef = *mut core::ffi::c_void;

#[cfg(target_os = "macos")]
pub(crate) mod mac {
    use super::{ShelfOrigin, CFRef};
    use crate::clipboard;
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
            let _guard = clipboard::lock_pasteboard();
            let pb: Retained<AnyObject> = msg_send![objc2::class!(NSPasteboard), generalPasteboard];
            let types: Option<Retained<AnyObject>> = msg_send![&*pb, types];
            let Some(types) = types else { return Ok(vec![]); };
            let kind = Retained::from_raw(NSPasteboardTypeFileURL.cast::<AnyObject>()).ok_or("无文件剪贴板类型")?;
            let available: bool = msg_send![&*types, containsObject: &*kind];
            if !available { return Ok(vec![]); }
            let items: Option<Retained<AnyObject>> = msg_send![&*pb, pasteboardItems];
            let Some(items) = items else { return Ok(vec![]); };
            let count: usize = msg_send![&*items, count];
            if count > 32 { return Err("剪贴板中文件过多（上限 32）".into()); }
            let mut result = { let _ = origin; Vec::new() };
            for index in 0..count {
                let item: Retained<AnyObject> = msg_send![&*items, objectAtIndex: index];
                let value: Option<Retained<AnyObject>> = msg_send![&*item, dataForType: &*kind];
                if let Some(value) = value {
                    let bytes: *const u8 = msg_send![&*value, bytes];
                    let count: usize = msg_send![&*value, length];
                    if count == 0 || count > 16_384 || bytes.is_null() { return Err("文件地址过长或为空".into()); }
                    // public.file-url is a property list string and can be
                    // UTF-16 BE or UTF-16 LE as well as UTF-8. Rust's UTF-8
                    // read would make every Finder/iCloud URL look empty.
                    let text = decode_url_bytes(std::slice::from_raw_parts(bytes, count))?;
                    if let Ok(parsed) = url::Url::parse(&text) { if parsed.scheme() == "file" && parsed.host_str().is_none() {
                        if let Ok(path) = parsed.to_file_path() { if !crate::clipboard::is_private_export(&path) { result.push(path); } }
                    } }
                }
            }
            Ok(result)
        })
    }
    pub fn decode_url_bytes(raw: &[u8]) -> Result<String, String> {
        let length: usize = raw.len();
        if length > 4096 { return Err("剪贴板文件地址过长".into()); }
        let units = |little: bool, bytes: &[u8]| bytes.chunks_exact(2).map(|part| if little { u16::from_le_bytes([part[0], part[1]]) } else { u16::from_be_bytes([part[0], part[1]]) }).collect::<Vec<_>>();
        if let Some(rest) = raw.strip_prefix(&[0xff, 0xfe]) { return String::from_utf16(&units(true, rest)).map_err(|_| "剪贴板文件地址编码无效".into()); }
        if let Some(rest) = raw.strip_prefix(&[0xfe, 0xff]) { return String::from_utf16(&units(false, rest)).map_err(|_| "剪贴板文件地址编码无效".into()); }
        let odd_zeroes = raw.iter().skip(1).step_by(2).filter(|b| **b == 0).count();
        let even_zeroes = raw.iter().step_by(2).filter(|b| **b == 0).count();
        if raw.len() % 2 == 0 && raw.iter().any(|b| *b == 0) {
            let little = even_zeroes > odd_zeroes;
            if (if little { even_zeroes } else { odd_zeroes }) > 2 {
                return String::from_utf16(&units(little, raw)).map_err(|_| "剪贴板文件地址编码无效".into());
            }
        }
        std::str::from_utf8(raw).map(str::to_owned).map_err(|_| "剪贴板文件地址编码无效".into())
    }
    pub fn has_file_url() -> bool {
        autopool(|| unsafe {
            let _guard = clipboard::lock_pasteboard();
            let pb: Retained<AnyObject> = msg_send![objc2::class!(NSPasteboard), generalPasteboard];
            let types: Option<Retained<AnyObject>> = msg_send![&*pb, types];
            let Some(types) = types else { return false; };
            let Some(kind) = Retained::from_raw(NSPasteboardTypeFileURL.cast::<AnyObject>()) else { return false; };
            let has_type: bool = msg_send![&*types, containsObject: &*kind];
            has_type
        })
    }
    /// Prepare every URL before clearing. On write failure, restore HTML,
    /// RTF and other previous formats as well as this app's file list.
    pub fn set_file_list(paths: &[PathBuf]) -> Result<(), String> {
        let links: Vec<String> = paths.iter().map(|path| {
            debug_assert!(path.is_absolute());
            if path.to_str().map(|p| p.contains('\0')).unwrap_or(true) { return Err("文件路径包含无法写入剪贴板的字符".to_string()); }
            url::Url::from_file_path(path).map(|url| url.into()).map_err(|_| "无法将文件路径写入系统剪贴板".to_string())
        }).collect::<Result<_, _>>()?;
        let _guard = clipboard::lock_pasteboard();
        autopool(|| unsafe {
            let pb: Retained<AnyObject> = msg_send![objc2::class!(NSPasteboard), generalPasteboard];
            let old: Retained<AnyObject> = msg_send![objc2::class!(NSMutableArray), array];
            if let Some(previous) = msg_send![&*pb, pasteboardItems] {
                let previous: Retained<AnyObject> = previous;
                let count: usize = msg_send![&*previous, count];
                for index in 0..count {
                    let item: Retained<AnyObject> = msg_send![&*previous, objectAtIndex: index];
                    let _: () = msg_send![&*old, addObject: &*item];
                }
            }
            let replacement: Retained<AnyObject> = msg_send![objc2::class!(NSMutableArray), array];
            for link in &links {
                let item: Retained<AnyObject> = msg_send![objc2::class!(NSPasteboardItem), new];
                let ns: Retained<AnyObject> = msg_send![objc2::class!(NSString), stringWithUTF8String: link.as_ptr()];
                let ok: bool = msg_send![&*item, setString: &*ns, forType: NSPasteboardTypeFileURL];
                if !ok { return Err("无法准备文件剪贴板项目".to_string()); }
                let _: () = msg_send![&*replacement, addObject: &*item];
            }
            let before: isize = msg_send![&*pb, changeCount];
            let _: isize = msg_send![&*pb, clearContents];
            let ok: bool = msg_send![&*pb, writeObjects: &*replacement];
            if !ok {
                // Only roll back if no other application replaced the clipboard.
                let after: isize = msg_send![&*pb, changeCount];
                if after == before + 1 {
                    let _: bool = msg_send![&*pb, writeObjects: &*old];
                }
                return Err("无法写入系统文件剪贴板".into());
            }
            Ok(())
        })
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
    #[cfg(target_os = "windows")]
    { return Ok(crate::clipboard::other::capture()?.into_iter().map(|path| RawFile { path, origin }).collect()); }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    { let _ = origin; Err("此平台的文件引用读取尚未接入".into()) }
}

pub fn has_file_url() -> bool {
    #[cfg(target_os = "macos")]
    { mac::has_file_url() }
    #[cfg(target_os = "windows")]
    { crate::clipboard::other::has_file_items() }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    { false }
}

/// Publish only validated exports. Never fall back to names as text.
pub fn set_clipboard(paths: &[PathBuf]) -> Result<(), String> {
    if paths.is_empty() || paths.len() > 32 { return Err("请选择 1–32 个文件复制".into()); }
    for path in paths {
        if !path.is_absolute() || path.file_name().is_none() { return Err("文件路径不可用".into()); }
        let meta = std::fs::symlink_metadata(path).map_err(|_| "文件不可用，请保留副本或重新存入")?;
        if !meta.is_file() || (cfg!(target_os = "windows") && meta.file_type().is_symlink()) {
            return Err("只能复制普通文件，请保留副本或重新存入".into());
        }
    }
    #[cfg(target_os = "macos")]
    { mac::set_file_list(paths) }
    #[cfg(target_os = "windows")]
    { crate::clipboard::other::write_files(paths) }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    { Err("当前系统暂不支持文件复制；请仍从系统文件管理器复制".into()) }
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
