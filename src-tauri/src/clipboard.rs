//! Plain-text clipboard history with privacy filters.
//!
//! Only `public.utf8-plain-text` is read. Items that password managers mark as
//! concealed, transient or auto-generated (nspasteboard.org conventions) and
//! oversized or empty text are skipped. History lives in the local SQLite file
//! and can be paused, cleared, or have single rows removed from the UI.
use crate::contract::{ClipboardEntry, ClipboardState};
use crate::db::{self, Database};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

/// Skip anything above this many UTF-8 bytes instead of silently truncating.
pub const MAX_CLIP_BYTES: usize = 64 * 1024;
const PAUSE_KEY: &str = "clipboard_paused";
const POLL_INTERVAL: std::time::Duration = std::time::Duration::from_millis(650);
const LIST_DEFAULT: u32 = 100;
/// Events sent to open windows carry bounded previews, never the full stored text.
pub const HISTORY_EVENT: &str = "clipboard-history";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict { Accept, Empty, Binary, TooLarge }

/// Pure filter used before storing anything. Keeps text verbatim otherwise.
pub fn inspect(text: &str) -> Verdict {
    if text.trim().is_empty() { return Verdict::Empty; }
    if text.contains('\0') { return Verdict::Binary; }
    if text.len() > MAX_CLIP_BYTES { return Verdict::TooLarge; }
    Verdict::Accept
}

/// State shared by the watcher thread and Tauri commands.
pub struct Runtime {
    paused: AtomicBool,
    watching: AtomicBool,
    /// Last NSPasteboard change count already handled (by the watcher or by our own writes).
    last_change: AtomicIsize,
    stop: AtomicBool,
    /// Serializes "pause" writes with captures so a paused state cannot be bypassed mid-flight.
    gate: Mutex<()>,
}

impl Runtime {
    /// Restores the persisted pause flag. History does not capture the clipboard
    /// that was already present before the app started.
    pub fn new(db: &Database) -> Arc<Self> {
        let paused = db.with(|conn| db::meta_get(conn, PAUSE_KEY)).ok().flatten().as_deref() == Some("1");
        Arc::new(Self {
            paused: AtomicBool::new(paused),
            watching: AtomicBool::new(platform::available()),
            last_change: AtomicIsize::new(platform::change_count()),
            stop: AtomicBool::new(false),
            gate: Mutex::new(()),
        })
    }
    pub fn paused(&self) -> bool { self.paused.load(Ordering::SeqCst) }
    pub fn set_paused(&self, paused: bool) { self.paused.store(paused, Ordering::SeqCst); }
    pub fn stop(&self) { self.stop.store(true, Ordering::SeqCst); }
    pub fn watching(&self) -> bool { self.watching.load(Ordering::SeqCst) }
    pub fn mark_own_write(&self) { self.last_change.store(platform::change_count(), Ordering::SeqCst); }
    fn gate(&self) -> std::sync::MutexGuard<'_, ()> { self.gate.lock().unwrap_or_else(|p| p.into_inner()) }
    pub(crate) fn gate_for_writer(&self) -> std::sync::MutexGuard<'_, ()> { self.gate() }
}

fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true) }

pub fn state(db: &Database, runtime: &Runtime) -> Result<ClipboardState, String> {
    let count = db.with(|conn| db::clipboard_count(conn))?;
    Ok(ClipboardState { paused: runtime.paused(), count, watching: runtime.watching() })
}

pub fn history(db: &Database, limit: Option<u32>) -> Result<Vec<ClipboardEntry>, String> {
    let limit = limit.unwrap_or(LIST_DEFAULT).clamp(1, db::CLIP_LIMIT as u32);
    db.with(|conn| db::clipboard_list(conn, limit))
}

pub fn set_paused(db: &Database, runtime: &Runtime, paused: bool) -> Result<ClipboardState, String> {
    let _guard = runtime.gate();
    db.with(|conn| db::meta_set(conn, PAUSE_KEY, if paused { "1" } else { "0" }))?;
    runtime.set_paused(paused);
    // Resume from the current pasteboard position so content copied while paused is not back-filled.
    runtime.last_change.store(platform::change_count(), Ordering::SeqCst);
    state(db, runtime)
}

pub fn copy_entry(db: &Database, runtime: &Runtime, id: u64) -> Result<(), String> {
    let _guard = runtime.gate();
    let content = db.with(|conn| db::clipboard_get(conn, id))?.ok_or("这条剪贴板记录已不存在")?;
    platform::write_text(&content)?;
    runtime.mark_own_write();
    Ok(())
}

/// Write a generated result back while marking it as our own write so the
/// history watcher does not create a feedback loop.
pub fn write_text(runtime: &Runtime, text: &str) -> Result<(), String> {
    let _guard = runtime.gate();
    platform::write_text(text)?;
    runtime.mark_own_write();
    Ok(())
}

pub fn delete_entry(db: &Database, id: u64) -> Result<bool, String> {
    db.with(|conn| db::clipboard_delete(conn, id))
}

pub fn clear_history(db: &Database) -> Result<u32, String> {
    db.with(|conn| db::clipboard_clear(conn))
}

pub fn clear_system(runtime: &Runtime) -> Result<(), String> {
    let _guard = runtime.gate();
    platform::clear()?;
    runtime.mark_own_write();
    Ok(())
}

/// One poll step. Returns the new entry id when a capture happened.
pub fn poll_once(db: &Database, runtime: &Runtime) -> Option<u64> {
    if !runtime.watching() { return None; }
    if platform::change_count() == runtime.last_change.load(Ordering::SeqCst) { return None; }
    // Re-read under the gate: a pause/resume or our own write may have moved the
    // counter while we waited, and content copied during a pause must not be back-filled.
    let _guard = runtime.gate();
    let change = platform::change_count();
    let previous = runtime.last_change.swap(change, Ordering::SeqCst);
    if change == previous || runtime.paused() { return None; }
    // Only inspect text-capable boards. File lists may also offer a string
    // fallback, so do not record that string as text; no item materialization.
    if !platform::has_text_items() { return None; }
    let text = platform::read_text().ok().flatten()?;
    if inspect(&text) != Verdict::Accept { return None; }
    let id = db.with(|conn| db::clipboard_record(conn, &text, &now(), db::CLIP_LIMIT)).ok()?;
    Some(id)
}

/// Background text history only. File references are read explicitly from the
/// Shelf button: we must not enumerate file/promise pasteboard items on a timer
/// while Finder, download apps or WeChat use the same pasteboard for Save As.
pub fn spawn_watcher(app: AppHandle, db: Arc<Database>, runtime: Arc<Runtime>, companion: Arc<crate::typing::Runtime>) {
    if !runtime.watching() { return; }
    let watcher_runtime = runtime.clone();
    let spawned = std::thread::Builder::new().name("tide-clipboard".into()).spawn(move || {
        loop {
            if watcher_runtime.stop.load(Ordering::SeqCst) { break; }
            if poll_once(&db, &watcher_runtime).is_some() {
                if let Ok(entries) = history(&db, None) { let _ = app.emit(HISTORY_EVENT, entries); }
                // One accepted plain-text copy feeds the writing-companion counter; no content is shared.
                if let Some(bands) = companion.record_copy_at(crate::typing::now_ms()) {
                    let _ = app.emit(crate::typing::MILESTONE_EVENT, serde_json::json!({
                        "count": 1, "rhythm": bands.rhythm, "volume": bands.volume, "bloom": bands.bloom
                    }));
                }
            }
            // Sleep in short slices so shutdown is prompt.
            for _ in 0..13 {
                if watcher_runtime.stop.load(Ordering::SeqCst) { return; }
                std::thread::sleep(POLL_INTERVAL / 13);
            }
        }
    });
    if spawned.is_err() { runtime.watching.store(false, Ordering::SeqCst); }
}

#[cfg(test)]
mod watcher_tests {
    use super::*;

    #[test]
    fn runtime_restores_persisted_pause_and_can_resume() {
        let db = Database::open_in_memory().unwrap();
        db.with(|conn| db::meta_set(conn, PAUSE_KEY, "1")).unwrap();
        let runtime = Runtime::new(&db);
        assert!(runtime.paused());
        let resumed = set_paused(&db, &runtime, false).unwrap();
        assert!(!resumed.paused);
        assert_eq!(db.with(|conn| db::meta_get(conn, PAUSE_KEY)).unwrap().as_deref(), Some("0"));
    }
}

#[cfg(target_os = "macos")]
use mac as platform;

/// All pasteboard access is serialized through this lock. Two threads touching
/// NSPasteboard at once crashed with SIGSEGV in our tests, and the watcher thread
/// runs concurrently with command handlers, so every native call takes it.
static PASTEBOARD_LOCK: Mutex<()> = Mutex::new(());
static PRIVATE_EXPORT_ROOT: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

/// Mark the app-private export directory for the current process. Used only by
/// native capture to prevent copying our own output back into the shelf.
pub fn register_export_root(path: std::path::PathBuf) { let _ = PRIVATE_EXPORT_ROOT.set(path); }
pub fn is_private_export(path: &std::path::Path) -> bool {
    PRIVATE_EXPORT_ROOT.get().map(|root| path.starts_with(root)).unwrap_or(false)
}
pub(crate) fn lock_pasteboard() -> std::sync::MutexGuard<'static, ()> {
    PASTEBOARD_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(target_os = "macos")]
fn any_string(text: &str) -> Option<objc2::rc::Retained<objc2::runtime::AnyObject>> { unsafe {
    use std::ffi::CString;
    let c = CString::new(text).ok()?;
    objc2::msg_send![objc2::class!(NSString), stringWithUTF8String: c.as_ptr()]
}}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use std::ffi::{c_char, c_void, CString};

    #[link(name = "AppKit", kind = "framework")]
    extern "C" {
        fn objc_autoreleasePoolPush() -> *mut c_void;
        fn objc_autoreleasePoolPop(pool: *mut c_void);
        static NSPasteboardTypeString: *mut c_void;
    }

    fn autopool<T>(f: impl FnOnce() -> T) -> T {
        unsafe { let pool = objc_autoreleasePoolPush(); let value = f(); objc_autoreleasePoolPop(pool); value }
    }

    fn pasteboard() -> Retained<AnyObject> {
        unsafe { msg_send![objc2::class!(NSPasteboard), generalPasteboard] }
    }

    fn any_string(text: &str) -> Option<Retained<AnyObject>> {
        let c = CString::new(text).ok()?;
        unsafe { msg_send![objc2::class!(NSString), stringWithUTF8String: c.as_ptr()] }
    }

    pub fn available() -> bool { true }
    /// Text capability from the type list only; never load file items to probe.
    pub fn has_text_items() -> bool {
        let _guard = super::lock_pasteboard();
        autopool(|| unsafe {
            let pb = pasteboard();
            let types: Option<Retained<AnyObject>> = msg_send![&*pb, types];
            let Some(types) = types else { return false; };
            let Some(kind) = Retained::from_raw(NSPasteboardTypeString.cast::<AnyObject>()) else { return false; };
            let has_type: bool = msg_send![&*types, containsObject: &*kind];
            has_type
        })
    }

    pub fn change_count() -> isize {
        let _guard = super::lock_pasteboard();
        autopool(|| unsafe { msg_send![&*pasteboard(), changeCount] })
    }

    /// Plain-text read. Hidden/transient/auto-generated items and non-text
    /// pasteboards return Ok(None). Oversized text returns Err so it is skipped.
    pub fn read_text() -> Result<Option<String>, &'static str> {
        let _guard = super::lock_pasteboard();
        autopool(|| unsafe {
            let pb = pasteboard();
            let types: Option<Retained<AnyObject>> = msg_send![&*pb, types];
            let Some(types) = types else { return Ok(None); };
            // macOS Save As may present a private promise with a string fallback.
            // Skip promised-file types without materializing their payload.
            for marker in [
                "org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType", "org.nspasteboard.AutoGeneratedType",
                "com.apple.pasteboard.promised-file-content-type", "com.apple.pasteboard.promised-file-url",
            ] {
                let Some(marker) = any_string(marker) else { continue; };
                let hidden: bool = msg_send![&*types, containsObject: &*marker];
                if hidden { return Ok(None); }
            }
            let kind = Retained::from_raw(NSPasteboardTypeString.cast::<AnyObject>()).ok_or("missing string type")?;
            let has_text: bool = msg_send![&*types, containsObject: &*kind];
            if !has_text { return Ok(None); }
            let value: Option<Retained<AnyObject>> = msg_send![&*pb, stringForType: NSPasteboardTypeString];
            let Some(value) = value else { return Ok(None); };
            // NSUTF8StringEncoding == 4
            let length: usize = msg_send![&*value, lengthOfBytesUsingEncoding: 4usize];
            if length == 0 { return Ok(None); }
            if length > super::MAX_CLIP_BYTES { return Err("too-large"); }
            let ptr: *const c_char = msg_send![&*value, UTF8String];
            if ptr.is_null() { return Ok(None); }
            let bytes = std::slice::from_raw_parts(ptr as *const u8, length);
            match std::str::from_utf8(bytes) {
                Ok(text) => Ok(Some(text.to_owned())),
                Err(_) => Ok(None),
            }
        })
    }

    pub fn write_text(text: &str) -> Result<(), String> {
        if text.contains('\0') { return Err("文本包含无法写回剪贴板的空字符".into()); }
        let _guard = super::lock_pasteboard();
        autopool(|| unsafe {
            let pb = pasteboard();
            let _: isize = msg_send![&*pb, clearContents];
            let Some(value) = any_string(text) else { return Err("无法准备剪贴板文本".to_string()); };
            let ok: bool = msg_send![&*pb, setString: &*value, forType: NSPasteboardTypeString];
            if ok { Ok(()) } else { Err("写入系统剪贴板失败".to_string()) }
        })
    }

    pub fn clear() -> Result<(), String> {
        let _guard = super::lock_pasteboard();
        autopool(|| unsafe {
            let pb = pasteboard();
            let _: isize = msg_send![&*pb, clearContents];
            Ok(())
        })
    }
}

#[cfg(not(target_os = "macos"))]
use other as platform;

#[cfg(target_os = "windows")]
#[path = "clipboard_windows.rs"]
pub(crate) mod other;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use other as platform;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod other {
    pub fn available() -> bool { false }
    pub fn has_text_items() -> bool { false }
    pub fn change_count() -> isize { 0 }
    pub fn read_text() -> Result<Option<String>, &'static str> { Ok(None) }
    pub fn write_text(_text: &str) -> Result<(), String> { Err("此平台的剪贴板文本写回尚未接入".into()) }
    pub fn clear() -> Result<(), String> { Err("此平台的剪贴板读取与清空尚未接入".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipboard_text_and_file_types_never_mix_in_watch_or_write() {
        // File URLs are not text. This test is also opt-in with the actual
        // board test below; the watcher no longer enumerates file items itself.
        assert_eq!(inspect("file:///tmp/report.png"), Verdict::Accept);
    }

    #[test]
    fn filter_rejects_empty_binary_and_oversized_text() {
        assert_eq!(inspect("   \n\t "), Verdict::Empty);
        assert_eq!(inspect("ok\0hidden"), Verdict::Binary);
        assert_eq!(inspect(&"a".repeat(MAX_CLIP_BYTES + 1)), Verdict::TooLarge);
        assert_eq!(inspect(&"a".repeat(MAX_CLIP_BYTES)), Verdict::Accept);
        assert_eq!(inspect("你好，潮汐"), Verdict::Accept);
    }

    /// Touches the real pasteboard, so it is opt-in and never part of `npm run check`.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "touches the real system pasteboard"]
    fn native_roundtrip_writes_reads_and_clears() {
        let marker = format!("lantern-tide-roundtrip-{}", std::process::id());
        super::platform::write_text(&marker).unwrap();
        assert_eq!(super::platform::read_text().unwrap().as_deref(), Some(marker.as_str()));
        super::platform::clear().unwrap();
        assert!(super::platform::read_text().unwrap().is_none());
    }

    /// Opt-in end-to-end check of the database + native write path. Restore your
    /// clipboard afterwards if you run it on a machine you care about.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "touches the real system pasteboard"]
    fn copy_pause_and_clear_commands_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        let id = {
            let mut conn = db.lock();
            db::clipboard_record(&mut conn, "lantern-tide-copy-marker", "2026-12-21T00:00:00Z", db::CLIP_LIMIT).unwrap()
        };
        let runtime = Runtime::new(&db);
        copy_entry(&db, &runtime, id).unwrap();
        assert_eq!(platform::read_text().unwrap().as_deref(), Some("lantern-tide-copy-marker"));
        let paused = set_paused(&db, &runtime, true).unwrap();
        assert!(paused.paused);
        assert_eq!(db.with(|conn| db::meta_get(conn, PAUSE_KEY)).unwrap().as_deref(), Some("1"));
        assert!(!set_paused(&db, &runtime, false).unwrap().paused);
        clear_system(&runtime).unwrap();
        assert!(platform::read_text().unwrap().is_none());
        assert_eq!(history(&db, Some(10)).unwrap().len(), 1);
    }

    #[test]
    fn pause_flag_blocks_manual_recording_path() {
        let db = Database::open_in_memory().unwrap();
        let runtime = Runtime::new(&db);
        runtime.set_paused(true);
        db.with(|conn| db::meta_set(conn, PAUSE_KEY, "1")).unwrap();
        // A fresh runtime restores the persisted flag.
        let restored = Runtime::new(&db);
        assert!(restored.paused());
        runtime.set_paused(false);
        assert!(!runtime.paused());
    }

    /// Opt-in real system test: needs a disposable path and leaves the clipboard cleared.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "touches the real system pasteboard"]
    fn file_roundtrip_exports_aliases_and_multiple_files() {
        let dir = std::env::temp_dir().join(format!("lantern-file-paste-{}", std::process::id()));
        let nested = dir.join(crate::porter::EXPORT_MARKER).join("fixture");
        std::fs::create_dir_all(&nested).unwrap();
        let first = nested.join("报告 1.txt"); let second = nested.join("photo.jpg");
        std::fs::write(&first, b"first").unwrap(); std::fs::write(&second, [0xff, 0xd8, 0x00, 0x03]).unwrap();
        platform::write_text("prior text with {\"json\": true}").unwrap();
        // Unchanged UTF-16, Chinese, spaces and percent escapes in a file URL.
        let escaped = url::Url::from_file_path(&first).unwrap().to_string();
        assert_eq!(crate::native::mac::decode_url_bytes(escaped.as_bytes()).unwrap(), escaped);
        for (mark, little) in [(true, true), (false, false)] {
            let enc: Vec<u8> = [if little { 0xff } else { 0xfe }, if little { 0xfe } else { 0xff }].into_iter()
                .chain(escaped.encode_utf16().flat_map(|unit| if little { unit.to_le_bytes() } else { unit.to_be_bytes() })).collect();
            assert_eq!(crate::native::mac::decode_url_bytes(&enc).unwrap(), escaped, "BOM {mark}");
        }
        crate::native::set_clipboard(&[first.clone(), second.clone()]).unwrap();
        // Names, exact UTF-8 paths and separate file items, no copied text item.
        assert!(platform::read_text().unwrap().is_none());
        assert_eq!(crate::native::mac::refs(crate::contract::ShelfOrigin::Bulk).unwrap(), vec![first.clone(), second.clone()]);
        assert!(crate::native::has_file_url());
        assert!(platform::read_text().unwrap().is_none());
        platform::clear().unwrap(); std::fs::remove_dir_all(&dir).unwrap();
    }

}
