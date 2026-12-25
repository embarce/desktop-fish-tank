//! Local SQLite store. Holds system metric history, clipboard text history,
//! and the file-transfer shelf; preferences stay in `aquarium.json`.
//! No filesystem path or raw clipboard content is ever returned to the UI.
use crate::contract::*;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

/// Bounds for clipboard history. Text is stored verbatim, so both are kept small.
pub const CLIP_LIMIT: usize = 200;
pub const CLIP_PREVIEW_CHARS: usize = 280;
/// History retention for system samples.
const METRICS_MAX_ROWS: i64 = 20_000;
const METRICS_KEEP_HOURS: i64 = 24;

pub struct Database { conn: Mutex<Connection> }

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| format!("无法打开本地数据库：{e}"))?;
        conn.busy_timeout(Duration::from_millis(3000)).map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;")
            .map_err(|e| format!("无法配置本地数据库：{e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            // The clipboard table holds plain text, so keep the file private to this user.
            let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
        }
        let database = Self { conn: Mutex::new(conn) };
        database.migrate()?;
        Ok(database)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let database = Self { conn: Mutex::new(conn) };
        database.migrate()?;
        Ok(database)
    }

    pub fn lock(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Run a closure against the connection, mapping SQLite failures to a UI-safe error.
    pub fn with<T>(&self, f: impl FnOnce(&mut Connection) -> rusqlite::Result<T>) -> Result<T, String> {
        let mut conn = self.lock();
        f(&mut conn).map_err(|e| format!("本地数据库操作失败：{e}"))
    }

    fn migrate(&self) -> Result<(), String> {
        let mut conn = self.lock();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0)).map_err(|e| e.to_string())?;
        if version < 1 {
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute_batch(SCHEMA_V1).map_err(|e| format!("无法建立本地数据表：{e}"))?;
            tx.pragma_update(None, "user_version", 1).map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        if version < 2 {
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute_batch(SCHEMA_V2).map_err(|e| format!("无法建立龙鲤进度表：{e}"))?;
            tx.pragma_update(None, "user_version", 2).map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        if version < 3 {
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute_batch(SCHEMA_V3).map_err(|e| format!("无法建立物种志数据表：{e}"))?;
            tx.pragma_update(None, "user_version", 3).map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        if version < 4 {
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            tx.execute_batch(SCHEMA_V4).map_err(|e| format!("无法建立鱼与造景持久化表：{e}"))?;
            tx.pragma_update(None, "user_version", 4).map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

const SCHEMA_V1: &str = "
CREATE TABLE IF NOT EXISTS metrics_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sampled_at TEXT NOT NULL,
  cpu_percent REAL,
  memory_percent REAL,
  disk_free_percent REAL
);
CREATE INDEX IF NOT EXISTS idx_metrics_sampled_at ON metrics_history(sampled_at);

CREATE TABLE IF NOT EXISTS clipboard_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL,
  byte_len INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shelf_files (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  source_path TEXT NOT NULL,
  category TEXT NOT NULL,
  size INTEGER,
  origin TEXT NOT NULL,
  staged_name TEXT,
  staged_size INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
";

/// One row: the dragon-seed koi's open-tank seconds. The dragon's lock is a `meta` key.
const SCHEMA_V2: &str = "
CREATE TABLE IF NOT EXISTS koi (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  seconds INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
";

/// One optimistic-concurrency document owns creatures, achievements and custom species.
/// Assets are bounded PNG data URLs inside the validated document, so a save is atomic.
const SCHEMA_V3: &str = "
CREATE TABLE IF NOT EXISTS species_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
";

/// v4 promotes fish, species definitions and scenery schemes out of the codex snapshot
/// into queryable records. `species_state` remains a full rollback snapshot; when rows
/// exist they are authoritative for creatures and custom species on load.
const SCHEMA_V4: &str = "
CREATE TABLE IF NOT EXISTS species_catalog (
  species_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  origin TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (species_id, version)
);
CREATE TABLE IF NOT EXISTS fish_creatures (
  id TEXT PRIMARY KEY,
  species_id TEXT NOT NULL,
  species_version INTEGER NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  in_tank INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fish_species ON fish_creatures(species_id, species_version);
CREATE TABLE IF NOT EXISTS scenery_designs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scenery_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
";

// --- meta -------------------------------------------------------------------

pub fn meta_get(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |row| row.get(0)).optional()
}

pub fn meta_set(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute("INSERT INTO meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, value])?;
    Ok(())
}

// --- dragon-seed koi & companion counters -----------------------------------

pub const DRAGON_UNLOCKED_KEY: &str = "dragon_unlocked";
pub const FIRST_LAUNCH_KEY: &str = "first_launch_at";

pub fn koi_seconds(conn: &Connection) -> rusqlite::Result<u64> {
    Ok(conn.query_row("SELECT seconds FROM koi WHERE id = 1", [], |row| row.get::<_, i64>(0)).optional()?.unwrap_or(0).max(0) as u64)
}

pub fn koi_set(conn: &Connection, seconds: u64, now: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO koi(id, seconds, updated_at) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET seconds = excluded.seconds, updated_at = excluded.updated_at",
        params![seconds.min(i64::MAX as u64) as i64, now],
    )?;
    Ok(())
}

pub fn koi_clear(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM koi WHERE id = 1", [])?;
    Ok(())
}

pub fn dragon_unlocked(conn: &Connection) -> rusqlite::Result<bool> {
    Ok(meta_get(conn, DRAGON_UNLOCKED_KEY)?.as_deref() == Some("1"))
}

// --- species codex ----------------------------------------------------------

pub fn codex_load(conn: &Connection) -> rusqlite::Result<Option<String>> {
    let Some(raw) = conn.query_row("SELECT json FROM species_state WHERE id = 1", [], |row| row.get::<_, String>(0)).optional()? else { return Ok(None); };
    let mut root: serde_json::Value = match serde_json::from_str(&raw) { Ok(value) => value, Err(_) => return Ok(Some(raw)) };
    let fish_count: i64 = conn.query_row("SELECT COUNT(*) FROM fish_creatures", [], |row| row.get(0))?;
    if fish_count > 0 {
        let mut statement = conn.prepare("SELECT payload FROM fish_creatures ORDER BY sort_order ASC")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        let mut creatures = Vec::new();
        for payload in rows.flatten() { if let Ok(value) = serde_json::from_str::<serde_json::Value>(&payload) { creatures.push(value); } }
        if let Some(object) = root.as_object_mut() { object.insert("creatures".into(), serde_json::Value::Array(creatures)); }
    }
    let custom_count: i64 = conn.query_row("SELECT COUNT(*) FROM species_catalog WHERE origin = 'custom'", [], |row| row.get(0))?;
    if custom_count > 0 {
        let mut statement = conn.prepare("SELECT payload FROM species_catalog WHERE origin = 'custom' ORDER BY species_id ASC, version ASC")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        let mut species = Vec::new();
        for payload in rows.flatten() { if let Ok(value) = serde_json::from_str::<serde_json::Value>(&payload) { species.push(value); } }
        if let Some(object) = root.as_object_mut() { object.insert("customSpecies".into(), serde_json::Value::Array(species)); }
    }
    Ok(Some(serde_json::to_string(&root).unwrap_or(raw)))
}

/// Compare-and-swap by revision. `None` means another window wrote first and the caller must reload.
pub fn codex_save(conn: &mut Connection, json: &str, expected_revision: u64, now: &str) -> rusqlite::Result<Option<u64>> {
    let snapshot: serde_json::Value = serde_json::from_str(json).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let tx = conn.transaction()?;
    let current: Option<i64> = tx.query_row("SELECT revision FROM species_state WHERE id = 1", [], |row| row.get(0)).optional()?;
    if current.unwrap_or(0).max(0) as u64 != expected_revision { return Ok(None); }
    let next = expected_revision.saturating_add(1);
    tx.execute(
        "INSERT INTO species_state(id, json, revision, updated_at) VALUES (1, ?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET json = excluded.json, revision = excluded.revision, updated_at = excluded.updated_at",
        params![json, next.min(i64::MAX as u64) as i64, now],
    )?;
    tx.execute("DELETE FROM fish_creatures", [])?;
    if let Some(creatures) = snapshot.get("creatures").and_then(serde_json::Value::as_array) {
        for (index, creature) in creatures.iter().enumerate() {
            let id = creature.get("id").and_then(serde_json::Value::as_str).unwrap_or("");
            if id.is_empty() { continue; }
            let species_id = creature.get("speciesId").and_then(serde_json::Value::as_str).unwrap_or("");
            let species_version = creature.get("speciesVersion").and_then(serde_json::Value::as_u64).unwrap_or(1) as i64;
            let name = creature.get("name").and_then(serde_json::Value::as_str).unwrap_or("");
            let status = creature.get("status").and_then(serde_json::Value::as_str).unwrap_or("active");
            let in_tank = if creature.get("inTank").and_then(serde_json::Value::as_bool).unwrap_or(false) { 1 } else { 0 };
            tx.execute(
                "INSERT INTO fish_creatures(id, species_id, species_version, name, status, in_tank, sort_order, payload, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![id, species_id, species_version, name, status, in_tank, index as i64, creature.to_string(), now],
            )?;
        }
    }
    tx.execute("DELETE FROM species_catalog WHERE origin = 'custom'", [])?;
    if let Some(species) = snapshot.get("customSpecies").and_then(serde_json::Value::as_array) {
        for item in species {
            let id = item.get("id").and_then(serde_json::Value::as_str).unwrap_or("");
            if id.is_empty() { continue; }
            let version = item.get("version").and_then(serde_json::Value::as_u64).unwrap_or(1) as i64;
            tx.execute(
                "INSERT INTO species_catalog(species_id, version, origin, payload, updated_at) VALUES (?1, ?2, 'custom', ?3, ?4)
                 ON CONFLICT(species_id, version) DO UPDATE SET origin = excluded.origin, payload = excluded.payload, updated_at = excluded.updated_at",
                params![id, version, item.to_string(), now],
            )?;
        }
    }
    tx.commit()?;
    Ok(Some(next))
}

/// Persist the immutable system catalog into SQLite while keeping code as the release source.
pub fn species_catalog_seed(conn: &mut Connection, definitions: &[serde_json::Value], now: &str) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM species_catalog WHERE origin = 'system'", [])?;
    let mut count = 0usize;
    for item in definitions {
        let Some(id) = item.get("id").and_then(serde_json::Value::as_str) else { continue; };
        let version = item.get("version").and_then(serde_json::Value::as_u64).unwrap_or(1) as i64;
        tx.execute(
            "INSERT INTO species_catalog(species_id, version, origin, payload, updated_at) VALUES (?1, ?2, 'system', ?3, ?4)
             ON CONFLICT(species_id, version) DO UPDATE SET origin = excluded.origin, payload = excluded.payload, updated_at = excluded.updated_at",
            params![id, version, item.to_string(), now],
        )?;
        count += 1;
    }
    tx.commit()?;
    Ok(count)
}

// --- scenery schemes --------------------------------------------------------

pub fn scenery_load(conn: &Connection) -> rusqlite::Result<Option<String>> {
    let mut statement = conn.prepare("SELECT payload FROM scenery_designs ORDER BY updated_at ASC, id ASC")?;
    let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
    let mut designs = Vec::new();
    for payload in rows.flatten() { if let Ok(value) = serde_json::from_str::<serde_json::Value>(&payload) { designs.push(value); } }
    if designs.is_empty() { return Ok(None); }
    let active = meta_get(conn, "scenery_active_id")?;
    let revision = meta_u64(conn, "scenery_revision")?;
    Ok(Some(serde_json::json!({ "formatVersion": 1, "revision": revision, "activeId": active, "designs": designs }).to_string()))
}

pub fn scenery_save(conn: &mut Connection, json: &str, expected_revision: u64, now: &str) -> rusqlite::Result<Option<u64>> {
    let workspace: serde_json::Value = serde_json::from_str(json).map_err(|_| rusqlite::Error::InvalidQuery)?;
    let tx = conn.transaction()?;
    let current = meta_get(&tx, "scenery_revision")?.and_then(|value| value.parse::<u64>().ok()).unwrap_or(0);
    if current != expected_revision { return Ok(None); }
    let next = expected_revision.saturating_add(1);
    tx.execute("DELETE FROM scenery_designs", [])?;
    if let Some(designs) = workspace.get("designs").and_then(serde_json::Value::as_array) {
        for design in designs {
            let id = design.get("id").and_then(serde_json::Value::as_str).unwrap_or("");
            if id.is_empty() { continue; }
            let name = design.get("name").and_then(serde_json::Value::as_str).unwrap_or("");
            let version = design.get("version").and_then(serde_json::Value::as_u64).unwrap_or(1) as i64;
            tx.execute("INSERT INTO scenery_designs(id, name, version, payload, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)", params![id, name, version, design.to_string(), now])?;
        }
    }
    let active = workspace.get("activeId").and_then(serde_json::Value::as_str).unwrap_or("");
    meta_set(&tx, "scenery_active_id", active)?;
    meta_set(&tx, "scenery_revision", &next.to_string())?;
    tx.commit()?;
    Ok(Some(next))
}

/// A numeric `meta` value; anything unreadable counts as zero.
pub fn meta_u64(conn: &Connection, key: &str) -> rusqlite::Result<u64> {
    Ok(meta_get(conn, key)?.and_then(|v| v.parse::<u64>().ok()).unwrap_or(0))
}

// --- system metrics ---------------------------------------------------------

pub fn insert_metric(conn: &Connection, point: &MetricPoint) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO metrics_history(sampled_at, cpu_percent, memory_percent, disk_free_percent) VALUES (?1, ?2, ?3, ?4)",
        params![point.sampled_at, point.cpu_percent.map(f64::from), point.memory_percent.map(f64::from), point.disk_free_percent.map(f64::from)],
    )?;
    // Retention: keep at most one day and a hard row cap. Both deletes are cheap with the index.
    let cutoff: String = conn.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1)", [format!("-{METRICS_KEEP_HOURS} hours")], |row| row.get(0))?;
    conn.execute("DELETE FROM metrics_history WHERE sampled_at < ?1", [cutoff])?;
    conn.execute("DELETE FROM metrics_history WHERE id <= (SELECT COALESCE(MAX(id), 0) - ?1 FROM metrics_history)", [METRICS_MAX_ROWS])?;
    Ok(())
}

/// Oldest-to-newest slice of the most recent `limit` samples.
pub fn recent_metrics(conn: &Connection, limit: u32) -> rusqlite::Result<Vec<MetricPoint>> {
    let mut statement = conn.prepare(
        "SELECT sampled_at, cpu_percent, memory_percent, disk_free_percent FROM (
           SELECT id, sampled_at, cpu_percent, memory_percent, disk_free_percent FROM metrics_history ORDER BY id DESC LIMIT ?1
         ) ORDER BY id ASC",
    )?;
    let rows = statement.query_map([limit.clamp(1, 600) as i64], |row| {
        Ok(MetricPoint {
            sampled_at: row.get(0)?,
            cpu_percent: row.get::<_, Option<f64>>(1)?.map(|v| v as f32),
            memory_percent: row.get::<_, Option<f64>>(2)?.map(|v| v as f32),
            disk_free_percent: row.get::<_, Option<f64>>(3)?.map(|v| v as f32),
        })
    })?;
    rows.collect()
}

pub fn clear_metrics(conn: &Connection) -> rusqlite::Result<u32> {
    Ok(conn.execute("DELETE FROM metrics_history", [])? as u32)
}

// --- clipboard history ------------------------------------------------------

/// A single-line, bounded preview for list rows. Never used for copying.
pub fn clip_preview(content: &str, max_chars: usize) -> String {
    let mut out = String::new();
    let mut count = 0usize;
    let mut last_space = false;
    let mut truncated = false;
    for ch in content.chars() {
        let flat = if ch.is_whitespace() { ' ' } else { ch };
        if flat == ' ' && (out.is_empty() || last_space) { continue; }
        if count >= max_chars { truncated = true; break; }
        out.push(flat);
        last_space = flat == ' ';
        count += 1;
    }
    if truncated { out.push('…'); }
    out
}

/// Store text, deduping by exact content and moving repeats to the top.
pub fn clipboard_record(conn: &mut Connection, content: &str, now: &str, limit: usize) -> rusqlite::Result<u64> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM clipboard_history WHERE content = ?1", [content])?;
    tx.execute("INSERT INTO clipboard_history(content, byte_len, created_at) VALUES (?1, ?2, ?3)",
        params![content, content.len() as i64, now])?;
    let id = tx.last_insert_rowid() as u64;
    tx.execute("DELETE FROM clipboard_history WHERE id NOT IN (SELECT id FROM clipboard_history ORDER BY id DESC LIMIT ?1)", [limit.max(1) as i64])?;
    tx.commit()?;
    Ok(id)
}

pub fn clipboard_list(conn: &Connection, limit: u32) -> rusqlite::Result<Vec<ClipboardEntry>> {
    let mut statement = conn.prepare(
        "SELECT id, content, byte_len, created_at FROM clipboard_history ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = statement.query_map([limit.clamp(1, CLIP_LIMIT as u32) as i64], |row| {
        let content: String = row.get(1)?;
        Ok(ClipboardEntry {
            id: row.get::<_, i64>(0)? as u64,
            preview: clip_preview(&content, CLIP_PREVIEW_CHARS),
            byte_len: row.get::<_, i64>(2)? as u64,
            created_at: row.get(3)?,
        })
    })?;
    rows.collect()
}

/// Full text for a single entry; only used to write back to the system pasteboard.
pub fn clipboard_get(conn: &Connection, id: u64) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT content FROM clipboard_history WHERE id = ?1", [id as i64], |row| row.get(0)).optional()
}

pub fn clipboard_delete(conn: &Connection, id: u64) -> rusqlite::Result<bool> {
    Ok(conn.execute("DELETE FROM clipboard_history WHERE id = ?1", [id as i64])? > 0)
}

pub fn clipboard_clear(conn: &Connection) -> rusqlite::Result<u32> {
    Ok(conn.execute("DELETE FROM clipboard_history", [])? as u32)
}

pub fn clipboard_count(conn: &Connection) -> rusqlite::Result<u64> {
    conn.query_row("SELECT COUNT(*) FROM clipboard_history", [], |row| row.get::<_, i64>(0)).map(|n| n as u64)
}

// --- file-transfer shelf ----------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
pub struct ShelfRow {
    pub id: u64,
    pub name: String,
    pub source_path: String,
    pub category: FileCategory,
    pub size: Option<u64>,
    pub origin: ShelfOrigin,
    pub staged_name: Option<String>,
    pub staged_size: Option<u64>,
    pub created_at: String,
}

fn enum_to_text<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default()
}

fn enum_from_text<T: serde::de::DeserializeOwned>(text: &str) -> Option<T> {
    serde_json::from_value(serde_json::Value::String(text.to_owned())).ok()
}

pub fn shelf_insert(conn: &Connection, id: u64, file: &ShelvedFile, source_path: &str, now: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO shelf_files(id, name, source_path, category, size, origin, staged_name, staged_size, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, ?7)",
        params![id as i64, file.name, source_path, enum_to_text(&file.category), file.size.map(|s| s as i64), enum_to_text(&file.origin), now],
    )?;
    Ok(())
}

pub fn shelf_load(conn: &Connection) -> rusqlite::Result<Vec<ShelfRow>> {
    let mut statement = conn.prepare(
        "SELECT id, name, source_path, category, size, origin, staged_name, staged_size, created_at FROM shelf_files ORDER BY id ASC",
    )?;
    let rows = statement.query_map([], |row| {
        let category: String = row.get(3)?;
        let origin: String = row.get(5)?;
        Ok(ShelfRow {
            id: row.get::<_, i64>(0)? as u64,
            name: row.get(1)?,
            source_path: row.get(2)?,
            category: enum_from_text(&category).unwrap_or(FileCategory::Other),
            size: row.get::<_, Option<i64>>(4)?.map(|v| v as u64),
            origin: enum_from_text(&origin).unwrap_or(ShelfOrigin::Bulk),
            staged_name: row.get(6)?,
            staged_size: row.get::<_, Option<i64>>(7)?.map(|v| v as u64),
            created_at: row.get(8)?,
        })
    })?;
    rows.collect()
}

pub fn shelf_mark_staged(conn: &Connection, id: u64, staged_name: &str, staged_size: u64) -> rusqlite::Result<()> {
    conn.execute("UPDATE shelf_files SET staged_name = ?2, staged_size = ?3 WHERE id = ?1", params![id as i64, staged_name, staged_size as i64])?;
    Ok(())
}

pub fn shelf_clear_staged(conn: &Connection, id: u64) -> rusqlite::Result<()> {
    conn.execute("UPDATE shelf_files SET staged_name = NULL, staged_size = NULL WHERE id = ?1", [id as i64])?;
    Ok(())
}

pub fn shelf_remove(conn: &Connection, id: u64) -> rusqlite::Result<bool> {
    Ok(conn.execute("DELETE FROM shelf_files WHERE id = ?1", [id as i64])? > 0)
}

// --- stats ------------------------------------------------------------------

pub fn stats(conn: &Connection, db_bytes: u64) -> rusqlite::Result<DbStats> {
    let count = |table: &str| -> rusqlite::Result<u64> {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get::<_, i64>(0)).map(|n| n as u64)
    };
    Ok(DbStats { db_bytes, metrics_rows: count("metrics_history")?, clipboard_rows: count("clipboard_history")?, shelf_rows: count("shelf_files")? })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipboard_dedupes_trims_and_bounds_preview() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock();
        for i in 0..5u32 {
            let text = format!("note {i}");
            clipboard_record(&mut conn, &text, "2026-12-21T00:00:00Z", 3).unwrap();
        }
        // Repeating an older entry moves it to the top instead of duplicating it.
        clipboard_record(&mut conn, "note 1", "2026-12-21T00:00:05Z", 3).unwrap();
        let rows = clipboard_list(&conn, 10).unwrap();
        assert_eq!(rows.iter().map(|r| r.preview.as_str()).collect::<Vec<_>>(), vec!["note 1", "note 4", "note 3"]);
        assert_eq!(rows[0].created_at, "2026-12-21T00:00:05Z");
        assert_eq!(clipboard_get(&conn, rows[0].id).unwrap().as_deref(), Some("note 1"));
        assert!(clipboard_delete(&conn, rows[0].id).unwrap());
        assert_eq!(clipboard_count(&conn).unwrap(), 2);
        let long = format!("  hello\n\tworld  {}", "x".repeat(600));
        let preview = clip_preview(&long, CLIP_PREVIEW_CHARS);
        assert!(preview.starts_with("hello world "));
        assert!(preview.ends_with('…'));
        assert_eq!(preview.chars().count(), CLIP_PREVIEW_CHARS + 1);
    }

    #[test]
    fn metric_history_roundtrips_oldest_first() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock();
        for i in 0..4u32 {
            // Far-future timestamps keep this independent of the wall clock and retention window.
            insert_metric(&conn, &MetricPoint { sampled_at: format!("2099-12-21T00:00:0{}Z", i), cpu_percent: Some(i as f32), memory_percent: None, disk_free_percent: Some(30.0) }).unwrap();
        }
        let rows = recent_metrics(&conn, 3).unwrap();
        assert_eq!(rows.iter().map(|p| p.cpu_percent.unwrap() as u32).collect::<Vec<_>>(), vec![1, 2, 3]);
        assert_eq!(rows[0].memory_percent, None);
        assert_eq!(clear_metrics(&conn).unwrap(), 4);
        assert!(recent_metrics(&conn, 10).unwrap().is_empty());
    }

    #[test]
    fn shelf_rows_roundtrip_with_enums_and_staging() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock();
        let file = ShelvedFile { id: 7, name: "笔记.md".into(), category: FileCategory::Document, size: Some(42), origin: ShelfOrigin::Single, needs_permission: false };
        shelf_insert(&conn, 7, &file, "/tmp/笔记.md", "2026-12-21T00:00:00Z").unwrap();
        shelf_mark_staged(&conn, 7, "shelf-7.bin", 42).unwrap();
        let rows = shelf_load(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].category, FileCategory::Document);
        assert_eq!(rows[0].origin, ShelfOrigin::Single);
        assert_eq!(rows[0].staged_name.as_deref(), Some("shelf-7.bin"));
        assert_eq!(rows[0].staged_size, Some(42));
        shelf_clear_staged(&conn, 7).unwrap();
        assert_eq!(shelf_load(&conn).unwrap()[0].staged_name, None);
        assert!(shelf_remove(&conn, 7).unwrap());
        assert!(shelf_load(&conn).unwrap().is_empty());
        meta_set(&conn, "clipboard_paused", "1").unwrap();
        assert_eq!(meta_get(&conn, "clipboard_paused").unwrap().as_deref(), Some("1"));
        assert_eq!(stats(&conn, 10).unwrap(), DbStats { db_bytes: 10, metrics_rows: 0, clipboard_rows: 0, shelf_rows: 0 });
    }

    #[test]
    fn koi_progress_roundtrips_and_the_lock_survives_a_clear() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap();
        assert_eq!(version, 4);
        assert_eq!(koi_seconds(&conn).unwrap(), 0);
        assert!(!dragon_unlocked(&conn).unwrap());
        koi_set(&conn, 1380, "2026-12-23T10:00:00Z").unwrap();
        assert_eq!(koi_seconds(&conn).unwrap(), 1380);
        // One row only: a later progress write replaces the earlier one.
        koi_set(&conn, 3600, "2026-12-23T11:00:00Z").unwrap();
        assert_eq!(koi_seconds(&conn).unwrap(), 3600);
        let rows: i64 = conn.query_row("SELECT COUNT(*) FROM koi", [], |row| row.get(0)).unwrap();
        assert_eq!(rows, 1);
        meta_set(&conn, DRAGON_UNLOCKED_KEY, "1").unwrap();
        koi_clear(&conn).unwrap();
        assert_eq!(koi_seconds(&conn).unwrap(), 0);
        assert!(dragon_unlocked(&conn).unwrap());
    }

    #[test]
    fn companion_counters_are_plain_meta_values() {
        let db = Database::open_in_memory().unwrap();
        let conn = db.lock();
        assert_eq!(meta_u64(&conn, "run_seconds").unwrap(), 0);
        assert_eq!(meta_u64(&conn, "open_days").unwrap(), 0);
        meta_set(&conn, "run_seconds", "311200").unwrap();
        meta_set(&conn, "last_open_day", "2026-12-23").unwrap();
        assert_eq!(meta_u64(&conn, "run_seconds").unwrap(), 311200);
        assert_eq!(meta_get(&conn, "last_open_day").unwrap().as_deref(), Some("2026-12-23"));
        // An unreadable or missing counter counts as zero, never as a panic.
        meta_set(&conn, "today_seconds", "oops").unwrap();
        assert_eq!(meta_u64(&conn, "today_seconds").unwrap(), 0);
    }

    #[test]
    fn species_state_uses_optimistic_revision_and_rejects_stale_writes() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock();
        assert!(codex_load(&conn).unwrap().is_none());
        assert_eq!(codex_save(&mut conn, "{\"revision\":1}", 0, "2026-12-25T00:00:00Z").unwrap(), Some(1));
        assert_eq!(codex_load(&conn).unwrap().as_deref(), Some("{\"revision\":1}"));
        // A second window still on revision 0 cannot overwrite the first window's state.
        assert_eq!(codex_save(&mut conn, "{\"revision\":2}", 0, "2026-12-25T00:00:01Z").unwrap(), None);
        assert_eq!(codex_save(&mut conn, "{\"revision\":2}", 1, "2026-12-25T00:00:02Z").unwrap(), Some(2));
    }

    #[test]
    fn fish_species_and_scenery_are_persisted_as_queryable_rows() {
        let db = Database::open_in_memory().unwrap();
        let mut conn = db.lock();
        let snapshot = serde_json::json!({
            "revision": 1,
            "creatures": [
                {"id": "fish-1", "speciesId": "clown", "speciesVersion": 1, "name": "栗子", "status": "active", "inTank": true},
                {"id": "fish-2", "speciesId": "custom-1", "speciesVersion": 2, "name": "小灯", "status": "resting", "inTank": false}
            ],
            "customSpecies": [{"id": "custom-1", "version": 2, "name": "潮灯兽"}]
        }).to_string();
        assert_eq!(codex_save(&mut conn, &snapshot, 0, "2026-12-25T00:00:00Z").unwrap(), Some(1));
        assert_eq!(conn.query_row("SELECT COUNT(*) FROM fish_creatures", [], |row| row.get::<_, i64>(0)).unwrap(), 2);
        assert_eq!(conn.query_row("SELECT COUNT(*) FROM species_catalog WHERE origin = 'custom'", [], |row| row.get::<_, i64>(0)).unwrap(), 1);
        let loaded: serde_json::Value = serde_json::from_str(&codex_load(&conn).unwrap().unwrap()).unwrap();
        assert_eq!(loaded["creatures"].as_array().unwrap().len(), 2);
        assert_eq!(loaded["creatures"][1]["name"], "小灯");
        assert_eq!(loaded["customSpecies"][0]["version"], 2);

        let catalog = vec![serde_json::json!({"id":"clown","version":1,"name":"小丑鱼"}), serde_json::json!({"id":"puffer","version":1,"name":"河豚"})];
        assert_eq!(species_catalog_seed(&mut conn, &catalog, "2026-12-25T00:00:00Z").unwrap(), 2);
        assert_eq!(conn.query_row("SELECT COUNT(*) FROM species_catalog WHERE origin = 'system'", [], |row| row.get::<_, i64>(0)).unwrap(), 2);

        let workspace = serde_json::json!({"formatVersion":1,"revision":1,"activeId":"scenery-1","designs":[{"id":"scenery-1","version":1,"name":"海藻庭院","theme":"kelp","props":[]}]}).to_string();
        assert_eq!(scenery_save(&mut conn, &workspace, 0, "2026-12-25T00:00:00Z").unwrap(), Some(1));
        assert_eq!(scenery_save(&mut conn, &workspace, 0, "2026-12-25T00:00:01Z").unwrap(), None);
        let stored: serde_json::Value = serde_json::from_str(&scenery_load(&conn).unwrap().unwrap()).unwrap();
        assert_eq!(stored["activeId"], "scenery-1");
        assert_eq!(stored["designs"][0]["name"], "海藻庭院");
    }
}
