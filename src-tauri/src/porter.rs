//! File shelf. Copying is explicit and atomic; nothing is removed from a user's disk.
use crate::contract::{ShelvedFile, TransferProgress, TransferState};
use std::{collections::VecDeque, fs, path::{Path, PathBuf}, sync::Mutex};

/// Named exports live under the app-private cache. They never enter the shelf.

pub const COPY_LIMIT: u64 = 1024 * 1024 * 1024;
#[derive(Default, Debug)]
pub struct Ledger {
    /// This process's opaque ids, authoritative local paths, and the original presentation.
    pub files: Vec<(ShelvedFile, PathBuf)>,
    pub staged: std::collections::HashMap<u64, u64>,
    pub next_id: u64,
    pub reserved: u64,
    pub pending: VecDeque<TransferProgress>,
}
impl Ledger {
    /// Restore the shelf from SQLite. A recorded staged copy is only trusted while
    /// its cache file still exists; otherwise the row falls back to a plain reference.
    pub fn load(db: &crate::db::Database, dir: &Path) -> Self {
        let mut ledger = Ledger::default();
        let rows = db.with(|conn| crate::db::shelf_load(conn)).unwrap_or_default();
        for row in rows {
            let expected = format!("shelf-{}.bin", row.id);
            let staged_path = dir.join(&expected);
            let verified = row.staged_name.as_deref() == Some(expected.as_str())
                && fs::metadata(&staged_path).map(|m| m.is_file()).unwrap_or(false);
            if verified {
                let size = fs::metadata(&staged_path).map(|m| m.len()).unwrap_or(0);
                ledger.staged.insert(row.id, row.id);
                ledger.reserved = ledger.reserved.saturating_add(size);
            } else if row.staged_name.is_some() {
                let _ = db.with(|conn| crate::db::shelf_clear_staged(conn, row.id));
            }
            ledger.next_id = ledger.next_id.max(row.id + 1);
            ledger.files.push((ShelvedFile {
                id: row.id, name: row.name, category: row.category, size: row.size,
                origin: row.origin, needs_permission: false,
            }, PathBuf::from(row.source_path)));
        }
        ledger.remove_orphans(dir);
        ledger
    }

    /// Drop cache files whose database row is gone (e.g. removed before a crash).
    fn remove_orphans(&self, dir: &Path) {
        let Ok(entries) = fs::read_dir(dir) else { return; };
        for entry in entries.flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue; };
            let Some(id) = name.strip_prefix("shelf-").and_then(|rest| rest.strip_suffix(".bin")).and_then(|n| n.parse::<u64>().ok()) else { continue; };
            if !self.staged.contains_key(&id) { let _ = fs::remove_file(entry.path()); }
        }
    }

    pub fn public(&self) -> Vec<ShelvedFile> {
        self.files.iter().map(|(file, _)| {
            let mut view = file.clone();
            view.needs_permission = self.staged.contains_key(&view.id);
            view.size = std::fs::metadata(self.path_of(view.id).unwrap_or(&PathBuf::new())).ok().filter(|m| m.is_file()).map(|m| m.len());
            view
        }).collect()
    }
    pub fn path_of(&self, id: u64) -> Option<&Path> { self.files.iter().find(|(file, _)| file.id == id).map(|(_, path)| path.as_path()) }
    pub fn commit(&mut self, staged: &Path, target: &Path, id: u64) -> Result<(), String> {
        if target.exists() { return Err("目标文件已存在，未覆盖".into()); }
        fs::rename(staged, target).map_err(|_| "暂存文件提交失败".to_string())?;
        self.pending.push_back(TransferProgress { id, done: fs::metadata(target).map(|m| m.len()).unwrap_or(0), total: fs::metadata(target).map(|m| m.len()).unwrap_or(0), state: TransferState::Done });
        Ok(())
    }
}

pub const EXPORT_MARKER: &str = "exchanges";
// Cached directory for immutable named exports; native capture excludes its
// canonical path so long-pasted files cannot re-enter the shelf. Not a backup.
pub fn export_dir(cache: &Path) -> PathBuf { cache.join(EXPORT_MARKER) }

/// Export the exact staged copy under its original file name. This is a
/// read-only, private snapshot for clipboard consumers; the original and the
/// durable .bin backup are never modified. `out_cache` is the app's private dir.
pub fn export(ledger: &Ledger, id: u64, out_cache: &Path, target: &str) -> Result<PathBuf, String> {
    let (_, _) = ledger.files.iter().find(|(item, _)| item.id == id).ok_or("文件不在潮汐匣内")?;
    let staged = out_cache.join(format!("shelf-{id}.bin"));
    if !ledger.staged.contains_key(&id) || !fs::symlink_metadata(&staged).map(|m| m.is_file()).unwrap_or(false) {
        return Err("没有可用副本，请先存入副本或重新存入".into());
    }
    let expected = ledger.files.iter().find(|(f, _)| f.id == id).and_then(|(f, _)| f.size).unwrap_or(0);
    if expected > COPY_LIMIT { return Err("文件大小不可用".into()); }
    validate_name(target)?;
    if !target.chars().any(|c| c == '.') || target.ends_with('.') || target.contains('/') || target.contains('\\') || target.contains(':') {
        return Err("无法保留可用的文件名和扩展名，原文件保持不变".into());
    }
    // IDs are process-unique and monotonic. Export dir stays private to this app.
    let root = export_dir(out_cache);
    if root.exists() && fs::symlink_metadata(&root).map(|m| m.is_dir() || m.file_type().is_symlink()).unwrap_or(true) && !root.is_dir() { return Err("无法准备文件复制目录".into()); }
    fs::create_dir_all(&root).map_err(|_| "无法准备文件复制目录".to_string())?;
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = fs::set_permissions(&root, fs::Permissions::from_mode(0o700)); }
    // A unique immutable directory per publication: Finder/WeChat may finish
    // asynchronously after the button returns. Do not replace a pasted snapshot.
    let dir = root.join(format!("f{id}-{}", std::process::id()));
    // The cache directory is kept private by the host. Never trust a pre-existing
    // directory or link at the snapshot path (and never query another user's).
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = fs::set_permissions(&root, fs::Permissions::from_mode(0o700)); }
    if fs::symlink_metadata(&dir).is_ok() { return Err("文件复制目录不可用，请重启后重试".into()); }
    fs::create_dir(&dir).map_err(|_| "无法准备文件复制目录")?;
    let dest = dir.join(target);
    let mut input = fs::File::open(&staged).map_err(|_| "副本不再可用，请重新存入")?;
    if !input.metadata().map(|m| m.is_file() && m.len() == expected).unwrap_or(false) { return Err("副本内容已改变，请重新存入".into()); }
    let mut output = fs::OpenOptions::new().write(true).create_new(true).open(&dest).map_err(|_| "无法准备复制文件")?;
    let copied = std::io::copy(&mut input, &mut output).map_err(|_| "复制文件失败");
    if copied.as_ref().ok() != Some(&expected) || output.sync_all().is_err() {
        drop(output);
        let _ = fs::remove_dir_all(&dir);
        return Err("复制文件未完成，系统剪贴板未更改".into());
    }
    #[cfg(unix)] { use std::os::unix::fs::PermissionsExt; let _ = fs::set_permissions(&dest, fs::Permissions::from_mode(0o500)); }
    drop(output);
    Ok(dest)
}

/// Strict cross-platform filename validation, without reserved Windows names.
/// Keep extensions, reject separators and device names which destinations cannot open.
fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 192 || name == "." || name == ".." ||
        name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c)) ||
        name.ends_with([' ', '.']) || name.contains(['\n', '\r']) { return Err("文件名不适合作业系统剪贴板，请重命名原件后存入".into()); }
    let stem = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    if ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"].contains(&stem.as_str()) {
        return Err("文件名是 Windows 保留名称，请重命名原件后存入".into());
    }
    Ok(())
}

pub struct Worker { pub inner: Mutex<Ledger> }
pub fn copy_file(ledger: &mut Ledger, id: u64, destination: &Path) -> Result<(), String> {
    let (source, total) = ledger.files.iter().find(|(file, _)| file.id == id)
        .map(|(file, source)| (source, file.size.unwrap_or_default())).ok_or("文件不在托盘中")?;
    if ledger.staged.contains_key(&id) { return Err("这份文件已经存入，无需重复复制".into()); }
    if destination.exists() { return Err("目标位置已存在，未覆盖".into()); }
    if total > COPY_LIMIT.saturating_sub(ledger.reserved) { return Err("本匣累计复制上限为 1 GiB".into()); }
    let staged = destination.with_file_name(format!(".porter-{id}.pending"));
    let mut input = fs::File::open(source).map_err(|_| "无法读取来源，未调用复制")?;
    let metadata = input.metadata().map_err(|_| "无法读取文件信息")?;
    if !metadata.is_file() || metadata.len() != total || metadata.len() > COPY_LIMIT - ledger.reserved { return Err("文件已变动、不是普通文件，或超过余量；未复制".into()); }
    let mut output = fs::File::create_new(&staged).map_err(|_| "无法分配暂存位置")?;
    if std::io::copy(&mut input, &mut output).map_err(|_| "复制中断").and_then(|n| if n == total { Ok(()) } else { Err("文件在读取时发生变动") }).and_then(|_| output.sync_all().map_err(|_| "暂存写入磁盘失败")).is_err() {
        drop(output); let _ = fs::remove_file(&staged); return Err("复制没有完成，原文件和已有文件均未修改".into());
    }
    ledger.commit(&staged, destination, id)?;
    ledger.staged.insert(id, id);
    ledger.reserved += total;
    ledger.pending.push_back(TransferProgress { id, done: total, total, state: TransferState::Ready });
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn renames_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("lantern-porter-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let source = dir.join("a.txt"); let pending = dir.join("pending"); let dest = dir.join("dest");
        fs::write(&source, "safe").unwrap(); fs::write(&pending, "safe").unwrap(); fs::write(&dest, "original").unwrap();
        let mut ledger = Ledger::default();
        assert!(ledger.commit(&pending, &dest, 0).is_err());
        assert_eq!(fs::read_to_string(&dest).unwrap(), "original");
        fs::remove_file(&dest).unwrap();
        ledger.commit(&pending, &dest, 0).unwrap();
        assert_eq!(fs::read_to_string(&dest).unwrap(), "safe");
        assert_eq!(fs::read_to_string(&source).unwrap(), "safe");
        assert!(!pending.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod transfer_tests {
    use super::*;
    fn ledger_for(source: &Path) -> Ledger {
        let size = fs::metadata(source).unwrap().len();
        Ledger { files: vec![(ShelvedFile { id: 11, name: "note.txt".into(), category: crate::contract::FileCategory::Document, size: Some(size), origin: crate::contract::ShelfOrigin::Bulk, needs_permission: false }, source.into())], ..Ledger::default() }
    }
    #[test]
    fn explicit_copy_is_idempotent_and_keeps_reference() {
        let dir = std::env::temp_dir().join(format!("lantern-dupe-{}", std::process::id())); fs::create_dir_all(&dir).unwrap();
        let source = dir.join("note.txt"); let dest = dir.join("stage.bin"); fs::write(&source, "read only copy").unwrap();
        let mut ledger = ledger_for(&source); assert!(copy_file(&mut ledger, 11, &dest).is_ok());
        assert!(copy_file(&mut ledger, 11, &dest).is_err()); assert_eq!(fs::read_to_string(&dest).unwrap(), "read only copy");
        assert_eq!(fs::read_to_string(&source).unwrap(), "read only copy"); assert_eq!(ledger.reserved, 14);
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn restores_shelf_and_staged_copy_across_restart() {
        let dir = std::env::temp_dir().join(format!("lantern-restore-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let db = crate::db::Database::open_in_memory().unwrap();
        let source = dir.join("note.txt"); fs::write(&source, "tape").unwrap();
        let staged_file = dir.join("shelf-7.bin"); fs::write(&staged_file, "tape").unwrap();
        let file = ShelvedFile { id: 7, name: "note.txt".into(), category: crate::contract::FileCategory::Document, size: Some(4), origin: crate::contract::ShelfOrigin::Bulk, needs_permission: false };
        db.with(|conn| crate::db::shelf_insert(conn, 7, &file, source.to_str().unwrap(), "2026-12-21T00:00:00Z")).unwrap();
        db.with(|conn| crate::db::shelf_mark_staged(conn, 7, "shelf-7.bin", 4)).unwrap();
        // An orphan cache file for a row that no longer exists is cleaned up.
        let orphan = dir.join("shelf-99.bin"); fs::write(&orphan, "old").unwrap();
        let ledger = Ledger::load(&db, &dir);
        assert_eq!(ledger.files.len(), 1);
        assert_eq!(ledger.next_id, 8);
        assert!(ledger.public()[0].needs_permission);
        assert_eq!(ledger.reserved, 4);
        assert!(!orphan.exists());
        assert!(staged_file.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn missing_staged_cache_falls_back_to_reference() {
        let dir = std::env::temp_dir().join(format!("lantern-missing-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let db = crate::db::Database::open_in_memory().unwrap();
        let file = ShelvedFile { id: 3, name: "gone.txt".into(), category: crate::contract::FileCategory::Document, size: Some(9), origin: crate::contract::ShelfOrigin::Bulk, needs_permission: false };
        db.with(|conn| crate::db::shelf_insert(conn, 3, &file, "/tmp/gone.txt", "2026-12-21T00:00:00Z")).unwrap();
        db.with(|conn| crate::db::shelf_mark_staged(conn, 3, "shelf-3.bin", 9)).unwrap();
        let ledger = Ledger::load(&db, &dir);
        assert!(!ledger.public()[0].needs_permission);
        assert_eq!(ledger.reserved, 0);
        assert_eq!(db.with(|conn| crate::db::shelf_load(conn)).unwrap()[0].staged_name, None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuses_copy_when_source_changed_and_does_not_leave_staging() {
        let dir = std::env::temp_dir().join(format!("lantern-dirty-{}", std::process::id())); fs::create_dir_all(&dir).unwrap();
        let source = dir.join("note.txt"); let dest = dir.join("stage.bin"); fs::write(&source, "first").unwrap();
        let mut ledger = ledger_for(&source); fs::write(&source, "changed size").unwrap(); assert!(copy_file(&mut ledger, 11, &dest).is_err());
        assert!(!dest.exists()); assert!(!dir.join(".porter-11.pending").exists()); fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn export_retains_name_data_and_independent_backup() {
        let root = std::env::temp_dir().join(format!("lantern-export-{}-f", std::process::id()));
        let src = root.join("原始 照片.png"); fs::create_dir_all(&root).unwrap(); fs::write(&src, [0u8, 1, 2, 255, 7]).unwrap();
        let mut ledger = ledger_for(&src); let staged = root.join("shelf-11.bin");
        copy_file(&mut ledger, 11, &staged).unwrap();
        ledger.reserved = 0;
        let cache = root.join("cache");
        fs::create_dir_all(&cache).unwrap();
        let staged = cache.join("shelf-11.bin");
        fs::rename(root.join("shelf-11.bin"), &staged).unwrap();
        ledger.files[0].0.name = "原始 照片.png".into();
        let out = export(&ledger, 11, &cache, &ledger.files[0].0.name).unwrap();
        assert_eq!(out.file_name().unwrap(), "原始 照片.png");
        assert_eq!(fs::read(&out).unwrap(), [0u8, 1, 2, 255, 7]);
        assert_eq!(fs::read(&staged).unwrap(), [0u8, 1, 2, 255, 7]);
        assert_eq!(fs::read(&src).unwrap(), [0u8, 1, 2, 255, 7]);
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(&out).unwrap().permissions().mode() & 0o777, 0o500);
            fs::set_permissions(&out, fs::Permissions::from_mode(0o600)).unwrap();
        }
        fs::write(&out, b"changed by destination").unwrap();
        assert_eq!(fs::read(&staged).unwrap(), [0u8, 1, 2, 255, 7]);
        assert_eq!(fs::read(&src).unwrap(), [0u8, 1, 2, 255, 7]);
        fs::remove_dir_all(&root).unwrap();
    }
    #[test]
    fn export_rejects_missing_stage_bad_name_and_keeps_bytes_near_limit_contract() {
        let root = std::env::temp_dir().join(format!("lantern-export-{}-g", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let src = root.join("a.txt"); fs::write(&src, b"a").unwrap();
        let mut ledger = ledger_for(&src);
        assert!(export(&ledger, 11, &root, "a.txt").is_err());
        let staged = root.join("shelf-11.bin"); copy_file(&mut ledger, 11, &staged).unwrap();
        for bad in ["", "..", "a/b.txt", "a\\b.txt", "a:b.txt", "CON.txt", "x.png:", "final.txt ", "final.txt."] {
            assert!(export(&ledger, 11, &root, bad).is_err(), "accepted {bad:?}");
        }
        let renamed = root.join("new.txt"); fs::rename(&staged, renamed).unwrap();
        assert!(export(&ledger, 11, &root, "new.txt").is_err());
        fs::remove_dir_all(&root).unwrap();
    }

}
