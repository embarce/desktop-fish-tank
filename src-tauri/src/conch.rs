//! Magic conch: local credential storage, user-chosen OpenAI-compatible endpoint,
//! plain conversation (no fixed persona) and optional image inputs.
//! Only this module can read the API key. No key, request body, reply text or
//! provider payload may ever be logged or returned to the webview.
use crate::contract::{ConchAnswer, ConchFailure, ConchMessage, ConchStatus};
use serde_json::{json, Value};
use std::io::Read;
#[cfg(all(not(debug_assertions), not(any(target_os = "macos", target_os = "windows"))))]
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri_plugin_store::StoreExt;

#[cfg_attr(debug_assertions, allow(dead_code))]
const SERVICE: &str = "studio.lanterntide.aquarium.conch";
#[cfg_attr(debug_assertions, allow(dead_code))]
const ACCOUNT: &str = "openai-api-key";
const MAX_MESSAGES: usize = 10;
const MAX_INPUT_CHARS: usize = 8_000;
const MAX_IMAGES: usize = 3;
const MAX_IMAGE_BYTES: usize = 1_048_576;
const MAX_OUTPUT_TOKENS: u32 = 2048;
const MAX_REPLY_CHARS: usize = 2_000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(45);
const TEST_TIMEOUT: Duration = Duration::from_secs(20);
/// User-tunable request parameters, stored in the local conch config.
const MIN_OUTPUT_TOKENS: u32 = 64;
const MAX_ALLOWED_OUTPUT_TOKENS: u32 = 8_192;

fn sanitize_max_tokens(value: Option<u32>) -> u32 {
    value.map(|n| n.clamp(MIN_OUTPUT_TOKENS, MAX_ALLOWED_OUTPUT_TOKENS)).unwrap_or(MAX_OUTPUT_TOKENS)
}
fn sanitize_temperature(value: Option<f64>) -> Option<f64> {
    value.filter(|t| t.is_finite()).map(|t| t.clamp(0.0, 2.0))
}
/// Read the stored parameters, falling back to defaults for older configs.
fn stored_params(entry: &Value) -> (u32, Option<f64>) {
    let max_tokens = entry.get("maxTokens").and_then(Value::as_u64).and_then(|v| u32::try_from(v).ok());
    (sanitize_max_tokens(max_tokens), sanitize_temperature(entry.get("temperature").and_then(Value::as_f64)))
}
/// Aggregator catalogues (OpenRouter et al.) list hundreds of models with full metadata.
const MODELS_BODY_LIMIT: u64 = 8 * 1024 * 1024;
const MAX_MODELS: usize = 1_000;

/// One request in flight at a time, plus a generation counter incremented when
/// the conch window closes so a late blocking response is never written back.
static BUSY: AtomicBool = AtomicBool::new(false);
static GENERATION: AtomicU64 = AtomicU64::new(1);
static CANCELLED: AtomicBool = AtomicBool::new(false);

/// Take the one-in-flight slot. Dropping the guard releases it.
#[derive(Debug)]
struct BusyGuard;
impl Drop for BusyGuard { fn drop(&mut self) { BUSY.store(false, Ordering::SeqCst); } }

fn acquire_busy(busy_message: &'static str) -> Result<BusyGuard, ConchFailure> {
    BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .map(|_| BusyGuard)
        .map_err(|_| fail("busy", busy_message))
}

pub fn next_generation() -> u64 { GENERATION.fetch_add(1, Ordering::SeqCst) + 1 }
pub fn current_generation() -> u64 { GENERATION.load(Ordering::SeqCst) }
pub fn cancel_inflight() { CANCELLED.store(true, Ordering::SeqCst); }

fn fail(code: &str, message: impl Into<String>) -> ConchFailure {
    ConchFailure { code: code.into(), message: message.into(), retry_after: None }
}
/// Native-only key accessor for commands that accept an empty "no key" field.
#[allow(dead_code)]
pub fn stored_key(app: &tauri::AppHandle) -> Result<Option<String>, String> { cached_key(app) }

fn agent(timeout: Duration) -> ureq::Agent {
    let config = ureq::config::Config::builder()
        .timeout_global(Some(timeout))
        .http_status_as_error(false)
        .max_redirects(0) // never forward Authorization to a redirect target
        .build();
    config.into()
}

fn validate_key(key: &str) -> Result<(), ConchFailure> {
    if key.is_empty() { return Ok(()); } // local / unauthenticated compatible endpoints are allowed
    let trimmed = key.trim();
    if trimmed.len() > 512 || trimmed.chars().any(|c| c.is_control() || !c.is_ascii()) {
        return Err(fail("invalid-key-format", "API Key 格式看起来不对，请重新填写。"));
    }
    Ok(())
}

fn validate_model(model: &str) -> Result<String, ConchFailure> {
    let trimmed = model.trim();
    if trimmed.is_empty() || trimmed.len() > 100 || !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '/')) {
        return Err(fail("invalid-model", "模型名称格式不对，请从列表选择或手工输入模型 ID。"));
    }
    Ok(trimmed.to_owned())
}

/// Accept any http/https base URL, but never credentials, query strings or fragments.
fn normalize_base_url(raw: &str) -> Result<String, ConchFailure> {
    let mut text = raw.trim().trim_end_matches('/').to_owned();
    if text.is_empty() { return Err(fail("invalid-base-url", "请填写 Base URL，例如 https://api.openai.com/v1")); }
    for suffix in ["/chat/completions", "/v1/chat/completions"] {
        if let Some(stripped) = text.strip_suffix(suffix) { text = stripped.trim_end_matches('/').to_owned(); break; }
    }
    let parsed = url::Url::parse(&text).map_err(|_| fail("invalid-base-url", "Base URL 格式不对，请以 http:// 或 https:// 开头。"))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none()
        || !parsed.username().is_empty() || parsed.password().is_some()
        || parsed.query().is_some() || parsed.fragment().is_some() {
        return Err(fail("invalid-base-url", "Base URL 只支持不带账号与参数的 http/https 地址。"));
    }
    Ok(text)
}

fn endpoint(base: &str, path: &str) -> String { format!("{}/{}", base.trim_end_matches('/'), path) }

/* ------------------------------------------------------------------ *
 * Credential store
 *
 * Release builds use the OS credential store; the secret is fetched only
 * when a request actually needs it. Development builds use a 0600 file in
 * the app data directory instead: ad-hoc signed dev binaries get a new code
 * hash on every rebuild, so macOS would otherwise ask for keychain access
 * on every launch. Plain-text fallback for release builds is never allowed.
 * ------------------------------------------------------------------ */

#[cfg(debug_assertions)]
mod keychain {
    use std::fs::{self, OpenOptions};
    use std::io::Write;
    use std::path::{Path, PathBuf};
    use tauri::Manager;

    const DEV_KEY_FILE: &str = "conch.dev.key";

    fn path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
        let dir = app.path().app_data_dir().map_err(|_| "找不到本机应用数据目录".to_owned())?;
        Ok(dir.join(DEV_KEY_FILE))
    }
    fn read_file(file: &Path) -> Result<Option<String>, String> {
        match fs::read_to_string(file) {
            Ok(text) => {
                let key = text.trim();
                Ok((!key.is_empty()).then(|| key.to_owned()))
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err("暂时读不到开发期的本地密钥文件".into()),
        }
    }
    fn write_file(file: &Path, key: &str) -> Result<(), String> {
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent).map_err(|_| "暂时无法创建开发期密钥目录".to_owned())?;
        }
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut handle = options.open(file).map_err(|_| "暂时无法写入开发期密钥文件".to_owned())?;
        // Truncating an existing file keeps its old mode, so tighten it explicitly.
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(file, fs::Permissions::from_mode(0o600))
                .map_err(|_| "暂时无法收紧开发期密钥文件权限".to_owned())?;
        }
        handle.write_all(key.as_bytes()).map_err(|_| "暂时无法写入开发期密钥文件".to_owned())
    }
    fn erase_file(file: &Path) -> Result<(), String> {
        match fs::remove_file(file) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err("暂时无法清除开发期密钥文件".into()),
        }
    }

    pub fn exists(app: &tauri::AppHandle) -> Result<bool, String> { Ok(read_file(&path(app)?)?.is_some()) }
    pub fn read(app: &tauri::AppHandle) -> Result<Option<String>, String> { read_file(&path(app)?) }
    pub fn store(app: &tauri::AppHandle, key: &str) -> Result<(), String> { write_file(&path(app)?, key) }
    pub fn erase(app: &tauri::AppHandle) -> Result<(), String> { erase_file(&path(app)?) }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::atomic::{AtomicU32, Ordering};

        static SEQ: AtomicU32 = AtomicU32::new(0);
        fn temp_file() -> PathBuf {
            std::env::temp_dir().join(format!("lantern-tide-conch-{}-{}.key", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed)))
        }

        #[test]
        fn dev_key_file_roundtrips_and_stays_owner_only() {
            let file = temp_file();
            assert_eq!(read_file(&file).unwrap(), None);
            write_file(&file, "sk-dev-first").unwrap();
            assert_eq!(read_file(&file).unwrap().as_deref(), Some("sk-dev-first"));
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let mode = fs::metadata(&file).unwrap().permissions().mode() & 0o777;
                assert_eq!(mode, 0o600);
                // Rewriting an existing loose file must tighten it again.
                fs::set_permissions(&file, fs::Permissions::from_mode(0o644)).unwrap();
                write_file(&file, "sk-dev-second").unwrap();
                let mode = fs::metadata(&file).unwrap().permissions().mode() & 0o777;
                assert_eq!(mode, 0o600);
            }
            assert_eq!(read_file(&file).unwrap().as_deref(), Some("sk-dev-second"));
            erase_file(&file).unwrap();
            assert_eq!(read_file(&file).unwrap(), None);
            erase_file(&file).unwrap();
        }
    }
}

#[cfg(all(not(debug_assertions), target_os = "macos"))]
mod keychain {
    use super::{ACCOUNT, SERVICE};
    use security_framework::item::{ItemClass, ItemSearchOptions, Limit};
    use security_framework::passwords::{delete_generic_password, generic_password, set_generic_password, PasswordOptions};

    /// Attribute-only lookup: the secret is never decrypted, so macOS does not
    /// raise the keychain authorization prompt just to report connection status.
    pub fn exists(app: &tauri::AppHandle) -> Result<bool, String> {
        let _ = app;
        let found = ItemSearchOptions::new()
            .class(ItemClass::generic_password())
            .service(SERVICE)
            .account(ACCOUNT)
            .load_attributes(true)
            .load_data(false)
            .limit(Limit::Max(1))
            .search();
        match found {
            Ok(items) => Ok(!items.is_empty()),
            Err(err) if err.code() == -25300 => Ok(false), // errSecItemNotFound
            Err(_) => Err("暂时读不到系统钥匙串".into()),
        }
    }
    pub fn store(app: &tauri::AppHandle, key: &str) -> Result<(), String> {
        let _ = app;
        set_generic_password(SERVICE, ACCOUNT, key.as_bytes()).map_err(|_| "这台机器暂时不能安全保存密钥：系统钥匙串不可用".into())
    }
    pub fn read(app: &tauri::AppHandle) -> Result<Option<String>, String> {
        let _ = app;
        match generic_password(PasswordOptions::new_generic_password(SERVICE, ACCOUNT)) {
            Ok(bytes) => String::from_utf8(bytes).ok().map(Some).ok_or_else(|| "钥匙串里的密钥格式不可读".into()),
            Err(err) if err.code() == -25300 => Ok(None), // errSecItemNotFound
            Err(_) => Err("暂时读不到系统钥匙串".into()),
        }
    }
    pub fn erase(app: &tauri::AppHandle) -> Result<(), String> {
        let _ = app;
        match delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(err) if err.code() == -25300 => Ok(()),
            Err(_) => Err("暂时无法清除系统钥匙串条目".into()),
        }
    }
}

#[cfg(all(not(debug_assertions), target_os = "windows"))]
mod keychain {
    use super::{ACCOUNT, SERVICE};
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Security::Credentials::{CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};

    fn target() -> Vec<u16> {
        format!("{SERVICE}/{ACCOUNT}").encode_utf16().chain(std::iter::once(0)).collect()
    }
    pub fn exists(app: &tauri::AppHandle) -> Result<bool, String> { Ok(read(app)?.is_some()) }
    pub fn store(app: &tauri::AppHandle, key: &str) -> Result<(), String> {
        let _ = app;
        // CREDENTIALW.TargetName is a mutable PWSTR, unlike the const PCWSTR the
        // query functions take — write through an owned, nul-terminated buffer.
        let mut name = target();
        let bytes = key.as_bytes();
        let mut cred = CREDENTIALW::default();
        cred.Type = CRED_TYPE_GENERIC;
        cred.TargetName = PWSTR(name.as_mut_ptr());
        cred.CredentialBlobSize = bytes.len() as u32;
        cred.CredentialBlob = bytes.as_ptr() as *mut u8;
        cred.Persist = CRED_PERSIST_LOCAL_MACHINE;
        unsafe { CredWriteW(&cred, 0).map_err(|_| "这台机器暂时不能安全保存密钥：Windows 凭据管理器不可用".into()) }
    }
    pub fn read(app: &tauri::AppHandle) -> Result<Option<String>, String> {
        let _ = app;
        let name = target();
        let mut ptr = std::ptr::null_mut();
        let result = unsafe { CredReadW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None, &mut ptr) };
        if result.is_err() { return Ok(None); }
        let bytes = unsafe {
            let cred = &*ptr;
            let slice = if cred.CredentialBlob.is_null() || cred.CredentialBlobSize == 0 {
                &[][..]
            } else {
                std::slice::from_raw_parts(cred.CredentialBlob, cred.CredentialBlobSize as usize)
            };
            let value = String::from_utf8(slice.to_vec()).ok();
            CredFree(ptr as *const core::ffi::c_void);
            value
        };
        bytes.map(Some).ok_or_else(|| "凭据管理器里的密钥格式不可读".into())
    }
    pub fn erase(app: &tauri::AppHandle) -> Result<(), String> {
        let _ = app;
        let name = target();
        unsafe { CredDeleteW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None).map_err(|_| "暂时无法清除凭据管理器条目".into()) }
    }
}

#[cfg(all(not(debug_assertions), not(any(target_os = "macos", target_os = "windows"))))]
mod keychain {
    use super::{ACCOUNT, SERVICE};
    use std::io::Write;

    fn run(args: &[&str], input: Option<&str>) -> Result<Option<String>, String> {
        let mut command = Command::new("secret-tool");
        command.args(args).stdout(Stdio::piped()).stderr(Stdio::null());
        if input.is_some() { command.stdin(Stdio::piped()); }
        let mut child = command.spawn().map_err(|_| "这台机器暂时不能安全保存密钥：未找到 Linux Secret Service 工具".to_owned())?;
        if let (Some(text), Some(mut stdin)) = (input, child.stdin.take()) {
            let _ = stdin.write_all(text.as_bytes());
            let _ = stdin.flush();
        }
        let output = child.wait_with_output().map_err(|_| "无法访问系统凭据库".to_owned())?;
        if !output.status.success() { return Ok(None); }
        Ok(String::from_utf8(output.stdout).ok().map(|text| text.trim_end_matches(['\r', '\n']).to_owned()))
    }
    pub fn exists(app: &tauri::AppHandle) -> Result<bool, String> { Ok(read(app)?.is_some()) }
    pub fn store(app: &tauri::AppHandle, key: &str) -> Result<(), String> {
        let _ = app;
        // Password goes over stdin, never in argv.
        match run(&["store", "--label=潮汐窗 · API Key", "service", SERVICE, "account", ACCOUNT], Some(key))? {
            Some(_) => Ok(()),
            None => Err("这台机器暂时不能安全保存密钥：Secret Service 不可用".into()),
        }
    }
    pub fn read(app: &tauri::AppHandle) -> Result<Option<String>, String> {
        let _ = app;
        run(&["lookup", "service", SERVICE, "account", ACCOUNT], None)
    }
    pub fn erase(app: &tauri::AppHandle) -> Result<(), String> {
        let _ = app;
        let _ = run(&["clear", "service", SERVICE, "account", ACCOUNT], None)?;
        Ok(())
    }
}

/// Last key read from the credential store in this process.
/// `None` = not read yet, `Some(None)` = read and absent, `Some(Some(key))` = cached secret.
static KEY_CACHE: Mutex<Option<Option<String>>> = Mutex::new(None);

fn cached_key_with(load: impl FnOnce() -> Result<Option<String>, String>) -> Result<Option<String>, String> {
    let mut cache = KEY_CACHE.lock().map_err(|_| "密钥缓存暂时不可用".to_owned())?;
    if let Some(value) = cache.as_ref() { return Ok(value.clone()); }
    let value = load()?;
    *cache = Some(value.clone());
    Ok(value)
}
fn cached_key(app: &tauri::AppHandle) -> Result<Option<String>, String> { cached_key_with(|| keychain::read(app)) }
fn remember_key(key: Option<String>) {
    if let Ok(mut cache) = KEY_CACHE.lock() { *cache = Some(key); }
}
#[cfg(test)]
fn forget_key() {
    if let Ok(mut cache) = KEY_CACHE.lock() { *cache = None; }
}

/* ------------------------------------------------------------------ *
 * OpenAI-compatible HTTP (no fixed persona, no forced language)
 * ------------------------------------------------------------------ */

/// Aborts an in-flight body read promptly when the user cancels or closes the window.
struct CancelReader<R>(R);
impl<R: Read> Read for CancelReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if CANCELLED.load(Ordering::SeqCst) {
            return Err(std::io::Error::new(std::io::ErrorKind::Interrupted, "cancelled"));
        }
        self.0.read(buf)
    }
}

fn read_body(response: &mut ureq::http::Response<ureq::Body>, limit: u64) -> Result<Vec<u8>, ConchFailure> {
    if CANCELLED.load(Ordering::SeqCst) { return Err(fail("cancelled", "已收回这句话。")); }
    let reader = CancelReader(response.body_mut().with_config().limit(limit).reader());
    let mut bytes = Vec::new();
    reader.take(limit).read_to_end(&mut bytes)
        .map_err(|_| fail("bad-response", "没收到完整的回应，请稍后再试。"))?;
    if CANCELLED.load(Ordering::SeqCst) { return Err(fail("cancelled", "已收回这句话。")); }
    Ok(bytes)
}

fn api_error(status: u16, body: &[u8], stage: &str) -> ConchFailure {
    // Only read a small, redacted error code. Never surface or log the raw response.
    let parsed: Value = serde_json::from_slice(body).unwrap_or(Value::Null);
    let code = parsed["error"]["code"].as_str().unwrap_or("");
    let retry_after = parsed["error"]["retry_after_seconds"].as_u64()
        .or_else(|| parsed.get("retry_after").and_then(Value::as_u64))
        .and_then(|v| u32::try_from(v).ok()).filter(|v| *v <= 3600);
    if stage == "models" {
        return match status {
            401 | 403 => fail("invalid-key", "密钥无效或没有权限，请检查 API Key。"),
            404 => fail("bad-base-url", "这个地址找不到模型列表，请检查 Base URL 是否填到 /v1。"),
            429 => fail("rate-limited", "请求太频繁或额度不足，请稍后再试。"),
            500..=599 => fail("server-error", "服务暂时不可用，请稍后再试。"),
            _ => fail("api-error", "暂时无法读取模型列表，请检查地址或稍后再试。"),
        };
    }
    match status {
        401 | 403 => fail("invalid-key", "密钥无效或没有权限，请检查 API Key。"),
        404 => fail("model-not-found", "这个地址或模型不存在，请检查 Base URL 与模型名称。"),
        429 if code.contains("quota") || code.contains("billing") || code.contains("insufficient") =>
            fail("quota-exceeded", "账户额度不足，请到所用服务查看余额与额度。"),
        429 => {
            let mut failure = fail("rate-limited", "短时限流，稍等片刻再试。");
            failure.retry_after = retry_after;
            failure
        }
        400 if code.contains("model") => fail("model-not-found", "这个模型不存在或当前账户不可用，请换一个模型。"),
        400 => fail("bad-request", "这次请求没有被接受，请检查模型是否支持图片，或换个说法再试。"),
        500..=599 => fail("server-error", "服务暂时出了点状况，请稍后再试。"),
        _ => fail("api-error", "这次没有连上，请检查地址与网络后重试。"),
    }
}

fn transport_error(error: &ureq::Error, stage: &'static str) -> ConchFailure {
    match error {
        ureq::Error::StatusCode(status) => api_error(*status, &[], stage),
        ureq::Error::Io(io) => {
            let kind = io.kind();
            if kind == std::io::ErrorKind::TimedOut || kind == std::io::ErrorKind::Interrupted {
                fail("timeout", "等得有点久，网络可能慢了些，请稍后再试。")
            } else if stage == "models" {
                fail("offline", "暂时连不上这个地址，请检查 Base URL 与网络。")
            } else {
                fail("offline", "暂时连不上网络，请检查连接后重试。")
            }
        }
        _ => fail("offline", "暂时连不上网络，请检查连接后重试。"),
    }
}

fn auth_header(key: &str) -> Option<String> {
    (!key.is_empty()).then(|| format!("Bearer {key}"))
}

fn is_non_text_model(id: &str) -> bool {
    let lower = id.to_ascii_lowercase();
    ["embedding", "tts", "whisper", "transcribe", "dall-e", "image", "audio", "realtime", "moderation", "computer-use", "sora"].iter()
        .any(|token| lower.contains(token))
}

pub fn fetch_models(base_url: &str, api_key: &str) -> Result<Vec<String>, ConchFailure> {
    let base = normalize_base_url(base_url)?;
    let key = api_key.trim().to_owned();
    validate_key(&key)?;
    let started = std::time::Instant::now();
    let mut request = agent(REQUEST_TIMEOUT).get(endpoint(&base, "models"));
    if let Some(auth) = auth_header(&key) { request = request.header("Authorization", auth); }
    let mut response = request.call().map_err(|e| transport_error(&e, "models"))?;
    let status = response.status();
    // Aggregators like OpenRouter return full catalogues with descriptions and
    // pricing; the models body alone can run to several megabytes.
    let bytes = read_body(&mut response, MODELS_BODY_LIMIT)?;
    if status.as_u16() >= 400 {
        eprintln!("[conch] models <- status={} bytes={} ms={}", status.as_u16(), bytes.len(), started.elapsed().as_millis());
        return Err(api_error(status.as_u16(), &bytes, "models"));
    }
    let parsed: Value = serde_json::from_slice(&bytes).map_err(|_| {
        eprintln!("[conch] models <- status={} bytes={} ms={} parse=failed", status.as_u16(), bytes.len(), started.elapsed().as_millis());
        fail("bad-response", format!("模型列表无法识别（HTTP {}，收到 {} KB）。请确认地址是兼容接口的 /v1 根路径。", status.as_u16(), bytes.len() / 1024))
    })?;
    let raw = parsed.get("data").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    let mut ids: Vec<String> = raw.iter()
        .filter_map(|item| item["id"].as_str())
        .filter(|id| !id.is_empty() && !is_non_text_model(id))
        .map(str::to_owned)
        .collect();
    eprintln!("[conch] models <- status={} bytes={} ms={} models={} kept={}", status.as_u16(), bytes.len(), started.elapsed().as_millis(), raw.len(), ids.len());
    ids.sort_by(|a, b| {
        let rank = |id: &str| if id.contains("gpt-4.1-mini") || id.contains("gpt-4o-mini") { 0 } else { 1 };
        rank(a).cmp(&rank(b)).then_with(|| a.cmp(b))
    });
    ids.dedup();
    ids.truncate(MAX_MODELS);
    if ids.is_empty() { return Err(fail("empty-models", "没有找到可用的文本或图文模型，请手工输入模型 ID。")); }
    Ok(ids)
}

fn validate_image(data_url: &str) -> Result<(), ConchFailure> {
    let Some(rest) = data_url.strip_prefix("data:image/") else { return Err(fail("bad-image", "只支持 PNG/JPEG/WebP/GIF 图片。")); };
    let Some((mime, encoded)) = rest.split_once(";base64,") else { return Err(fail("bad-image", "图片格式不完整，请重新选择。")); };
    if !matches!(mime, "png" | "jpeg" | "webp" | "gif") { return Err(fail("bad-image", "只支持 PNG/JPEG/WebP/GIF 图片。")); }
    if encoded.len() > (MAX_IMAGE_BYTES * 4 / 3) + 8 { return Err(fail("bad-image", "单张图片不能超过 1 MB，请先压缩。")); }
    Ok(())
}

/// Keep the most recent messages and the current question, cap total text and image count.
fn build_messages(messages: &[ConchMessage]) -> Result<Vec<Value>, ConchFailure> {
    let Some(last) = messages.last() else { return Err(fail("empty-message", "先写一句话或放一张图再问吧。")); };
    if last.text.trim().is_empty() && last.images.is_empty() { return Err(fail("empty-message", "先写一句话或放一张图再问吧。")); }
    if last.text.chars().count() > 500 { return Err(fail("too-long", "单次输入请控制在 500 字以内。")); }
    let start = messages.len().saturating_sub(MAX_MESSAGES);
    let mut chosen = &messages[start..];
    let mut total: usize = chosen.iter().map(|m| m.text.chars().count()).sum::<usize>();
    while total > MAX_INPUT_CHARS && chosen.len() > 1 {
        total -= chosen[0].text.chars().count();
        chosen = &chosen[1..];
    }
    if total > MAX_INPUT_CHARS { return Err(fail("too-long", "这段对话太长了，请开一轮新对话。")); }
    let mut out = Vec::with_capacity(chosen.len());
    let mut images = 0usize;
    for message in chosen {
        let role = if message.role == "conch" || message.role == "assistant" { "assistant" } else { "user" };
        let mut parts: Vec<Value> = Vec::new();
        if !message.text.is_empty() { parts.push(json!({ "type": "text", "text": message.text })); }
        if role == "user" {
            for image in &message.images {
                validate_image(image)?;
                images += 1;
                if images > MAX_IMAGES { return Err(fail("bad-image", "一次最多带 3 张图片。")); }
                parts.push(json!({ "type": "image_url", "image_url": { "url": image } }));
            }
        }
        let content = if parts.len() == 1 && parts[0]["type"] == "text" {
            parts.remove(0)["text"].clone()
        } else { Value::Array(parts) };
        out.push(json!({ "role": role, "content": content }));
    }
    Ok(out)
}

fn reply_text(value: &Value) -> Result<ConchAnswer, ConchFailure> {
    let choice = value.get("choices").and_then(Value::as_array).and_then(|list| list.first());
    let content = choice.and_then(|c| c.get("message")).and_then(|m| m.get("content"));
    let raw = match content {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts.iter().filter_map(|part| part["text"].as_str()).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    };
    let trimmed = raw.trim();
    // The model hit its token budget (`length`) or our display cap cut the tail.
    let truncated = choice.and_then(|c| c.get("finish_reason")).and_then(Value::as_str) == Some("length")
        || trimmed.chars().count() > MAX_REPLY_CHARS;
    let text = trimmed.chars().take(MAX_REPLY_CHARS).collect::<String>();
    if text.is_empty() { return Err(fail("bad-response", "这次没有收到文字，请再问一次。")); }
    Ok(ConchAnswer { text, truncated })
}

fn post_chat(base: &str, key: &str, model: &str, messages: Vec<Value>, max_tokens: u32, temperature: Option<f64>, timeout: Duration) -> Result<ConchAnswer, ConchFailure> {
    let mut body = json!({ "model": model, "messages": messages, "max_tokens": max_tokens, "stream": false });
    if let Some(temperature) = temperature { body["temperature"] = json!(temperature); }
    let mut request = agent(timeout).post(endpoint(base, "chat/completions"))
        .header("Content-Type", "application/json");
    if let Some(auth) = auth_header(key) { request = request.header("Authorization", auth); }
    // Dev diagnostics: sizes and counts only — never message text, replies or the key.
    let images = messages.iter().map(|m| m["content"].as_array()
        .map(|parts| parts.iter().filter(|p| p["type"] == "image_url").count()).unwrap_or(0)).sum::<usize>();
    let chars: usize = messages.iter().map(|m| match m["content"].as_str() {
        Some(text) => text.chars().count(),
        None => m["content"].as_array().map(|parts| parts.iter().filter_map(|p| p["text"].as_str()).map(|t| t.chars().count()).sum()).unwrap_or(0),
    }).sum();
    let started = std::time::Instant::now();
    eprintln!("[conch] chat -> model={model} messages={} images={images} chars={chars} max_tokens={max_tokens} temperature={temperature:?}", messages.len());
    let mut response = request.send(body.to_string()).map_err(|e| {
        eprintln!("[conch] chat <- transport error after {} ms", started.elapsed().as_millis());
        transport_error(&e, "chat")
    })?;
    let status = response.status();
    let bytes = read_body(&mut response, 256 * 1024)?;
    if status.as_u16() >= 400 {
        eprintln!("[conch] chat <- status={} bytes={} ms={}", status.as_u16(), bytes.len(), started.elapsed().as_millis());
        return Err(api_error(status.as_u16(), &bytes, "chat"));
    }
    let parsed: Value = serde_json::from_slice(&bytes).map_err(|_| {
        eprintln!("[conch] chat <- status={} bytes={} ms={} parse=failed", status.as_u16(), bytes.len(), started.elapsed().as_millis());
        fail("bad-response", format!("回应格式无法识别（HTTP {}，收到 {} KB）。请确认该模型走的是 OpenAI 兼容的 chat/completions。", status.as_u16(), bytes.len() / 1024))
    })?;
    let reply = reply_text(&parsed);
    match &reply {
        Ok(answer) => eprintln!("[conch] chat <- status={} bytes={} ms={} reply_chars={} truncated={}", status.as_u16(), bytes.len(), started.elapsed().as_millis(), answer.text.chars().count(), answer.truncated),
        Err(outcome) => eprintln!("[conch] chat <- status={} bytes={} ms={} error={}", status.as_u16(), bytes.len(), started.elapsed().as_millis(), outcome.code),
    }
    reply
}

type ConchStore = std::sync::Arc<tauri_plugin_store::Store<tauri::Wry>>;

fn conch_store(app: &tauri::AppHandle) -> Result<ConchStore, ConchFailure> {
    app.store("aquarium.json").map_err(|_| fail("store-unavailable", "暂时读不到本机设置文件。"))
}

fn conch_entry(store: &ConchStore) -> Value {
    store.get("conch").unwrap_or(Value::Null)
}

fn stored_string(entry: &Value, key: &str) -> Option<String> {
    entry.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned)
}

fn write_conch_store(store: &ConchStore, base_url: Option<&str>, model: Option<&str>, verified: bool, note: Option<&str>, max_tokens: u32, temperature: Option<f64>) -> Result<(), String> {
    let value = json!({ "baseUrl": base_url, "model": model, "verified": verified, "note": note, "maxTokens": max_tokens, "temperature": temperature });
    store.set("conch", value);
    store.save().map_err(|e| e.to_string())
}

pub fn status(app: &tauri::AppHandle) -> Result<ConchStatus, String> {
    let store = conch_store(app).map_err(|e| e.message)?;
    let entry = conch_entry(&store);
    let base_url = stored_string(&entry, "baseUrl");
    let model = stored_string(&entry, "model");
    let (max_tokens, temperature) = stored_params(&entry);
    // Presence only: macOS release builds read keychain attributes without
    // decrypting the secret, and dev builds check the local file. An empty key
    // is valid for local endpoints, so a missing key never fails status here.
    let key_present = keychain::exists(app).unwrap_or(false);
    let configured = base_url.is_some() && (model.is_some() || key_present);
    let verified = entry.get("verified").and_then(Value::as_bool).unwrap_or(false);
    let note = entry.get("note").and_then(Value::as_str).map(str::to_owned);
    let state = if !configured { "unconfigured" } else if verified { "connected" } else { "needs-check" };
    Ok(ConchStatus { configured, base_url: if configured { base_url } else { None }, model: if configured { model } else { None }, max_tokens, temperature, state: state.into(), note: if configured { note } else { None } })
}

/// Decide which key a save actually uses. Blank means "keep the saved key" —
/// unless the Base URL changed, where re-entering is required so an old key is
/// never silently sent to a new address.
fn resolve_key_on_save(candidate: &str, stored_base: Option<&str>, new_base: &str, previous_key: Option<&str>) -> Result<String, ConchFailure> {
    if !candidate.is_empty() { return Ok(candidate.to_owned()); }
    if stored_base == Some(new_base) { return Ok(previous_key.unwrap_or_default().to_owned()); }
    if previous_key.is_some() {
        return Err(fail("key-required", "Base URL 已经更换，请重新填写 API Key；旧密钥不会自动发往新地址。"));
    }
    Ok(String::new())
}

/// Validate a candidate base URL/key/model with one short real generation request,
/// then replace the local config atomically only on success.
pub async fn save_config(app: tauri::AppHandle, base_url: String, api_key: String, model: String,
                         max_tokens: Option<u32>, temperature: Option<f64>) -> Result<ConchStatus, ConchFailure> {
    let _busy = acquire_busy("海螺正在回答上一句，请稍候。")?;

    let base = normalize_base_url(&base_url)?;
    let store = conch_store(&app)?;
    let previous = conch_entry(&store);
    let stored_base = stored_string(&previous, "baseUrl");
    let previous_key = cached_key(&app).map_err(|message| fail("keychain-unavailable", message))?;
    let key = resolve_key_on_save(api_key.trim(), stored_base.as_deref(), &base, previous_key.as_deref())?;
    validate_key(&key)?;
    let (max_tokens, temperature) = (sanitize_max_tokens(max_tokens), sanitize_temperature(temperature));
    let candidate_model = model.trim();
    let resolved_model = if candidate_model.is_empty() {
        // Model may be left blank: pick the first available model from the endpoint.
        fetch_models(&base, &key)?.into_iter().next()
            .ok_or_else(|| fail("empty-models", "没有拿到可用模型，请手工填写模型 ID。"))?
    } else { validate_model(candidate_model)? };
    let test_messages = vec![json!({ "role": "user", "content": "只回一个字：在" })];
    let _ = post_chat(&base, &key, &resolved_model, test_messages, 16, None, TEST_TIMEOUT)?;
    // Success: replace credential and store together; restore the old key if saving fails.
    let key_result = if key.is_empty() { keychain::erase(&app) } else { keychain::store(&app, &key) };
    key_result.map_err(|message| fail("keychain-unavailable", message))?;
    remember_key((!key.is_empty()).then(|| key.clone()));
    if let Err(error) = write_conch_store(&store, Some(&base), Some(&resolved_model), true, Some("已通过真实请求验证"), max_tokens, temperature) {
        let (previous_max, previous_temp) = stored_params(&previous);
        match previous_key {
            Some(old) => { let _ = keychain::store(&app, &old); remember_key(Some(old)); }
            None => { let _ = keychain::erase(&app); remember_key(None); }
        }
        let _ = write_conch_store(&store, stored_string(&previous, "baseUrl").as_deref(), stored_string(&previous, "model").as_deref(),
            previous.get("verified").and_then(Value::as_bool).unwrap_or(false), previous.get("note").and_then(Value::as_str), previous_max, previous_temp);
        return Err(fail("store-unavailable", format!("已验证，但没能保存设置：{error}")));
    }
    next_generation();
    status(&app).map_err(|message| fail("store-unavailable", message))
}

pub fn remove_config(app: &tauri::AppHandle) -> Result<ConchStatus, String> {
    let store = conch_store(app).map_err(|e| e.message)?;
    keychain::erase(app)?;
    remember_key(None);
    write_conch_store(&store, None, None, false, None, MAX_OUTPUT_TOKENS, None)?;
    next_generation();
    status(app)
}

/// One short turn. No fixed persona/system prompt, bounded context, optional images.
pub async fn ask(app: tauri::AppHandle, messages: Vec<ConchMessage>) -> Result<ConchAnswer, ConchFailure> {
    let _busy = acquire_busy("海螺还在回答上一句，请等它说完。")?;

    CANCELLED.store(false, Ordering::SeqCst);
    let generation = current_generation();
    let store = conch_store(&app)?;
    let entry = conch_entry(&store);
    let base = stored_string(&entry, "baseUrl").ok_or_else(|| fail("no-key", "还没有设置 Base URL，先去设置里连上吧。"))?;
    let base = normalize_base_url(&base)?;
    let key = cached_key(&app).map_err(|message| fail("keychain-unavailable", message))?.unwrap_or_default();
    validate_key(&key)?;
    let (max_tokens, temperature) = stored_params(&entry);
    let model = match stored_string(&entry, "model") {
        Some(model) => validate_model(&model)?,
        None => {
            let picked = fetch_models(&base, &key)?.into_iter().next()
                .ok_or_else(|| fail("empty-models", "没有拿到可用模型，请到设置里填写模型 ID。"))?;
            let _ = write_conch_store(&store, Some(&base), Some(&picked), true, None, max_tokens, temperature);
            picked
        }
    };
    if CANCELLED.load(Ordering::SeqCst) || current_generation() != generation { return Err(fail("cancelled", "已收回这句话。")); }
    let messages = build_messages(&messages)?;
    let answer = post_chat(&base, &key, &model, messages, max_tokens, temperature, REQUEST_TIMEOUT)?;
    if CANCELLED.load(Ordering::SeqCst) || current_generation() != generation { return Err(fail("cancelled", "已收回这句话。")); }
    Ok(answer)
}

/// Optional species-workshop concept image. It deliberately reuses the user's
/// already configured service URL and local credential, while requiring a
/// separate image model for each explicit call. No prompt is sent at startup.
pub fn generate_image(app: &tauri::AppHandle, prompt: String, model: String) -> Result<Vec<String>, ConchFailure> {
    let _busy = acquire_busy("海螺或工坊正在使用上一项请求，请稍候。")?;
    let prompt = prompt.trim();
    if prompt.is_empty() || prompt.chars().count() > 1_000 { return Err(fail("bad-prompt", "提示词需要是 1–1000 个字。")); }
    let model = validate_model(&model)?;
    let store = conch_store(app)?;
    let entry = conch_entry(&store);
    let base = stored_string(&entry, "baseUrl").ok_or_else(|| fail("no-key", "还没有配置海螺服务地址，请先到设置里填写 Base URL。"))?;
    let base = normalize_base_url(&base)?;
    let key = cached_key(app).map_err(|message| fail("keychain-unavailable", message))?.unwrap_or_default();
    validate_key(&key)?;
    let body = json!({ "model": model, "prompt": prompt, "n": 2, "size": "1024x1024", "response_format": "b64_json" });
    let mut request = agent(Duration::from_secs(90)).post(endpoint(&base, "images/generations"))
        .header("Content-Type", "application/json");
    if let Some(auth) = auth_header(&key) { request = request.header("Authorization", auth); }
    let mut response = request.send(body.to_string()).map_err(|error| transport_error(&error, "chat"))?;
    let status = response.status();
    let bytes = read_body(&mut response, 24 * 1024 * 1024)?;
    if status.as_u16() >= 400 { return Err(api_error(status.as_u16(), &bytes, "chat")); }
    parse_image_candidates(&bytes)
}

fn parse_image_candidates(bytes: &[u8]) -> Result<Vec<String>, ConchFailure> {
    let parsed: Value = serde_json::from_slice(bytes).map_err(|_| fail("bad-response", "图像服务返回的内容无法识别；请确认模型支持 OpenAI 兼容的 images/generations。"))?;
    let mut images = Vec::new();
    if let Some(items) = parsed.get("data").and_then(Value::as_array) {
        for item in items {
            if let Some(b64) = item.get("b64_json").and_then(Value::as_str) {
                if b64.len() <= 8 * 1024 * 1024 && b64.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'=')) {
                    images.push(format!("data:image/png;base64,{b64}"));
                }
            }
            if images.len() >= 4 { break; }
        }
    }
    if images.is_empty() { Err(fail("bad-response", "图像服务没有返回本机可用的 b64_json 图片；请确认模型支持这种返回格式。")) } else { Ok(images) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalizes_user_base_urls() {
        assert_eq!(normalize_base_url(" https://example.com/v1/chat/completions/ ").unwrap(), "https://example.com/v1");
        assert_eq!(normalize_base_url("http://127.0.0.1:11434/v1/").unwrap(), "http://127.0.0.1:11434/v1");
        assert_eq!(normalize_base_url("https://relay.example.org/api/v1/").unwrap(), "https://relay.example.org/api/v1");
        assert!(normalize_base_url("https://user:pass@example.com/v1").is_err());
        assert!(normalize_base_url("ftp://example.com/v1").is_err());
        assert!(normalize_base_url("https://example.com/v1?key=abc").is_err());
    }
    #[test]
    fn keeps_only_recent_turns_and_current_question() {
        let mut messages: Vec<ConchMessage> = (0..14).map(|i| ConchMessage {
            role: if i % 2 == 0 { "user" } else { "conch" }.into(),
            text: format!("第 {i} 句"), images: vec![],
        }).collect();
        messages.push(ConchMessage { role: "user".into(), text: "现在这句".into(), images: vec![] });
        let built = build_messages(&messages).unwrap();
        assert_eq!(built.len(), MAX_MESSAGES);
        assert_eq!(built.last().unwrap()["content"], "现在这句");
        assert_eq!(built[0]["content"], "第 5 句");
    }
    #[test]
    fn rejects_overlong_single_input() {
        let messages = vec![ConchMessage { role: "user".into(), text: "字".repeat(501), images: vec![] }];
        assert_eq!(build_messages(&messages).unwrap_err().code, "too-long");
    }
    #[test]
    fn accepts_valid_image_parts_and_caps_count() {
        let img = "data:image/png;base64,iVBORw0KGgo=";
        let messages = vec![ConchMessage { role: "user".into(), text: "看看".into(), images: vec![img.into(); 4] }];
        assert_eq!(build_messages(&messages).unwrap_err().code, "bad-image");
        let messages = vec![ConchMessage { role: "user".into(), text: "看看".into(), images: vec![img.into(); 2] }];
        let built = build_messages(&messages).unwrap();
        assert_eq!(built[0]["content"].as_array().unwrap().len(), 3);
    }
    #[test]
    fn parses_chat_completion_text() {
        let value = json!({ "choices": [{ "message": { "role": "assistant", "content": "潮水刚好。" }, "finish_reason": "stop" }] });
        let answer = reply_text(&value).unwrap();
        assert_eq!(answer.text, "潮水刚好。");
        assert!(!answer.truncated);
        let cut = json!({ "choices": [{ "message": { "content": "说到一半" }, "finish_reason": "length" }] });
        assert!(reply_text(&cut).unwrap().truncated);
        let parts = json!({ "choices": [{ "message": { "content": [{ "type": "text", "text": "一句" }, { "type": "text", "text": "两句" }] } }] });
        assert_eq!(reply_text(&parts).unwrap().text, "一句\n两句");
        assert_eq!(reply_text(&json!({ "choices": [] })).unwrap_err().code, "bad-response");
    }
    #[test]
    fn maps_redacted_errors() {
        assert_eq!(api_error(401, &[], "chat").code, "invalid-key");
        assert_eq!(api_error(404, br#"{"error":{"code":"model_not_found"}}"#, "chat").code, "model-not-found");
        assert_eq!(api_error(429, br#"{"error":{"code":"insufficient_quota"}}"#, "chat").code, "quota-exceeded");
        assert_eq!(api_error(429, br#"{"error":{"retry_after_seconds":12}}"#, "chat").retry_after, Some(12));
        assert_eq!(api_error(503, &[], "chat").code, "server-error");
        assert_eq!(api_error(404, &[], "models").code, "bad-base-url");
    }
    #[test]
    fn does_not_filter_unknown_model_names() {
        let ids = ["qwen2.5-vl", "deepseek-chat", "llama3.2", "text-embedding-3-small"];
        assert!(ids.iter().filter(|id| !is_non_text_model(id)).count() == 3);
    }
    #[test]
    fn keeps_aggregator_catalogue_ids() {
        // OpenRouter-style entry: extra metadata around the id must not break parsing.
        let body = json!({ "data": [
            { "id": "tencent/hy4.1-flash", "canonical_slug": "tencent/hy4.1-flash-20261224",
              "architecture": { "modality": "text+image->text" },
              "pricing": { "prompt": "0.000000035", "completion": "0.0000001405" } },
            { "id": "openai/gpt-4.1-mini", "context_length": 1_047_576 },
            { "id": "openai/text-embedding-3-small" }
        ]});
        let raw = body.get("data").and_then(Value::as_array).unwrap();
        let kept: Vec<&str> = raw.iter().filter_map(|item| item["id"].as_str())
            .filter(|id| !is_non_text_model(id)).collect();
        assert_eq!(kept, ["tencent/hy4.1-flash", "openai/gpt-4.1-mini"]);
    }
    #[test]
    fn blank_key_keeps_saved_key_unless_base_url_changed() {
        assert_eq!(resolve_key_on_save("sk-new", Some("https://a/v1"), "https://a/v1", Some("sk-old")).unwrap(), "sk-new");
        assert_eq!(resolve_key_on_save("", Some("https://a/v1"), "https://a/v1", Some("sk-old")).unwrap(), "sk-old");
        // No stored key (local unauthenticated endpoint) stays keyless.
        assert_eq!(resolve_key_on_save("", Some("https://a/v1"), "https://a/v1", None).unwrap(), "");
        // A changed base URL must never inherit the old key silently.
        assert_eq!(resolve_key_on_save("", Some("https://a/v1"), "https://b/v1", Some("sk-old")).unwrap_err().code, "key-required");
        assert_eq!(resolve_key_on_save("", None, "https://b/v1", None).unwrap(), "");
    }
    #[test]
    fn busy_gate_releases_on_drop() {
        let guard = acquire_busy("busy").expect("first acquire must succeed");
        assert_eq!(acquire_busy("busy").unwrap_err().code, "busy");
        drop(guard);
        // The slot must be free again right after the request path drops its guard.
        let guard = acquire_busy("busy").expect("release must free the slot");
        drop(guard);
    }
    #[test]
    fn caches_key_reads_within_process() {
        forget_key();
        let mut loads = 0;
        let first = cached_key_with(|| { loads += 1; Ok(Some("sk-first".into())) }).unwrap();
        let second = cached_key_with(|| { loads += 1; Ok(Some("sk-second".into())) }).unwrap();
        assert_eq!(first.as_deref(), Some("sk-first"));
        assert_eq!(second.as_deref(), Some("sk-first"));
        assert_eq!(loads, 1);
        forget_key();
        let third = cached_key_with(|| { loads += 1; Ok(None) }).unwrap();
        assert_eq!(third, None);
        assert_eq!(loads, 2);
        forget_key();
    }
    #[test]
    fn image_candidates_accept_only_bounded_base64_images() {
        let body = br#"{"data":[{"b64_json":"QUJDRA=="},{"url":"https://example.test/image.png"}]}"#;
        let parsed = parse_image_candidates(body).unwrap();
        assert_eq!(parsed, vec!["data:image/png;base64,QUJDRA=="]);
        assert_eq!(parse_image_candidates(br#"{"data":[{"b64_json":"<script>"}]}"#).unwrap_err().code, "bad-response");
        assert_eq!(parse_image_candidates(br#"{"data":[{"url":"https://example.test/a.png"}]}"#).unwrap_err().code, "bad-response");
    }
}
