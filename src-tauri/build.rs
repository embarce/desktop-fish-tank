/// Set `LANTERN_RUST_TARGET_DIR` for an isolated diagnostic build without touching
/// the normal target used by desktop:dev. No previously built target is deleted.
fn main() {
    if let Some(target) = std::env::var_os("LANTERN_RUST_TARGET_DIR") {
        let root = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").expect("manifest path")).join("../.qa");
        let _ = std::fs::create_dir_all(&root);
        let config = root.join(format!("cargo-target-{}.toml", std::process::id()));
        let escaped = std::path::PathBuf::from(target).to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
        let _ = std::fs::write(config, format!("[build]\ntarget-dir = \"{escaped}\"\n"));
    }
    tauri_build::build()
}
