//! Aggregate typing activity. No key code, character, modifier value or text
//! ever leaves the native callback; only a neutral 500-input milestone is sent.
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TypingStatus { pub supported: bool, pub trusted: bool, pub enabled: bool, pub active: bool }

pub struct Runtime {
    pub enabled: AtomicBool,
    pub active: AtomicBool,
    pub count: AtomicU64,
}

impl Runtime {
    pub fn new() -> Arc<Self> {
        Arc::new(Self { enabled: AtomicBool::new(false), active: AtomicBool::new(false), count: AtomicU64::new(0) })
    }
    pub fn status(&self) -> TypingStatus {
        TypingStatus { supported: supported(), trusted: trusted(), enabled: self.enabled.load(Ordering::SeqCst), active: self.active.load(Ordering::SeqCst) }
    }
}

#[cfg(target_os = "macos")]
fn supported() -> bool { true }
#[cfg(not(target_os = "macos"))]
fn supported() -> bool { false }

#[cfg(target_os = "macos")]
fn trusted() -> bool {
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" { fn AXIsProcessTrusted() -> bool; }
    unsafe { AXIsProcessTrusted() }
}
#[cfg(not(target_os = "macos"))]
fn trusted() -> bool { false }

pub fn set_enabled(runtime: &Arc<Runtime>, enabled: bool) -> Result<TypingStatus, String> {
    if enabled && !supported() { return Err("当前平台暂不支持输入活动计数".into()); }
    if enabled && !trusted() { return Err("需要先在系统设置中允许潮汐窗使用辅助功能".into()); }
    runtime.enabled.store(enabled, Ordering::SeqCst);
    if !enabled { runtime.active.store(false, Ordering::SeqCst); runtime.count.store(0, Ordering::SeqCst); }
    Ok(runtime.status())
}

pub fn set_active(runtime: &Runtime, active: bool) {
    runtime.active.store(active && runtime.enabled.load(Ordering::SeqCst), Ordering::SeqCst);
}

pub fn install(app: AppHandle, runtime: Arc<Runtime>) {
    #[cfg(target_os = "macos")]
    {
        use block2::RcBlock;
        use objc2_app_kit::{NSEvent, NSEventMask};
        use std::ptr::NonNull;
        let block = RcBlock::new(move |event: NonNull<NSEvent>| {
            if !runtime.enabled.load(Ordering::SeqCst) || !runtime.active.load(Ordering::SeqCst) { return; }
            let event = unsafe { event.as_ref() };
            let flags = event.modifierFlags();
            if flags.intersects(objc2_app_kit::NSEventModifierFlags::Command | objc2_app_kit::NSEventModifierFlags::Control | objc2_app_kit::NSEventModifierFlags::Option) { return; }
            let code = event.keyCode();
            if matches!(code, 36 | 48 | 51 | 53 | 123 | 124 | 125 | 126) { return; }
            let count = runtime.count.fetch_add(1, Ordering::Relaxed) + 1;
            if count >= 500 {
                runtime.count.store(0, Ordering::Relaxed);
                let _ = app.emit("typing-milestone", serde_json::json!({ "count": 1 }));
            }
        });
        let mask = NSEventMask::KeyDown;
        let monitor = NSEvent::addGlobalMonitorForEventsMatchingMask_handler(mask, &block);
        std::mem::forget(monitor);
        std::mem::forget(block);
    }
    #[cfg(not(target_os = "macos"))]
    { let _ = (app, runtime); }
}
