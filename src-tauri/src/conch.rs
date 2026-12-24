//! Magic conch: local credential storage, fixed persona, OpenAI Responses API.
//! Only this module can read the API key. No key, request body, reply text or
//! provider payload may ever be logged or returned to the webview.
use crate::contract::{ConchFailure, ConchMessage, ConchStatus};
use serde_json::{json, Value};
use std::io::Read;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use tauri_plugin_store::StoreExt;

const SERVICE: &str = "studio.lanterntide.aquarium.conch";
const ACCOUNT: &str = "openai-api-key";
const RESPONSES_URL: &str = "https://api.openai.com/v1/responses";
const MODELS_URL: &str = "https://api.openai.com/v1/models";
/// Version default only; the user can choose any text model in settings.
pub const DEFAULT_MODEL: &str = "gpt-4.1-mini";
const MAX_MESSAGES: usize = 10;
const MAX_INPUT_CHARS: usize = 8_000;
const MAX_OUTPUT_TOKENS: u32 = 260;
const MAX_REPLY_CHARS: usize = 2_000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(25);
const TEST_TIMEOUT: Duration = Duration::from_secs(12);

const SYSTEM_PROMPT: &str = "你是住在潮汐窗礁石上的神奇海螺，由用户自己配置的模型驱动。你不是真人、预言家或全知助手，也没有能力操作电脑、读取屏幕、文件、剪贴板、系统状态或控制任何窗口，也不能调用工具或搜索网页。\
默认用简体中文回复：先给一句直接回应，通常 1–3 句、约 120 字以内；用户明确要求展开时再写长一些。\
语气温和、具体、带一点潮汐意象，不堆感叹号，不说教，不用命令式训诫，不制造依赖，不猜测用户没说过的经历或感受。不知道就说不知道。\
涉及医疗、法律、财务等高风险问题时，可以给常识性提醒，但要说清不能替代专业意见。\
回答只给纯文本，不使用 Markdown 标记、代码块或 HTML。";

/// One request in flight at a time, plus a generation counter incremented when
/// the conch window closes so a late blocking response is never written back.
static BUSY: AtomicBool = AtomicBool::new(false);
static GENERATION: AtomicU64 = AtomicU64::new(1);
static CANCELLED: AtomicBool = AtomicBool::new(false);

pub fn next_generation() -> u64 { GENERATION.fetch_add(1, Ordering::SeqCst) + 1 }
pub fn current_generation() -> u64 { GENERATION.load(Ordering::SeqCst) }
pub fn cancel_inflight() { CANCELLED.store(true, Ordering::SeqCst); }

fn fail(code: &str, message: impl Into<String>) -> ConchFailure {
    ConchFailure { code: code.into(), message: message.into(), retry_after: None }
}
/// Native-only key accessor for commands that accept an empty "keep saved key" field.
#[allow(dead_code)]
pub fn stored_key(app: &tauri::AppHandle) -> Result<Option<String>, String> { let _ = app; keychain::read() }
pub fn redacted_fail(code: &str, message: &str) -> ConchFailure { fail(code, message) }

fn agent(timeout: Duration) -> ureq::Agent {
    let config = ureq::config::Config::builder()
        .timeout_global(Some(timeout))
        .http_status_as_error(false)
        .build();
    config.into()
}

fn validate_key(key: &str) -> Result<(), ConchFailure> {
    let trimmed = key.trim();
    if trimmed.is_empty() || trimmed.len() > 256 || trimmed.chars().any(|c| c.is_control() || !c.is_ascii()) {
        return Err(fail("invalid-key-format", "API Key 格式看起来不对，请重新填写。"));
    }
    Ok(())
}

fn validate_model(model: &str) -> Result<String, ConchFailure> {
    let trimmed = model.trim();
    if trimmed.is_empty() || trimmed.len() > 80 || !trimmed.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '/')) {
        return Err(fail("invalid-model", "模型名称格式不对，请从列表选择或手工输入模型 ID。"));
    }
    Ok(trimmed.to_owned())
}

/* ------------------------------------------------------------------ *
 * OS credential store — plain-text fallback is never allowed
 * ------------------------------------------------------------------ */

#[cfg(target_os = "macos")]
mod keychain {
    use super::{ACCOUNT, SERVICE};
    use security_framework::passwords::{delete_generic_password, generic_password, set_generic_password, PasswordOptions};

    pub fn store(key: &str) -> Result<(), String> {
        set_generic_password(SERVICE, ACCOUNT, key.as_bytes()).map_err(|_| "这台机器暂时不能安全保存密钥：系统钥匙串不可用".into())
    }
    pub fn read() -> Result<Option<String>, String> {
        match generic_password(PasswordOptions::new_generic_password(SERVICE, ACCOUNT)) {
            Ok(bytes) => String::from_utf8(bytes).ok().map(Some).ok_or_else(|| "钥匙串里的密钥格式不可读".into()),
            Err(err) if err.code() == -25300 => Ok(None), // errSecItemNotFound
            Err(_) => Err("暂时读不到系统钥匙串".into()),
        }
    }
    pub fn erase() -> Result<(), String> {
        match delete_generic_password(SERVICE, ACCOUNT) {
            Ok(()) => Ok(()),
            Err(err) if err.code() == -25300 => Ok(()),
            Err(_) => Err("暂时无法清除系统钥匙串条目".into()),
        }
    }
}

#[cfg(target_os = "windows")]
mod keychain {
    use super::{ACCOUNT, SERVICE};
    use windows::core::PCWSTR;
    use windows::Win32::Security::Credentials::{CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};

    fn target() -> Vec<u16> {
        format!("{SERVICE}/{ACCOUNT}").encode_utf16().chain(std::iter::once(0)).collect()
    }
    pub fn store(key: &str) -> Result<(), String> {
        let name = target();
        let bytes = key.as_bytes();
        let mut cred = CREDENTIALW::default();
        cred.Type = CRED_TYPE_GENERIC;
        cred.TargetName = PCWSTR(name.as_ptr());
        cred.CredentialBlobSize = bytes.len() as u32;
        cred.CredentialBlob = bytes.as_ptr() as *mut u8;
        cred.Persist = CRED_PERSIST_LOCAL_MACHINE;
        unsafe { CredWriteW(&cred, 0).map_err(|_| "这台机器暂时不能安全保存密钥：Windows 凭据管理器不可用".into()) }
    }
    pub fn read() -> Result<Option<String>, String> {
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
    pub fn erase() -> Result<(), String> {
        let name = target();
        unsafe { CredDeleteW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None).map_err(|_| "暂时无法清除凭据管理器条目".into()) }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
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
    pub fn store(key: &str) -> Result<(), String> {
        // Password goes over stdin, never in argv.
        match run(&["store", "--label=潮汐窗 · OpenAI API Key", "service", SERVICE, "account", ACCOUNT], Some(key))? {
            Some(_) => Ok(()),
            None => Err("这台机器暂时不能安全保存密钥：Secret Service 不可用".into()),
        }
    }
    pub fn read() -> Result<Option<String>, String> {
        run(&["lookup", "service", SERVICE, "account", ACCOUNT], None)
    }
    pub fn erase() -> Result<(), String> {
        let _ = run(&["clear", "service", SERVICE, "account", ACCOUNT], None)?;
        Ok(())
    }
}

/* ------------------------------------------------------------------ *
 * OpenAI Responses API (official base URL only, TLS via rustls)
 * ------------------------------------------------------------------ */

fn response_text(value: &Value) -> Result<String, ConchFailure> {
    let mut parts = Vec::new();
    let outputs = value.get("output").and_then(Value::as_array).ok_or_else(|| fail("bad-response", "海螺没听清回应，请稍后再试。"))?;
    for item in outputs {
        if item.get("type").and_then(Value::as_str) != Some("message") { continue; }
        let contents = item.get("content").and_then(Value::as_array);
        if let Some(contents) = contents {
            for part in contents {
                let kind = part.get("type").and_then(Value::as_str).unwrap_or("");
                if matches!(kind, "output_text" | "text") {
                    if let Some(text) = part.get("text").and_then(Value::as_str) { parts.push(text.to_owned()); }
                }
            }
        } else if let Some(text) = item.get("text").and_then(Value::as_str) {
            parts.push(text.to_owned());
        }
    }
    let text = parts.join("\n").trim().chars().take(MAX_REPLY_CHARS).collect::<String>();
    if text.is_empty() { return Err(fail("bad-response", "这次没有收到文字，请再问一次。")); }
    Ok(text)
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
            429 => fail("rate-limited", "请求太频繁或额度不足，请稍后再试。"),
            500..=599 => fail("server-error", "OpenAI 服务暂时不可用，请稍后再试。"),
            _ => fail("api-error", "暂时无法读取模型列表，请稍后再试或手工输入模型 ID。"),
        };
    }
    match status {
        401 | 403 => fail("invalid-key", "密钥无效或没有权限，请检查 API Key。"),
        404 | 400 if code.contains("model") => fail("model-not-found", "这个模型不存在或当前账户不可用，请回到设置更换模型。"),
        429 if code.contains("quota") || code.contains("billing") || code.contains("insufficient") =>
            fail("quota-exceeded", "账户额度不足，请到 OpenAI 账户查看余额与额度。"),
        429 => {
            let mut failure = fail("rate-limited", "短时限流，稍等片刻再试。");
            failure.retry_after = retry_after;
            failure
        }
        400 => fail("bad-request", "这次请求没有被接受，请换个说法再试。"),
        500..=599 => fail("server-error", "OpenAI 服务暂时出了点状况，请稍后再试。"),
        _ => fail("api-error", "这次没有连上，请检查网络后重试。"),
    }
}

fn transport_error(error: &ureq::Error, stage: &'static str) -> ConchFailure {
    match error {
        ureq::Error::StatusCode(status) => api_error(*status, &[], stage),
        ureq::Error::Io(io) => {
            let kind = io.kind();
            if kind == std::io::ErrorKind::TimedOut || kind == std::io::ErrorKind::Interrupted {
                fail("timeout", "等得有点久，网络可能慢了些，请稍后再试。")
            } else {
                fail("offline", "暂时连不上网络，请检查连接后重试。")
            }
        }
        _ => fail("offline", "暂时连不上网络，请检查连接后重试。"),
    }
}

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
        .map_err(|_| fail("bad-response", "海螺没收到完整的回应，请稍后再试。"))?;
    if CANCELLED.load(Ordering::SeqCst) { return Err(fail("cancelled", "已收回这句话。")); }
    Ok(bytes)
}

fn post_responses(key: &str, body: Value, timeout: Duration) -> Result<String, ConchFailure> {
    let mut response = agent(timeout).post(RESPONSES_URL)
        .header("Authorization", format!("Bearer {key}"))
        .header("Content-Type", "application/json")
        .send(body.to_string())
        .map_err(|e| transport_error(&e, "chat"))?;
    let status = response.status();
    let bytes = read_body(&mut response, 64 * 1024)?;
    if status.as_u16() >= 400 { return Err(api_error(status.as_u16(), &bytes, "chat")); }
    let parsed: Value = serde_json::from_slice(&bytes).map_err(|_| fail("bad-response", "回应格式无法识别，请稍后再试。"))?;
    response_text(&parsed)
}

fn is_text_model(id: &str) -> bool {
    let lower = id.to_ascii_lowercase();
    let excluded = ["embedding", "tts", "whisper", "transcribe", "dall-e", "image", "audio", "realtime", "moderation", "computer-use", "search-preview", "sora", "codex-mini"];
    if excluded.iter().any(|token| lower.contains(token)) { return false; }
    ["gpt-", "o1", "o3", "o4", "chatgpt-"].iter().any(|prefix| lower.starts_with(prefix))
}

pub fn fetch_models(key: &str) -> Result<Vec<String>, ConchFailure> {
    validate_key(key)?;
    let mut response = agent(REQUEST_TIMEOUT).get(MODELS_URL)
        .header("Authorization", format!("Bearer {key}"))
        .call()
        .map_err(|e| transport_error(&e, "models"))?;
    let status = response.status();
    let bytes = read_body(&mut response, 256 * 1024)?;
    if status.as_u16() >= 400 { return Err(api_error(status.as_u16(), &bytes, "models")); }
    let parsed: Value = serde_json::from_slice(&bytes).map_err(|_| fail("bad-response", "模型列表无法识别，请手工输入模型 ID。"))?;
    let mut ids: Vec<String> = parsed.get("data").and_then(Value::as_array)
        .map(|list| list.iter().filter_map(|item| item["id"].as_str()).filter(|id| is_text_model(id)).map(str::to_owned).collect())
        .unwrap_or_default();
    ids.sort_by(|a, b| {
        let rank = |id: &str| if id == DEFAULT_MODEL { 0 } else if id.starts_with("gpt-4.1-mini") || id.starts_with("gpt-5-mini") { 1 } else { 2 };
        rank(a).cmp(&rank(b)).then_with(|| a.cmp(b))
    });
    ids.truncate(60);
    if ids.is_empty() { return Err(fail("empty-models", "没有找到可用的文本模型，请手工输入模型 ID。")); }
    Ok(ids)
}

/// Trim to the most recent messages (always keeping the current question) and 8,000 chars.
fn trim_context(messages: &[ConchMessage]) -> Result<Vec<(&str, &str)>, ConchFailure> {
    let Some(last) = messages.last() else { return Err(fail("empty-message", "先写一句话再问吧。")); };
    if last.text.trim().is_empty() || last.text.chars().count() > 500 {
        return Err(fail("too-long", "单次输入请控制在 500 字以内。"));
    }
    let start = messages.len().saturating_sub(MAX_MESSAGES);
    let mut chosen = &messages[start..];
    let mut total: usize = SYSTEM_PROMPT.chars().count() + chosen.iter().map(|m| m.text.chars().count()).sum::<usize>();
    while total > MAX_INPUT_CHARS && chosen.len() > 1 {
        total -= chosen[0].text.chars().count();
        chosen = &chosen[1..];
    }
    if total > MAX_INPUT_CHARS { return Err(fail("too-long", "这段对话太长了，请开一轮新对话。")); }
    Ok(chosen.iter().map(|m| {
        let role = if m.role == "conch" || m.role == "assistant" { "assistant" } else { "user" };
        (role, m.text.as_str())
    }).collect())
}

type ConchStore = std::sync::Arc<tauri_plugin_store::Store<tauri::Wry>>;

fn conch_store(app: &tauri::AppHandle) -> Result<ConchStore, ConchFailure> {
    app.store("aquarium.json").map_err(|_| fail("store-unavailable", "暂时读不到本机设置文件。"))
}

fn stored_model(store: &ConchStore) -> Option<String> {
    store.get("conch").and_then(|value| value.get("model").and_then(Value::as_str).map(str::to_owned))
}

fn write_conch_store(store: &ConchStore, model: Option<&str>, verified: bool, note: Option<&str>) -> Result<(), String> {
    let value = json!({ "model": model, "verified": verified, "note": note });
    store.set("conch", value);
    store.save().map_err(|e| e.to_string())
}

pub fn status(app: &tauri::AppHandle) -> Result<ConchStatus, String> {
    let key_present = keychain::read().map(|value| value.is_some()).unwrap_or(false);
    let store = conch_store(app).map_err(|e| e.message)?;
    let model = stored_model(&store);
    let entry = store.get("conch");
    let verified = entry.as_ref().and_then(|v| v.get("verified")).and_then(Value::as_bool).unwrap_or(false);
    let note = entry.as_ref().and_then(|v| v.get("note")).and_then(Value::as_str).map(str::to_owned);
    let configured = key_present && model.is_some();
    let state = if !configured { "unconfigured" } else if verified { "connected" } else { "needs-check" };
    Ok(ConchStatus { configured, model: if configured { model } else { None }, state: state.into(), note: if configured { note } else { None } })
}

/// Validate a candidate key/model with one short real generation request, then replace config atomically.
pub async fn save_config(app: tauri::AppHandle, api_key: String, model: String) -> Result<ConchStatus, ConchFailure> {
    if !BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return Err(fail("busy", "海螺正在回答上一句，请稍候。"));
    }
    struct Release;
    impl Drop for Release { fn drop(&mut self) { BUSY.store(false, Ordering::SeqCst); } }
    let _release = Release;

    let model = validate_model(&model)?;
    let previous_key = keychain::read().map_err(|message| fail("keychain-unavailable", message))?;
    // An empty key field means "keep the saved key": only the native module reads it.
    let key = if api_key.trim().is_empty() {
        previous_key.clone().ok_or_else(|| fail("no-key", "请先填写 OpenAI API Key。"))?
    } else {
        api_key.trim().to_owned()
    };
    validate_key(&key)?;
    let body = json!({
        "model": model,
        "instructions": SYSTEM_PROMPT,
        "input": [{ "role": "user", "content": "只回一个字：在" }],
        "max_output_tokens": 16,
        "store": false,
        "stream": false,
    });
    let _ = post_responses(&key, body, TEST_TIMEOUT)?;
    let store = conch_store(&app)?;
    keychain::store(&key).map_err(|message| fail("keychain-unavailable", message))?;
    if let Err(error) = write_conch_store(&store, Some(&model), true, Some("已通过真实请求验证")) {
        // Restore the old key so a half-written config never replaces a working one.
        match previous_key { Some(old) => { let _ = keychain::store(&old); }, None => { let _ = keychain::erase(); } }
        return Err(fail("store-unavailable", format!("已验证，但没能保存设置：{error}")));
    }
    next_generation();
    status(&app).map_err(|message| fail("store-unavailable", message))
}

pub fn remove_config(app: &tauri::AppHandle) -> Result<ConchStatus, String> {
    let store = conch_store(app).map_err(|e| e.message)?;
    keychain::erase()?;
    write_conch_store(&store, None, false, None)?;
    next_generation();
    status(app)
}

/// One short turn. Fixed persona, bounded context, `store: false` (no response retention by us).
pub async fn ask(app: tauri::AppHandle, messages: Vec<ConchMessage>) -> Result<String, ConchFailure> {
    if !BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return Err(fail("busy", "海螺还在回答上一句，请等它说完。"));
    }
    struct Release;
    impl Drop for Release { fn drop(&mut self) { BUSY.store(false, Ordering::SeqCst); } }
    let _release = Release;

    CANCELLED.store(false, Ordering::SeqCst);
    let generation = current_generation();
    let store = conch_store(&app)?;
    let key = keychain::read().map_err(|message| fail("keychain-unavailable", message))?
        .ok_or_else(|| fail("no-key", "还没有配置密钥，先去设置里连上 OpenAI 吧。"))?;
    let model = stored_model(&store).ok_or_else(|| fail("no-key", "还没有选择模型，先去设置里连上 OpenAI 吧。"))?;
    let model = validate_model(&model)?;
    validate_key(&key)?;
    if CANCELLED.load(Ordering::SeqCst) || current_generation() != generation { return Err(fail("cancelled", "已收回这句话。")); }
    let input: Vec<Value> = trim_context(&messages)?.into_iter()
        .map(|(role, text)| json!({ "role": role, "content": text }))
        .collect();
    let body = json!({
        "model": model,
        "instructions": SYSTEM_PROMPT,
        "input": input,
        "max_output_tokens": MAX_OUTPUT_TOKENS,
        "store": false,
        "stream": false,
    });
    let answer = post_responses(&key, body, REQUEST_TIMEOUT)?;
    if CANCELLED.load(Ordering::SeqCst) || current_generation() != generation { return Err(fail("cancelled", "已收回这句话。")); }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_only_recent_turns_and_current_question() {
        let mut messages: Vec<ConchMessage> = (0..14).map(|i| ConchMessage {
            role: if i % 2 == 0 { "user" } else { "conch" }.into(),
            text: format!("第 {i} 句"),
        }).collect();
        messages.push(ConchMessage { role: "user".into(), text: "现在这句".into() });
        let trimmed = trim_context(&messages).unwrap();
        assert_eq!(trimmed.len(), MAX_MESSAGES);
        assert_eq!(trimmed.last().unwrap().1, "现在这句");
        assert_eq!(trimmed[0].1, "第 5 句");
    }
    #[test]
    fn rejects_overlong_single_input() {
        let messages = vec![ConchMessage { role: "user".into(), text: "字".repeat(501) }];
        assert_eq!(trim_context(&messages).unwrap_err().code, "too-long");
    }
    #[test]
    fn filters_non_text_models() {
        assert!(is_text_model("gpt-4.1-mini"));
        assert!(is_text_model("o4-mini"));
        assert!(!is_text_model("text-embedding-3-small"));
        assert!(!is_text_model("gpt-image-1"));
        assert!(!is_text_model("whisper-1"));
    }
    #[test]
    fn parses_responses_output_text() {
        let value = json!({ "output": [
            { "type": "reasoning", "id": "rs_1" },
            { "type": "message", "role": "assistant", "content": [{ "type": "output_text", "text": "潮水刚好。" }] }
        ]});
        assert_eq!(response_text(&value).unwrap(), "潮水刚好。");
        assert_eq!(response_text(&json!({ "output": [] })).unwrap_err().code, "bad-response");
    }
    #[test]
    fn maps_redacted_errors() {
        assert_eq!(api_error(401, &[], "chat").code, "invalid-key");
        assert_eq!(api_error(404, br#"{"error":{"code":"model_not_found"}}"#, "chat").code, "model-not-found");
        assert_eq!(api_error(429, br#"{"error":{"code":"insufficient_quota"}}"#, "chat").code, "quota-exceeded");
        assert_eq!(api_error(429, br#"{"error":{"retry_after_seconds":12}}"#, "chat").retry_after, Some(12));
        assert_eq!(api_error(503, &[], "chat").code, "server-error");
    }
}
