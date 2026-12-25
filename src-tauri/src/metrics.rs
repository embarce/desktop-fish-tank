use crate::contract::{Snapshot, ThermalState};
use std::time::{Duration, Instant};

#[derive(Debug)]
pub struct Resource {
    pub cpu: Option<f32>,
    pub memory: Option<f32>,
    pub disk: Option<f32>,
}

/// Low-frequency readings that do not come from sysinfo's hot path.
#[derive(Debug, Clone, Default)]
pub struct Ambient {
    pub device_temp_c: Option<f32>,
    pub thermal_state: Option<ThermalState>,
    pub fan_rpm_percent: Option<f32>,
    pub battery_percent: Option<f32>,
    pub charging: Option<bool>,
}

pub fn sample_resources_blocking() -> Resource {
    let mut monitor = sysinfo::System::new();
    monitor.refresh_memory();
    monitor.refresh_cpu_usage();
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    monitor.refresh_cpu_usage();
    let memory = (monitor.used_memory() as f64 / monitor.total_memory().max(1) as f64 * 100.0) as f32;
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let (available, total) = disks
        .list()
        .iter()
        .fold((0u64, 0u64), |(a, t), disk| (a.saturating_add(disk.available_space()), t.saturating_add(disk.total_space())));
    Resource {
        cpu: Some(monitor.global_cpu_usage().clamp(0.0, 100.0)),
        memory: Some(memory.clamp(0.0, 100.0)),
        disk: (total > 0).then(|| (available as f64 / total as f64 * 100.0) as f32),
    }
}

pub fn sample_resources() -> std::thread::JoinHandle<Resource> {
    std::thread::spawn(sample_resources_blocking)
}

/// Cadence-aware cache: temperature/thermal every 10 s, battery every 30 s.
/// A failed probe yields `None`; the UI keeps its previous stage briefly and
/// then settles to unknown instead of turning a failure into a zero.
pub struct AmbientSampler {
    last_slow: Option<Instant>,
    last_battery: Option<Instant>,
    cached: Ambient,
}

impl AmbientSampler {
    pub fn new() -> Self { Self { last_slow: None, last_battery: None, cached: Ambient::default() } }

    pub fn force(&mut self) -> Ambient {
        self.last_slow = None;
        self.last_battery = None;
        self.tick()
    }

    pub fn tick(&mut self) -> Ambient {
        let now = Instant::now();
        if self.last_slow.map_or(true, |last| now.duration_since(last) >= Duration::from_secs(10)) {
            self.cached.device_temp_c = probe_temperature();
            self.cached.thermal_state = probe_thermal_state();
            self.cached.fan_rpm_percent = probe_fan_percent();
            self.last_slow = Some(now);
        }
        if self.last_battery.map_or(true, |last| now.duration_since(last) >= Duration::from_secs(30)) {
            let (percent, charging) = probe_battery();
            self.cached.battery_percent = percent;
            self.cached.charging = charging;
            self.last_battery = Some(now);
        }
        self.cached.clone()
    }
}

/// Keep a last good reading on a transient sampler error. Never turn an error into zero pressure.
pub fn apply_sample(snapshot: &mut Snapshot, result: &Resource, errors: Vec<String>) {
    let mut known = vec![("cpu", result.cpu.is_some())];
    for (value, field) in [(result.cpu, 0), (result.memory, 1), (result.disk, 2)] {
        if let Some(value) = value {
            match field {
                0 => snapshot.cpu_percent = Some(value),
                1 => snapshot.memory_percent = Some(value),
                _ => snapshot.disk_free_percent = Some(value),
            }
        }
    }
    known.extend([
        ("memory", snapshot.memory_percent.is_some()), ("disk", snapshot.disk_free_percent.is_some()),
        ("battery", snapshot.battery_percent.is_some()), ("charging", snapshot.charging.is_some()),
    ]);
    // Recovering with a new value clears the failure even when no old value existed.
    // Other failures stay visible until they recover as well.
    snapshot.errors.retain(|name| !known.iter().any(|(key, ok)| key == name && *ok));
    // A stale error passed by an old sampler must not re-add an already recovered reading.
    for error in errors {
        if !known.iter().any(|(key, ok)| key == &error && *ok) && !snapshot.errors.iter().any(|item| item == &error) { snapshot.errors.push(error); }
    }
    snapshot.errors.sort();
}

/// Apply temperature / thermal-state / battery / optional fan with field-level errors.
pub fn apply_ambient(snapshot: &mut Snapshot, ambient: &Ambient) {
    let mut set_error = |name: &str, ok: bool| {
        if ok {
            snapshot.errors.retain(|item| item != name);
        } else if !snapshot.errors.iter().any(|item| item == name) {
            snapshot.errors.push(name.to_owned());
            snapshot.errors.sort();
        }
    };
    match ambient.device_temp_c {
        Some(value) if value.is_finite() => snapshot.device_temp_c = Some(value),
        _ => {}
    }
    set_error("temperature", ambient.device_temp_c.is_some());
    if let Some(state) = ambient.thermal_state { snapshot.thermal_state = Some(state); }
    set_error("thermal-state", ambient.thermal_state.is_some());
    if let Some(value) = ambient.battery_percent { snapshot.battery_percent = Some(value); }
    set_error("battery", ambient.battery_percent.is_some());
    if let Some(value) = ambient.charging { snapshot.charging = Some(value); }
    set_error("charging", ambient.charging.is_some());
    if let Some(value) = ambient.fan_rpm_percent { snapshot.fan_rpm_percent = Some(value); }
    set_error("fan", ambient.fan_rpm_percent.is_some());
}

#[cfg(target_os = "linux")]
fn clamp_temp(value: f32) -> Option<f32> {
    (value.is_finite() && (-20.0..=130.0).contains(&value)).then_some(value)
}

#[cfg(target_os = "linux")]
fn read_trim(path: std::path::PathBuf) -> Option<String> {
    std::fs::read_to_string(path).ok().map(|text| text.trim().to_owned())
}

#[cfg(target_os = "linux")]
fn probe_temperature() -> Option<f32> {
    let mut best: Option<f32> = None;
    let mut consider = |raw: f32| {
        let celsius = raw / 1000.0;
        if let Some(value) = clamp_temp(celsius) {
            if value >= 0.0 && best.map_or(true, |current| value > current) { best = Some(value); }
        }
    };
    if let Ok(entries) = std::fs::read_dir("/sys/class/hwmon") {
        for entry in entries.flatten() {
            let dir = entry.path();
            let chip = read_trim(dir.join("name")).unwrap_or_default().to_lowercase();
            let known_chip = ["coretemp", "k10temp", "zenpower", "cpu_thermal", "soc_thermal", "x86_pkg_temp"]
                .iter().any(|name| chip.contains(name));
            let Ok(files) = std::fs::read_dir(&dir) else { continue };
            for file in files.flatten() {
                let name = file.file_name().to_string_lossy().to_string();
                if !(name.starts_with("temp") && name.ends_with("_input")) { continue; }
                let label = read_trim(dir.join(name.replace("_input", "_label"))).unwrap_or_default().to_lowercase();
                let trusted = known_chip || ["package", "tctl", "tdie", "cpu", "soc", "core"].iter().any(|word| label.contains(word));
                if !trusted { continue; }
                if let Some(value) = read_trim(file.path()).and_then(|text| text.parse::<f32>().ok()) { consider(value); }
            }
        }
    }
    if let Ok(entries) = std::fs::read_dir("/sys/class/thermal") {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("thermal_zone") { continue; }
            let dir = entry.path();
            let kind = read_trim(dir.join("type")).unwrap_or_default().to_lowercase();
            let trusted = ["x86_pkg_temp", "cpu", "soc", "package", "k10temp", "zenpower"].iter().any(|word| kind.contains(word));
            if !trusted { continue; }
            if let Some(value) = read_trim(dir.join("temp")).and_then(|text| text.parse::<f32>().ok()) { consider(value); }
        }
    }
    best
}

#[cfg(not(target_os = "linux"))]
fn probe_temperature() -> Option<f32> { None }

#[cfg(target_os = "macos")]
fn probe_thermal_state() -> Option<ThermalState> {
    use objc2_foundation::{NSProcessInfo, NSProcessInfoThermalState};
    let state = NSProcessInfo::processInfo().thermalState();
    if state == NSProcessInfoThermalState::Nominal { Some(ThermalState::Nominal) }
    else if state == NSProcessInfoThermalState::Fair { Some(ThermalState::Fair) }
    else if state == NSProcessInfoThermalState::Serious { Some(ThermalState::Serious) }
    else if state == NSProcessInfoThermalState::Critical { Some(ThermalState::Critical) }
    else { None }
}

#[cfg(not(target_os = "macos"))]
fn probe_thermal_state() -> Option<ThermalState> { None }

#[cfg(target_os = "linux")]
fn probe_fan_percent() -> Option<f32> {
    let entries = std::fs::read_dir("/sys/class/hwmon").ok()?;
    let mut best: Option<f32> = None;
    for entry in entries.flatten() {
        let dir = entry.path();
        let Ok(files) = std::fs::read_dir(&dir) else { continue };
        for file in files.flatten() {
            let name = file.file_name().to_string_lossy().to_string();
            if !(name.starts_with("fan") && name.ends_with("_input")) { continue; }
            let max_name = name.replace("_input", "_max");
            let Some(max) = read_trim(dir.join(max_name)).and_then(|text| text.parse::<f32>().ok()) else { continue };
            let Some(current) = read_trim(file.path()).and_then(|text| text.parse::<f32>().ok()) else { continue };
            if max > 0.0 && current.is_finite() {
                let percent = (current / max * 100.0).clamp(0.0, 100.0);
                if best.map_or(true, |value| percent > value) { best = Some(percent); }
            }
        }
    }
    best
}

#[cfg(not(target_os = "linux"))]
fn probe_fan_percent() -> Option<f32> { None }

#[cfg(target_os = "linux")]
fn probe_battery() -> (Option<f32>, Option<bool>) {
    let Ok(entries) = std::fs::read_dir("/sys/class/power_supply") else { return (None, None) };
    let mut percent: Option<f32> = None;
    let mut charging: Option<bool> = None;
    let mut plugged: Option<bool> = None;
    for entry in entries.flatten() {
        let dir = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = read_trim(dir.join("type")).unwrap_or_default();
        if name.starts_with("BAT") || kind.eq_ignore_ascii_case("battery") {
            if let Some(value) = read_trim(dir.join("capacity")).and_then(|text| text.parse::<f32>().ok()) {
                if value.is_finite() { percent = Some(value.clamp(0.0, 100.0)); }
            }
            if let Some(status) = read_trim(dir.join("status")) {
                let lower = status.to_lowercase();
                charging = Some(lower == "charging" || lower == "full");
            }
        }
        if kind.eq_ignore_ascii_case("mains") || kind.eq_ignore_ascii_case("usb") {
            if let Some(online) = read_trim(dir.join("online")) {
                if online == "1" { plugged = Some(true); }
                else if plugged.is_none() { plugged = Some(false); }
            }
        }
    }
    if percent.is_none() { return (None, None); }
    let connected = match (plugged, charging) {
        (Some(true), _) => Some(true),
        (_, Some(true)) => Some(true),
        (Some(false), Some(value)) => Some(value),
        (None, value) => value,
    };
    (percent, connected)
}

/// Parse `pmset -g batt` output. The real percentage token carries a trailing semicolon
/// (`69%; charging; ...`), and the status word must be compared whole so `discharging`
/// never matches `charging`. Returns `(percent, on_ac)`; `(None, None)` when no battery.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_pmset_batt(text: &str) -> (Option<f32>, Option<bool>) {
    let mut percent: Option<f32> = None;
    let mut status_text = String::new();
    for line in text.lines() {
        let mut segments = line.split(';');
        let Some(head) = segments.next() else { continue };
        let Some(token) = head.split_whitespace().find(|token| token.trim_end_matches(';').ends_with('%')) else { continue };
        let cleaned = token.trim_end_matches(';');
        let digits: String = cleaned.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
        if let Ok(value) = digits.parse::<f32>() {
            percent = Some(value.clamp(0.0, 100.0));
            status_text = segments.next().unwrap_or("").trim().to_lowercase();
        }
    }
    let Some(percent) = percent else { return (None, None) };
    // On battery pmset draws from 'Battery Power' and reports `discharging`; while plugged in it
    // either draws from 'AC Power' or reports `charging` / `charged` / `finishing charge`.
    let on_ac = text.contains("AC Power")
        || status_text == "charging" || status_text == "charged" || status_text.starts_with("finishing");
    (Some(percent), Some(on_ac))
}

#[cfg(target_os = "macos")]
fn probe_battery() -> (Option<f32>, Option<bool>) {
    let Ok(output) = std::process::Command::new("pmset").args(["-g", "batt"]).output() else { return (None, None) };
    if !output.status.success() { return (None, None); }
    parse_pmset_batt(&String::from_utf8_lossy(&output.stdout))
}

#[cfg(target_os = "windows")]
fn probe_battery() -> (Option<f32>, Option<bool>) {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() { return (None, None); }
    // BatteryFlag 128 = no system battery; BatteryLifePercent 255 = unknown.
    if status.BatteryFlag & 128 != 0 || status.BatteryLifePercent == 255 { return (None, None); }
    let plugged = match status.ACLineStatus { 0 => Some(false), 1 => Some(true), _ => None };
    (Some(status.BatteryLifePercent as f32), plugged)
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
fn probe_battery() -> (Option<f32>, Option<bool>) { (None, None) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::Platform;
    fn snapshot() -> Snapshot { Snapshot { revision: 0, sampled_at: String::new(), cpu_percent: None, memory_percent: Some(40.), disk_free_percent: None, battery_percent: None, charging: None, device_temp_c: None, thermal_state: None, fan_rpm_percent: None, focus_minutes: 0, platform: Platform::current(), errors: vec![] } }
    #[test]
    fn unavailable_sampler_is_unknown_not_zero() {
        let mut s = snapshot();
        apply_sample(&mut s, &Resource { cpu: None, memory: None, disk: None }, vec!["cpu".into(), "battery".into()]);
        assert_eq!(s.cpu_percent, None);
        assert_eq!(s.memory_percent, Some(40.));
        assert_eq!(s.errors.len(), 2);
    }
    #[test]
    fn transient_error_preserves_last_reading_and_clears() {
        let mut s = snapshot();
        apply_sample(&mut s, &Resource { cpu: Some(21.), memory: None, disk: None }, vec!["cpu".into()]);
        apply_sample(&mut s, &Resource { cpu: None, memory: None, disk: None }, vec!["cpu".into()]);
        assert_eq!(s.cpu_percent, Some(21.));
        apply_sample(&mut s, &Resource { cpu: Some(42.), memory: None, disk: None }, vec!["cpu".into()]);
        assert_eq!(s.cpu_percent, Some(42.));
        assert!(s.errors.is_empty());
    }
    #[test]
    fn absent_ambient_values_are_unknown_with_field_errors() {
        let mut s = snapshot();
        apply_ambient(&mut s, &Ambient::default());
        assert_eq!(s.device_temp_c, None);
        assert_eq!(s.thermal_state, None);
        assert!(s.errors.contains(&"temperature".to_string()));
        assert!(s.errors.contains(&"thermal-state".to_string()));
        let mut good = Ambient::default();
        good.device_temp_c = Some(84.0);
        good.thermal_state = Some(ThermalState::Serious);
        good.battery_percent = Some(18.0);
        good.charging = Some(false);
        apply_ambient(&mut s, &good);
        assert_eq!(s.device_temp_c, Some(84.0));
        assert_eq!(s.thermal_state, Some(ThermalState::Serious));
        assert_eq!(s.battery_percent, Some(18.0));
        assert!(!s.errors.contains(&"temperature".to_string()));
    }
    #[test]
    fn parses_real_pmset_battery_output() {
        let charging = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=36175971)\t69%; charging; (no estimate) present: true\n";
        assert_eq!(parse_pmset_batt(charging), (Some(69.0), Some(true)));
        let discharging = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=36175971)\t42%; discharging; 4:12 remaining present: true\n";
        assert_eq!(parse_pmset_batt(discharging), (Some(42.0), Some(false)));
        let charged = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=36175971)\t100%; charged; 0:00 remaining present: true\n";
        assert_eq!(parse_pmset_batt(charged), (Some(100.0), Some(true)));
        let desktop = "Now drawing from 'AC Power'\n";
        assert_eq!(parse_pmset_batt(desktop), (None, None));
    }
}
