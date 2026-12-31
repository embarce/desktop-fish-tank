//! The stable boundary between the UI, native host, and tests.
//! Do not add an OS handle, path-bearing clipboard entry, or raw user text here.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub revision: u64,
    pub sampled_at: String,
    pub cpu_percent: Option<f32>,
    pub gpu_percent: Option<f32>,
    pub memory_percent: Option<f32>,
    /// Downstream / upstream throughput in bytes per second, from interface counters.
    pub network_down_bps: Option<f64>,
    pub network_up_bps: Option<f64>,
    /// Available capacity, not total disk usage. The UI explains this to the user.
    pub disk_free_percent: Option<f32>,
    pub battery_percent: Option<f32>,
    pub charging: Option<bool>,
    /// Highest trusted CPU/SoC package or core temperature in °C; never ambient or battery.
    pub device_temp_c: Option<f32>,
    /// Public OS thermal-pressure level; `None` when the platform has no public interface.
    pub thermal_state: Option<ThermalState>,
    /// Optional P1 fan speed relative to the device's trusted maximum.
    pub fan_rpm_percent: Option<f32>,
    pub focus_minutes: u32,
    pub platform: Platform,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThermalState { Nominal, Fair, Serious, Critical }

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Platform {
    pub os: &'static str,
    pub capabilities: Vec<&'static str>,
}

impl Platform {
    pub fn current() -> Self {
        Self {
            os: std::env::consts::OS,
            capabilities: if cfg!(target_os = "macos") {
                vec!["idle-sampling", "foreground-monitor", "native-perch", "tray", "thermal-state", "battery"]
            } else if cfg!(target_os = "windows") {
                vec!["idle-sampling", "native-perch", "tray", "battery"]
            } else {
                vec!["tray", "battery", "temperature"]
            },
        }
    }

}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShelvedFile {
    pub id: u64,
    pub name: String,
    pub category: FileCategory,
    pub size: Option<u64>,
    pub origin: ShelfOrigin,
    pub needs_permission: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum FileCategory { Image, Document, Folder, Archive, Audio, Video, Other }


#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ShelfOrigin { Bulk, Single, Bookmark }

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShelfUpdate { pub shelf: Vec<ShelvedFile>, pub skipped: u32 }

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgress {
    pub id: u64,
    pub done: u64,
    pub total: u64,
    pub state: TransferState,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
// Companion protocol states for the UI and tests. The current synchronous copy
// only emits Ready and Done; Copying, Error and Cancelled are kept on the wire.
#[allow(dead_code)]
pub enum TransferState { Ready, Copying, Done, Error, Cancelled }

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Layer { Normal, Floating, Surfaces, Unknown }

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LayerState { pub effective: Layer, pub requested: bool, pub detail: String }

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtManifest {
    pub pack: String,
    pub version: String,
    pub assets: Vec<ArtSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtSlot {
    pub id: String,
    pub file: String,
    pub role: String,
    pub frames: u32,
    pub loop_start: Option<u32>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub weather: Option<Weather>,
    pub hint: Option<String>,
    pub updated_at: String,
}

/// One persisted system sample. History carries only numeric readings, never paths.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetricPoint {
    pub sampled_at: String,
    pub cpu_percent: Option<f32>,
    pub memory_percent: Option<f32>,
    pub disk_free_percent: Option<f32>,
}

impl From<&Snapshot> for MetricPoint {
    fn from(snapshot: &Snapshot) -> Self {
        Self { sampled_at: snapshot.sampled_at.clone(), cpu_percent: snapshot.cpu_percent,
            memory_percent: snapshot.memory_percent, disk_free_percent: snapshot.disk_free_percent }
    }
}

/// Clipboard list rows carry only a preview; full text stays in the local database
/// and is written back to the pasteboard by id.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardEntry {
    pub id: u64,
    pub preview: String,
    pub byte_len: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardState {
    pub paused: bool,
    pub count: u64,
    pub watching: bool,
}

/// What a best-effort memory tidy actually did. `released_bytes` is measured, not estimated.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryRelief {
    pub before_available_bytes: Option<u64>,
    pub after_available_bytes: Option<u64>,
    pub released_bytes: Option<u64>,
    pub process_released_bytes: u64,
    pub purge: PurgeOutcome,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub enum PurgeOutcome { Completed, PermissionDenied, Unavailable, Failed, TimedOut }

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DbStats {
    pub db_bytes: u64,
    pub metrics_rows: u64,
    pub clipboard_rows: u64,
    pub shelf_rows: u64,
}

/// Dragon-seed koi progress (open-tank seconds) and the guardian dragon's lock.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KoiState { pub seconds: u64, pub unlocked: bool }

/// Local Tide Focus and the visual Tide Glow progression.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FocusState {
    pub status: String,
    pub duration_minutes: u32,
    pub remaining_seconds: u64,
    pub ends_at: Option<String>,
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EchoState {
    pub focus: FocusState,
    pub tide_glow: u32,
    pub gold_scale: bool,
    pub pending_golden_feed: bool,
    pub daily_feed_count: u32,
    pub daily_feed_day: String,
    /// Visible seconds since a resident last ate (0..21600). Older saved states default to 0.
    #[serde(default)]
    pub fed_age_seconds: u32,
    /// Tank-level rapport (0..100), local day of the last gain, and a 3-bit mask of today's gains.
    #[serde(default)]
    pub rapport: u32,
    #[serde(default)]
    pub rapport_day: String,
    #[serde(default)]
    pub rapport_mask: u32,
}

impl Default for EchoState {
    fn default() -> Self {
        Self {
            focus: FocusState { status: "idle".into(), duration_minutes: 25, remaining_seconds: 1500, ends_at: None, session_id: None },
            tide_glow: 0,
            gold_scale: false,
            pending_golden_feed: false,
            daily_feed_count: 0,
            daily_feed_day: String::new(),
            fed_age_seconds: 0,
            rapport: 0,
            rapport_day: String::new(),
            rapport_mask: 0,
        }
    }
}

/// How long the tank has been open, and on how many days.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompanionState {
    pub first_launch_at: String,
    pub run_seconds: u64,
    pub open_days: u32,
    pub today_seconds: u64,
    pub last_open_day: String,
}

/// The counters the tank writes back; the first-launch time never changes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompanionProgress {
    pub run_seconds: u64,
    pub open_days: u32,
    pub today_seconds: u64,
    pub last_open_day: String,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Weather { Clear, Cloudy, Rain, Fog, Snow, Wind, Storm, Unknown }

/// Local-only conch configuration status. Never carries a key or a key suffix.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConchStatus {
    pub configured: bool,
    pub base_url: Option<String>,
    pub model: Option<String>,
    pub max_tokens: u32,
    pub temperature: Option<f64>,
    /// Last actual verification result: `unconfigured` | `connected` | `needs-check`.
    pub state: String,
    /// Short, non-sensitive description of the last verification (no provider payload).
    pub note: Option<String>,
}

/// One visible turn sent to the native conch module for the current in-memory session.
/// `images` holds compressed data URLs (PNG/JPEG/WebP/GIF) for user messages only.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConchMessage {
    pub role: String,
    pub text: String,
    #[serde(default)]
    pub images: Vec<String>,
}

/// One conch answer: the plain text plus whether it was cut short by a length limit.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConchAnswer {
    pub text: String,
    pub truncated: bool,
}

/// Coarse, allowlisted facts for the optional daily fish whisper model path.
/// There is intentionally no field for user text, filenames, paths or identifiers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FishWhisperFacts {
    pub locale: String,
    pub open_minutes_band: String,
    pub weather_kind: String,
    pub hardware_band: String,
    pub focus_band: String,
    pub files_band: String,
    pub koi_stage: String,
    pub dragon_unlocked: bool,
}

/// Redacted, actionable failure. Never holds request bodies, headers, keys or provider text.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConchFailure {
    pub code: String,
    pub message: String,
    pub retry_after: Option<u32>,
}

impl std::fmt::Display for ConchFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str(&self.message) }
}
impl std::error::Error for ConchFailure {}

impl ArtSlot {
    pub fn parse(manifest: serde_json::Value) -> Result<ArtManifest, String> {
        let object = manifest.as_object().ok_or("美术包清单必须是对象")?;
        let pack = object.get("pack").and_then(|v| v.as_str()).ok_or("缺少 pack")?;
        let version = object.get("version").and_then(|v| v.as_str()).ok_or("缺少 version")?;
        let list = object.get("assets").and_then(|v| v.as_array()).ok_or("缺少 assets")?;
        if list.len() > 120 { return Err("美术包资源数量超过上限".into()); }
        let mut seen = std::collections::HashSet::new();
        let mut assets = Vec::with_capacity(list.len());
        for item in list {
            let get = |key: &str| item.get(key).and_then(|v| v.as_str()).ok_or_else(|| format!("资源项缺少 {key}"));
            let id = get("id")?;
            let file = get("file")?;
            let role = get("role")?;
            if !valid_slot_id(id) || !valid_slot_file(id, file) || !seen.insert(id) {
                return Err(format!("资源 id 或路径不合法：{id}"));
            }
            if !matches!(role, "fish" | "scenery" | "food" | "weather" | "decoration" | "life" | "ui") {
                return Err(format!("未知资源角色：{role}"));
            }
            let frames = item.get("frames").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
            if frames == 0 || frames > 16 { return Err(format!("帧数必须在 1–16：{id}")); }
            let loop_start = item.get("loopStart").and_then(|v| v.as_u64()).map(|n| n as u32);
            if loop_start.is_some_and(|n| n >= frames) { return Err(format!("循环帧不在帧范围内：{id}")); }
            assets.push(ArtSlot { id: id.into(), file: file.into(), role: role.into(), frames, loop_start });
        }
        Ok(ArtManifest { pack: pack.into(), version: version.into(), assets })
    }
}

fn valid_slot_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-' || c == b'_')
}

fn valid_slot_file(id: &str, file: &str) -> bool {
    let path = file.strip_prefix("assets/art/").unwrap_or("");
    let mut parts = path.split('/');
    matches!((parts.next(), parts.next(), parts.next()), (Some(role), Some(name), None) if !role.is_empty()
        && !role.starts_with('.') && name == format!("{id}.webp") && !id.starts_with("ui"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_untrusted_art_paths() {
        let slot = |id: &str, file: &str| serde_json::json!({ "id": id, "file": file, "role": "fish" });
        for bad in [
            slot("card", "assets/art/fish/other.webp"),
            slot("../shadow", "assets/art/fish/../shadow.webp"),
            slot("UI-card", "assets/art/ui/UI-card.webp"),
            slot("ui-card", "assets/art/ui/ui-card.webp"),
            slot("card", "https://evil.invalid/card.webp"),
            slot("card", "assets/art/fish/card.png"),
        ] {
            assert!(ArtSlot::parse(serde_json::json!({"pack": "a", "version": "1", "assets": [bad]})).is_err());
        }
    }
    #[test]
    fn validates_loop_ranges() {
        let item = serde_json::json!({"pack": "a", "version": "1", "assets": [{"id": "card", "file": "assets/art/fish/card.webp", "role": "fish", "frames": 6, "loopStart": 6}]});
        assert!(ArtSlot::parse(item).is_err());
    }
}
